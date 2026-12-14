package main

import (
	"net"

	"github.com/labstack/echo/v4"
)

// proxyAwareIPExtractor returns the client IP for rate limiting when the app sits behind Caddy
// or another reverse proxy on the Docker network (172.16.0.0/12).
func proxyAwareIPExtractor() echo.IPExtractor {
	_, cidr172, _ := net.ParseCIDR("172.16.0.0/12")
	return echo.ExtractIPFromXFFHeader(
		echo.TrustPrivateNet(false),
		echo.TrustLinkLocal(false),
		echo.TrustLoopback(true),
		echo.TrustIPRange(cidr172),
	)
}