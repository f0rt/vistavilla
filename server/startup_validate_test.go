package main

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestResolveEnquiryRecipientsSkippedWithoutSMTP(t *testing.T) {
	cfg := serverConfig{EnquiryTo: "bad"}
	got, err := resolveEnquiryRecipients(cfg)
	require.NoError(t, err)
	require.Nil(t, got)
}

func TestResolveEnquiryRecipientsFailsWhenSMTPConfiguredInvalid(t *testing.T) {
	cfg := serverConfig{
		SMTPHost:    "smtp.example.com",
		EnquiryFrom: "from@example.com",
		EnquiryTo:   "good@example.com, not-an-email",
	}
	_, err := resolveEnquiryRecipients(cfg)
	require.Error(t, err)
	require.Contains(t, err.Error(), "ENQUIRY_TO:")
}

func TestResolveEnquiryRecipientsRequiresAtLeastOne(t *testing.T) {
	cfg := serverConfig{
		SMTPHost:    "smtp.example.com",
		EnquiryFrom: "from@example.com",
		EnquiryTo:   " , ",
	}
	_, err := resolveEnquiryRecipients(cfg)
	require.Error(t, err)
	require.Contains(t, err.Error(), "ENQUIRY_TO is required")
}