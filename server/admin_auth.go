package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
)

const (
	cookieSession = "vv_admin_session"
	cookieOAuth   = "vv_oauth_state"
)

type sessionPayload struct {
	Email string `json:"email"`
	Name  string `json:"name"`
	CSRF  string `json:"csrf"`
	Exp   int64  `json:"exp"`
}

type adminServices struct {
	cfg            adminConfig
	store          *reservationStore
	backup         *backupManager
	mailer         mailSender
	now          func() time.Time
	oauthLimiter echo.MiddlewareFunc
}

func newSession(signer []byte) (sessionPayload, string, error) {
	csrfBytes := make([]byte, 16)
	if _, err := rand.Read(csrfBytes); err != nil {
		return sessionPayload{}, "", err
	}
	p := sessionPayload{
		Email: "",
		Name:  "",
		CSRF:  hex.EncodeToString(csrfBytes),
		Exp:   time.Now().Add(30 * 24 * time.Hour).Unix(),
	}
	tok, err := signSession(p, signer)
	return p, tok, err
}

func signSession(p sessionPayload, key []byte) (string, error) {
	raw, err := json.Marshal(p)
	if err != nil {
		return "", err
	}
	payload := base64.RawURLEncoding.EncodeToString(raw)
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(payload))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return payload + "." + sig, nil
}

func parseSession(token string, key []byte) (sessionPayload, bool) {
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return sessionPayload{}, false
	}
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(parts[0]))
	expected := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if subtle.ConstantTimeCompare([]byte(parts[1]), []byte(expected)) != 1 {
		return sessionPayload{}, false
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return sessionPayload{}, false
	}
	var p sessionPayload
	if json.Unmarshal(raw, &p) != nil {
		return sessionPayload{}, false
	}
	if p.Exp < time.Now().Unix() {
		return sessionPayload{}, false
	}
	return p, true
}

func peerIPFromRequest(r *http.Request) net.IP {
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	if host == "" {
		host = r.RemoteAddr
	}
	return net.ParseIP(host)
}

func peerTrusted(ip net.IP, trusted []*net.IPNet) bool {
	if ip == nil || len(trusted) == 0 {
		return false
	}
	for _, n := range trusted {
		if n.Contains(ip) {
			return true
		}
	}
	return false
}

func cookieSecure(c echo.Context, trusted []*net.IPNet) bool {
	if c.IsTLS() {
		return true
	}
	if strings.EqualFold(c.Request().Header.Get("X-Forwarded-Proto"), "https") {
		peer := peerIPFromRequest(c.Request())
		return peerTrusted(peer, trusted)
	}
	return false
}

func setSessionCookie(c echo.Context, token string, trusted []*net.IPNet) {
	secure := cookieSecure(c, trusted)
	cookie := &http.Cookie{
		Name:     cookieSession,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   secure,
		MaxAge:   30 * 24 * 3600,
	}
	c.SetCookie(cookie)
}

func clearSessionCookie(c echo.Context, trusted []*net.IPNet) {
	cookie := &http.Cookie{
		Name:     cookieSession,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   cookieSecure(c, trusted),
		MaxAge:   -1,
	}
	c.SetCookie(cookie)
}

func getSession(c echo.Context, cfg adminConfig) (sessionPayload, bool) {
	cookie, err := c.Cookie(cookieSession)
	if err != nil || cookie.Value == "" {
		return sessionPayload{}, false
	}
	return parseSession(cookie.Value, cfg.SessionSecret)
}

func csrfOK(c echo.Context, sess sessionPayload) bool {
	tok := c.FormValue("csrf")
	if tok == "" {
		tok = c.Request().Header.Get("X-CSRF-Token")
	}
	if tok == "" || sess.CSRF == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(tok), []byte(sess.CSRF)) == 1
}

func adminPath(p string) bool {
	return p == "/admin" || strings.HasPrefix(p, "/admin/") ||
		p == "/auth" || strings.HasPrefix(p, "/auth/") ||
		p == "/api/admin" || strings.HasPrefix(p, "/api/admin/")
}

func hostGateMiddleware(cfg adminConfig) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			if adminPath(c.Request().URL.Path) {
				if !cfg.Enabled || !cfg.hostMatches(c.Request().Host) {
					return serveNotFound(c)
				}
			}
			return next(c)
		}
	}
}

func adminHostOnlyMiddleware(cfg adminConfig) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			if !cfg.Enabled || !cfg.hostMatches(c.Request().Host) {
				return next(c)
			}
			p := c.Request().URL.Path
			if p == "/healthz" || p == "/robots.txt" {
				return next(c)
			}
			if adminPath(p) || adminSharedAsset(p) {
				return next(c)
			}
			return serveNotFound(c)
		}
	}
}

func noindexMiddleware() echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			if adminPath(c.Request().URL.Path) || strings.HasPrefix(c.Request().URL.Path, "/auth") {
				c.Response().Header().Set("X-Robots-Tag", "noindex, nofollow")
				c.Response().Header().Set("Cache-Control", "no-store")
			}
			return next(c)
		}
	}
}

const ctxAdminReadOnly = "adminReadOnlyAPI"

func requireSession(cfg adminConfig, trusted []*net.IPNet) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			sess, ok := getSession(c, cfg)
			if !ok {
				if strings.HasPrefix(c.Request().URL.Path, "/api/admin") {
					return c.JSON(http.StatusUnauthorized, map[string]string{"error": "authentication required"})
				}
				return c.Redirect(http.StatusFound, "/auth/login")
			}
			c.Set("adminSession", sess)
			return next(c)
		}
	}
}

func bearerCredential(h string) (string, bool) {
	if !strings.HasPrefix(h, "Bearer ") {
		return "", false
	}
	return strings.TrimSpace(strings.TrimPrefix(h, "Bearer ")), true
}

func bearerTokenOK(got, want string) bool {
	wantB := []byte(want)
	gotB := []byte(got)
	if len(gotB) != len(wantB) {
		return false
	}
	return subtle.ConstantTimeCompare(gotB, wantB) == 1
}

func requireSessionOrReadToken(cfg adminConfig) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			if sess, ok := getSession(c, cfg); ok {
				c.Set("adminSession", sess)
				return next(c)
			}
			if cfg.ReadToken != "" {
				if tok, ok := bearerCredential(c.Request().Header.Get("Authorization")); ok && bearerTokenOK(tok, cfg.ReadToken) {
					c.Set(ctxAdminReadOnly, true)
					return next(c)
				}
			}
			return c.JSON(http.StatusUnauthorized, map[string]string{"error": "authentication required"})
		}
	}
}

func adminReadOnlyRequest(c echo.Context) bool {
	v, _ := c.Get(ctxAdminReadOnly).(bool)
	return v
}

func adminSession(c echo.Context) sessionPayload {
	s, _ := c.Get("adminSession").(sessionPayload)
	return s
}

type googleUserInfo struct {
	Email         string `json:"email"`
	VerifiedEmail bool   `json:"verified_email"`
	Name          string `json:"name"`
}

func exchangeGoogleCode(cfg adminConfig, code string) (string, error) {
	vals := url.Values{
		"code":          {code},
		"client_id":     {cfg.GoogleClientID},
		"client_secret": {cfg.GoogleSecret},
		"redirect_uri":  {cfg.PublicURL + "/auth/callback"},
		"grant_type":    {"authorization_code"},
	}
	resp, err := http.PostForm(cfg.GoogleTokenURL, vals)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	var tok struct {
		AccessToken string `json:"access_token"`
	}
	if json.Unmarshal(body, &tok) != nil || tok.AccessToken == "" {
		return "", errOAuth
	}
	return tok.AccessToken, nil
}

func fetchGoogleUser(cfg adminConfig, accessToken string) (googleUserInfo, error) {
	req, _ := http.NewRequest(http.MethodGet, cfg.GoogleUserURL, nil)
	req.Header.Set("Authorization", "Bearer "+accessToken)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return googleUserInfo{}, err
	}
	defer resp.Body.Close()
	var u googleUserInfo
	if err := json.NewDecoder(resp.Body).Decode(&u); err != nil {
		return googleUserInfo{}, err
	}
	return u, nil
}

var errOAuth = echo.NewHTTPError(http.StatusBadRequest, "oauth failed")

func makeSessionForEmail(cfg adminConfig, email, name string) (string, sessionPayload, error) {
	csrfBytes := make([]byte, 16)
	if _, err := rand.Read(csrfBytes); err != nil {
		return "", sessionPayload{}, err
	}
	p := sessionPayload{
		Email: strings.ToLower(email),
		Name:  name,
		CSRF:  hex.EncodeToString(csrfBytes),
		Exp:   time.Now().Add(30 * 24 * time.Hour).Unix(),
	}
	tok, err := signSession(p, cfg.SessionSecret)
	return tok, p, err
}

func oauthStateCookie(c echo.Context, state string, trusted []*net.IPNet) {
	c.SetCookie(&http.Cookie{
		Name:     cookieOAuth,
		Value:    state,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   cookieSecure(c, trusted),
		MaxAge:   600,
	})
}

func readOAuthState(c echo.Context) string {
	cookie, err := c.Cookie(cookieOAuth)
	if err != nil {
		return ""
	}
	return cookie.Value
}

func constantTimeEq(a, b string) bool {
	if len(a) != len(b) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1
}

// adminSharedAsset lists the public-site files the admin pages link to (tokens, fonts, logos).
func adminSharedAsset(p string) bool {
	switch p {
	case "/css/styles.css", "/img/logo-gold.png", "/img/logo-espresso.png":
		return true
	}
	return false
}