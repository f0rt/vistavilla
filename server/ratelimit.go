package main

import (
	"sync"
	"time"

	"github.com/labstack/echo/v4/middleware"
	"golang.org/x/time/rate"
)

type ipRateStore struct {
	mu       sync.Mutex
	limit    int
	window   time.Duration
	visitors map[string]*rate.Limiter
	lastSeen map[string]time.Time
}

func newIPRateStore(limit int, window time.Duration) middleware.RateLimiterStore {
	return &ipRateStore{
		limit:    limit,
		window:   window,
		visitors: make(map[string]*rate.Limiter),
		lastSeen: make(map[string]time.Time),
	}
}

func (s *ipRateStore) Allow(identifier string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	now := time.Now()
	if t, ok := s.lastSeen[identifier]; ok && now.Sub(t) > s.window*2 {
		delete(s.visitors, identifier)
		delete(s.lastSeen, identifier)
	}

	lim, exists := s.visitors[identifier]
	if !exists {
		lim = rate.NewLimiter(rate.Every(s.window/time.Duration(s.limit)), s.limit)
		s.visitors[identifier] = lim
	}
	s.lastSeen[identifier] = now
	return lim.Allow(), nil
}