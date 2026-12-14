package main

import (
	"fmt"
	"net"
	"strings"

	"github.com/labstack/echo/v4"
)

func parseTrustedProxies(raw string) ([]*net.IPNet, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, nil
	}
	var nets []*net.IPNet
	for _, part := range strings.Split(raw, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		ipNet, err := parseTrustedProxyEntry(part)
		if err != nil {
			return nil, err
		}
		nets = append(nets, ipNet)
	}
	if len(nets) == 0 {
		return nil, nil
	}
	return nets, nil
}

func parseTrustedProxyEntry(part string) (*net.IPNet, error) {
	if strings.Contains(part, "/") {
		_, ipNet, err := net.ParseCIDR(part)
		if err != nil {
			return nil, fmt.Errorf("TRUSTED_PROXIES: invalid CIDR %q: %w", part, err)
		}
		return ipNet, nil
	}
	ip := net.ParseIP(part)
	if ip == nil {
		return nil, fmt.Errorf("TRUSTED_PROXIES: invalid IP %q", part)
	}
	if ip4 := ip.To4(); ip4 != nil {
		return &net.IPNet{IP: ip4, Mask: net.CIDRMask(32, 32)}, nil
	}
	return &net.IPNet{IP: ip, Mask: net.CIDRMask(128, 128)}, nil
}

func formatTrustedProxies(nets []*net.IPNet) []string {
	if len(nets) == 0 {
		return nil
	}
	out := make([]string, 0, len(nets))
	for _, n := range nets {
		out = append(out, n.String())
	}
	return out
}

// ipExtractorForTrustedProxies returns an IP extractor for rate limiting.
// With no trusted proxies, only the direct TCP peer address is used (X-Forwarded-For is ignored).
func ipExtractorForTrustedProxies(trusted []*net.IPNet) echo.IPExtractor {
	if len(trusted) == 0 {
		return echo.ExtractIPDirect()
	}
	opts := []echo.TrustOption{
		echo.TrustLoopback(false),
		echo.TrustLinkLocal(false),
		echo.TrustPrivateNet(false),
	}
	for _, n := range trusted {
		opts = append(opts, echo.TrustIPRange(n))
	}
	return echo.ExtractIPFromXFFHeader(opts...)
}