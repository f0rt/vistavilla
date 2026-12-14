package main

import (
	"fmt"
	"strings"
)

func smtpDeliveryConfigured(cfg serverConfig) bool {
	return strings.TrimSpace(cfg.SMTPHost) != "" && strings.TrimSpace(cfg.EnquiryFrom) != ""
}

func resolveEnquiryRecipients(cfg serverConfig) ([]string, error) {
	if !smtpDeliveryConfigured(cfg) {
		return nil, nil
	}
	recipients, err := parseEnquiryRecipients(cfg.EnquiryTo)
	if err != nil {
		return nil, fmt.Errorf("ENQUIRY_TO: %w", err)
	}
	if len(recipients) == 0 {
		return nil, fmt.Errorf("ENQUIRY_TO is required when ENQUIRY_FROM is set")
	}
	return recipients, nil
}