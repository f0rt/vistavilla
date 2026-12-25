package main

import (
	"net/url"
	"strings"
)

const (
	srcGoogle      = "Google"
	srcOtherSearch = "Other search"
	srcFacebook    = "Facebook / Instagram"
	srcAI          = "AI assistants"
	srcOLX         = "OLX"
	srcBazar       = "bazar.bg"
	srcPochivka    = "pochivka.bg"
	srcBooking     = "Booking.com"
	srcAirbnb      = "Airbnb"
	srcAlo         = "alo.bg"
	srcGrabo       = "grabo.bg"
	srcVila        = "vila.bg"
	srcHomes       = "homes.bg"
	srcImot        = "imot.bg"
	srcOink        = "oink.bg"
	srcBGVakancia  = "bgvakancia.com"
	srcCasai       = "casai.com"
	srcOtherSites  = "Other sites"
	srcDirect      = "Direct or unknown"
)

// More specific hosts first so gemini.google.com is AI, not Google.
var referrerDomainRules = []struct {
	domain string
	source string
}{
	{"gemini.google.com", srcAI},
	{"copilot.microsoft.com", srcAI},
	{"mail.google.com", srcOtherSites},
	{"com.google.android.googlequicksearchbox", srcGoogle},
	{"chat.openai.com", srcAI},
	{"chatgpt.com", srcAI},
	{"perplexity.ai", srcAI},
	{"claude.ai", srcAI},
	{"anthropic.com", srcAI},
	{"facebook.com", srcFacebook},
	{"fb.com", srcFacebook},
	{"fb.me", srcFacebook},
	{"instagram.com", srcFacebook},
	{"m.me", srcFacebook},
	{"messenger.com", srcFacebook},
	{"l.instagram.com", srcFacebook},
	{"google.com", srcGoogle},
	{"google.bg", srcGoogle},
	{"google.co.uk", srcGoogle},
	{"google.de", srcGoogle},
	{"google.fr", srcGoogle},
	{"google.it", srcGoogle},
	{"google.es", srcGoogle},
	{"google.nl", srcGoogle},
	{"google.pl", srcGoogle},
	{"google.ro", srcGoogle},
	{"google.gr", srcGoogle},
	{"google.at", srcGoogle},
	{"google.ch", srcGoogle},
	{"google.ie", srcGoogle},
	{"google.ca", srcGoogle},
	{"google.com.au", srcGoogle},
	{"google.co.in", srcGoogle},
	{"google.rs", srcGoogle},
	{"google.hr", srcGoogle},
	{"google.cz", srcGoogle},
	{"google.sk", srcGoogle},
	{"google.hu", srcGoogle},
	{"google.pt", srcGoogle},
	{"google.se", srcGoogle},
	{"google.no", srcGoogle},
	{"google.dk", srcGoogle},
	{"google.fi", srcGoogle},
	{"google.be", srcGoogle},
	{"google.lt", srcGoogle},
	{"google.lv", srcGoogle},
	{"google.ee", srcGoogle},
	{"google.si", srcGoogle},
	{"google.com.tr", srcGoogle},
	{"bing.com", srcOtherSearch},
	{"duckduckgo.com", srcOtherSearch},
	{"yahoo.com", srcOtherSearch},
	{"ecosia.org", srcOtherSearch},
	{"yandex.ru", srcOtherSearch},
	{"yandex.com", srcOtherSearch},
	{"yandex.by", srcOtherSearch},
	{"ya.ru", srcOtherSearch},
	{"baidu.com", srcOtherSearch},
	{"search.brave.com", srcOtherSearch},
	{"olx.bg", srcOLX},
	{"olx.com", srcOLX},
	{"bazar.bg", srcBazar},
	{"pochivka.bg", srcPochivka},
	{"booking.com", srcBooking},
	{"airbnb.com", srcAirbnb},
	{"airbnb.bg", srcAirbnb},
	{"alo.bg", srcAlo},
	{"grabo.bg", srcGrabo},
	{"vila.bg", srcVila},
	{"homes.bg", srcHomes},
	{"imot.bg", srcImot},
	{"oink.bg", srcOink},
	{"bgvakancia.com", srcBGVakancia},
	{"casai.com", srcCasai},
}

var utmSourceMap = map[string]string{
	"google":         srcGoogle,
	"bing":           srcOtherSearch,
	"duckduckgo":     srcOtherSearch,
	"ddg":            srcOtherSearch,
	"yahoo":          srcOtherSearch,
	"ecosia":         srcOtherSearch,
	"yandex":         srcOtherSearch,
	"baidu":          srcOtherSearch,
	"facebook":       srcFacebook,
	"fb":             srcFacebook,
	"instagram":      srcFacebook,
	"ig":             srcFacebook,
	"chatgpt":        srcAI,
	"openai":         srcAI,
	"perplexity":     srcAI,
	"gemini":         srcAI,
	"copilot":        srcAI,
	"claude":         srcAI,
	"olx":            srcOLX,
	"bazar":          srcBazar,
	"bazar.bg":       srcBazar,
	"pochivka":       srcPochivka,
	"pochivka.bg":    srcPochivka,
	"booking":        srcBooking,
	"booking.com":    srcBooking,
	"airbnb":         srcAirbnb,
	"alo":            srcAlo,
	"alo.bg":         srcAlo,
	"grabo":          srcGrabo,
	"grabo.bg":       srcGrabo,
	"vila":           srcVila,
	"vila.bg":        srcVila,
	"homes":          srcHomes,
	"homes.bg":       srcHomes,
	"imot":           srcImot,
	"imot.bg":        srcImot,
	"oink":           srcOink,
	"oink.bg":        srcOink,
	"bgvakancia":     srcBGVakancia,
	"bgvakancia.com": srcBGVakancia,
	"casai":          srcCasai,
	"casai.com":      srcCasai,
}

func hostMatchesDomain(host, domain string) bool {
	host = strings.ToLower(strings.TrimSuffix(strings.TrimSpace(host), "."))
	domain = strings.ToLower(domain)
	if host == "" || domain == "" {
		return false
	}
	return host == domain || strings.HasSuffix(host, "."+domain)
}

func classifyReferrerHost(host string) string {
	host = strings.ToLower(strings.TrimSuffix(strings.TrimSpace(host), "."))
	if host == "" {
		return srcDirect
	}
	for _, rule := range referrerDomainRules {
		if hostMatchesDomain(host, rule.domain) {
			return rule.source
		}
	}
	return srcOtherSites
}

func classifyUTM(utm string) (source string, present bool) {
	u := strings.ToLower(strings.TrimSpace(utm))
	if u == "" {
		return "", false
	}
	if s, ok := utmSourceMap[u]; ok {
		return s, true
	}
	host := referrerHostOnly(u)
	if host == "" {
		host = strings.TrimSuffix(u, ".")
	}
	if src := classifyReferrerHost(host); src != srcDirect {
		return src, true
	}
	return srcOtherSites, true
}

func classifyVisitSource(utm, referrerHost string) string {
	if src, ok := classifyUTM(utm); ok {
		return src
	}
	return classifyReferrerHost(referrerHost)
}

func referrerHostOnly(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	if strings.Contains(raw, "://") {
		u, err := url.Parse(raw)
		if err != nil {
			return ""
		}
		return strings.ToLower(stripHostPort(u.Host))
	}
	if strings.ContainsAny(raw, "/?#") {
		return ""
	}
	return strings.ToLower(stripHostPort(raw))
}
