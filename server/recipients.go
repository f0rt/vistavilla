package main

import (
	"fmt"
	"strings"
)

func parseEnquiryRecipients(raw string) ([]string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, nil
	}
	var out []string
	for _, part := range strings.Split(raw, ",") {
		addr := strings.TrimSpace(part)
		if addr == "" {
			continue
		}
		if strings.ContainsAny(addr, "<>") || strings.Contains(addr, " ") {
			return nil, fmt.Errorf("invalid enquiry recipient %q: bare email address required", addr)
		}
		if !isValidEmail(addr) {
			return nil, fmt.Errorf("invalid enquiry recipient %q", addr)
		}
		out = append(out, addr)
	}
	if len(out) == 0 {
		return nil, nil
	}
	return out, nil
}