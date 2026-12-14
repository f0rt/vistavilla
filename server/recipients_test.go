package main

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestParseEnquiryRecipientsSingle(t *testing.T) {
	got, err := parseEnquiryRecipients("host@example.com")
	require.NoError(t, err)
	require.Equal(t, []string{"host@example.com"}, got)
}

func TestParseEnquiryRecipientsMultiple(t *testing.T) {
	got, err := parseEnquiryRecipients("  a@example.com , b@example.com,  , c@example.com ")
	require.NoError(t, err)
	require.Equal(t, []string{"a@example.com", "b@example.com", "c@example.com"}, got)
}

func TestParseEnquiryRecipientsRejectsInvalid(t *testing.T) {
	_, err := parseEnquiryRecipients("good@example.com,not-an-email")
	require.Error(t, err)
}

func TestParseEnquiryRecipientsRejectsDisplayName(t *testing.T) {
	_, err := parseEnquiryRecipients(`Owner <owner@example.com>`)
	require.Error(t, err)
	require.Contains(t, err.Error(), "bare email address required")
}