package main

import (
	"log"
	"os"
	"strings"
	"time"
)

type adminConfig struct {
	Host            string
	PublicURL       string
	GoogleClientID  string
	GoogleSecret    string
	SessionSecret   []byte
	AllowedEmails   []string
	ReservationsPath string
	NewsletterLogPath string
	BackupDir       string
	BackupKeep      int
	UndoHold        time.Duration
	TestLogin       bool
	ActionsEnabled  bool
	APIToken        string
	ReadToken       string
	PinnedNow       *time.Time
	Enabled         bool
	GoogleTokenURL  string
	GoogleAuthURL   string
	GoogleUserURL   string
}

func loadAdminConfig() adminConfig {
	host := envOr("ADMIN_HOST", "admin.vistavilla.estate")
	pub := envOr("ADMIN_PUBLIC_URL", "")
	if pub == "" {
		pub = "https://" + host
	}
	undoHold, err := time.ParseDuration(envOr("ADMIN_UNDO_HOLD", "10s"))
	if err != nil || undoHold <= 0 {
		undoHold = 10 * time.Second
	}
	keep := envInt("BACKUP_KEEP", 20)
	if keep < 1 {
		keep = 20
	}
	secret := os.Getenv("SESSION_SECRET")
	testLogin := os.Getenv("ADMIN_TEST_LOGIN") == "1"
	clientID := strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_ID"))
	clientSecret := strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_SECRET"))

	if testLogin && clientID != "" {
		log.Fatal("ADMIN_TEST_LOGIN=1 cannot be combined with GOOGLE_CLIENT_ID")
	}

	allowRaw := os.Getenv("ADMIN_ALLOWED_EMAILS")
	var allowed []string
	for _, p := range strings.Split(allowRaw, ",") {
		p = strings.TrimSpace(p)
		if p != "" {
			allowed = append(allowed, strings.ToLower(p))
		}
	}

	enabled := len(secret) >= 32 && len(allowed) > 0 &&
		((clientID != "" && clientSecret != "") || (testLogin && clientID == ""))

	ac := adminConfig{
		Host:              host,
		PublicURL:         strings.TrimRight(pub, "/"),
		GoogleClientID:    clientID,
		GoogleSecret:      clientSecret,
		SessionSecret:     []byte(secret),
		AllowedEmails:     allowed,
		ReservationsPath:  envOr("RESERVATIONS_PATH", "/data/reservations.json"),
		NewsletterLogPath: envOr("NEWSLETTER_LOG_PATH", "/data/newsletter.jsonl"),
		BackupDir:         envOr("BACKUP_DIR", "/data/backups"),
		BackupKeep:        keep,
		UndoHold:          undoHold,
		TestLogin:         testLogin,
		ActionsEnabled:    os.Getenv("ADMIN_ACTIONS_ENABLED") == "1",
		APIToken:          strings.TrimSpace(os.Getenv("ADMIN_API_TOKEN")),
		Enabled:           enabled,
		GoogleTokenURL:    "https://oauth2.googleapis.com/token",
		GoogleAuthURL:     "https://accounts.google.com/o/oauth2/v2/auth",
		GoogleUserURL:     "https://www.googleapis.com/oauth2/v2/userinfo",
	}

	if testLogin {
		if raw := strings.TrimSpace(os.Getenv("ADMIN_NOW")); raw != "" {
			t, err := time.Parse(time.RFC3339, raw)
			if err != nil {
				log.Fatalf("invalid ADMIN_NOW: %v", err)
			}
			tt := t.UTC()
			ac.PinnedNow = &tt
		}
	}

	readToken := strings.TrimSpace(os.Getenv("ADMIN_READ_TOKEN"))
	if readToken != "" && ac.APIToken != "" && readToken == ac.APIToken {
		log.Print("ADMIN_READ_TOKEN must differ from ADMIN_API_TOKEN; read token disabled")
		readToken = ""
	}
	ac.ReadToken = readToken

	if !enabled {
		log.Print("admin disabled")
	}
	return ac
}

func (a adminConfig) emailAllowed(email string) bool {
	e := strings.ToLower(strings.TrimSpace(email))
	for _, x := range a.AllowedEmails {
		if strings.EqualFold(x, e) {
			return true
		}
	}
	return false
}

func stripHostPort(host string) string {
	host = strings.TrimSpace(host)
	if i := strings.Index(host, ":"); i >= 0 {
		host = host[:i]
	}
	return strings.ToLower(host)
}

func (a adminConfig) hostMatches(cHost string) bool {
	return stripHostPort(cHost) == stripHostPort(a.Host)
}