package main

import (
	"fmt"
	"net/mail"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

var phoneDigitRe = regexp.MustCompile(`^[+\d\s().\-/]{6,24}$`)

type fieldErrors map[string]string

func (fe fieldErrors) merge(other fieldErrors) {
	for k, v := range other {
		fe[k] = v
	}
}

func msg(lang, bg, en string) string {
	if lang == "en" {
		return en
	}
	return bg
}

func bookingLeadCheckinError(lang string, days int) string {
	return msg(lang,
		fmt.Sprintf("Резервации поне %d дни преди пристигане.", days),
		fmt.Sprintf("Bookings at least %d days before arrival.", days))
}

func minStayError(lang string) string {
	return msg(lang,
		"Минималният престой е 2 нощувки.",
		"The minimum stay is 2 nights.")
}

func validateEnquiry(in enquiryInput, lang string, cfg serverConfig, bookingTime time.Time) (fieldErrors, *pricingResult, bool) {
	errs := fieldErrors{}

	name := strings.TrimSpace(in.Name)
	if name == "" {
		errs["name"] = msg(lang,
			"Моля, въведете вашето име.",
			"Please enter your name.")
	} else if utf8.RuneCountInString(name) > 100 {
		errs["name"] = msg(lang,
			"Името е твърде дълго (макс. 100 знака).",
			"Name is too long (max 100 characters).")
	}

	contact := strings.TrimSpace(in.Contact)
	if contact == "" {
		errs["contact"] = msg(lang,
			"Моля, въведете телефон или имейл.",
			"Please enter a phone number or email.")
	} else if !validContact(contact) {
		errs["contact"] = msg(lang,
			"Моля, въведете валиден телефонен номер или имейл адрес.",
			"Please enter a valid phone number or email address.")
	}

	note := strings.TrimSpace(in.Note)
	if utf8.RuneCountInString(note) > 2000 {
		errs["note"] = msg(lang,
			"Съобщението е твърде дълго (макс. 2000 знака).",
			"Message is too long (max 2000 characters).")
	}

	if in.Checkin != "" || in.Checkout != "" {
		if in.Checkin == "" {
			errs["checkin"] = msg(lang,
				"Моля, изберете дата на пристигане.",
				"Please select a check-in date.")
		}
		if in.Checkout == "" {
			errs["checkout"] = msg(lang,
				"Моля, изберете дата на заминаване.",
				"Please select a check-out date.")
		}
		if in.Checkin != "" && in.Checkout != "" {
			start, ok1 := parseIsoDate(in.Checkin)
			end, ok2 := parseIsoDate(in.Checkout)
			if !ok1 || !ok2 || !end.After(start) {
				errs["checkout"] = msg(lang,
					"Заминаването трябва да е след пристигането",
					"Check-out must be after check-in")
			} else if nights := nightsBetween(in.Checkin, in.Checkout); nights < MinStayNights {
				errs["checkout"] = minStayError(lang)
			}
		}
		if in.Checkin != "" && errs["checkin"] == "" {
			minLead := cfg.BookingRules.MinLeadDays
			if minLead > 0 {
				lead, ok := cfg.BookingRules.leadDaysSofia(bookingTime, in.Checkin)
				if !ok || lead < minLead {
					errs["checkin"] = bookingLeadCheckinError(lang, minLead)
				}
			}
		}
	}

	if in.Adults < 1 || in.Adults > 8 {
		errs["adults"] = msg(lang,
			"Възрастните трябва да са между 1 и 8.",
			"Adults must be between 1 and 8.")
	}
	if in.Children < 0 || in.Children > 6 {
		errs["children"] = msg(lang,
			"Децата трябва да са между 0 и 6.",
			"Children must be between 0 and 6.")
	}

	var pricing *pricingResult
	if in.Checkin != "" && in.Checkout != "" && errs["checkout"] == "" && errs["checkin"] == "" {
		var clientTotal *float64
		if in.Total > 0 {
			clientTotal = &in.Total
		}
		var ok bool
		pricing, ok = quoteStayPricing(in.Checkin, in.Checkout, in.Promo, cfg.BookingPromo, bookingTime, clientTotal)
		if !ok {
			errs["nights"] = msg(lang,
				"Невалиден брой нощувки (1–365).",
				"Invalid stay length (1–365 nights).")
		} else if in.Nights > 0 && in.Nights != pricing.Nights {
			errs["nights"] = msg(lang,
				"Броят нощувки не съвпада с избраните дати.",
				"Night count does not match the selected dates.")
		}
	}

	if len(errs) > 0 {
		return errs, pricing, true
	}
	return nil, pricing, true
}

func validContact(val string) bool {
	if isValidEmail(val) {
		return true
	}
	if !phoneDigitRe.MatchString(val) {
		return false
	}
	digits := regexp.MustCompile(`\D`).ReplaceAllString(val, "")
	return len(digits) >= 6 && len(digits) <= 20
}

func isValidEmail(val string) bool {
	val = strings.TrimSpace(val)
	if val == "" {
		return false
	}
	at := strings.LastIndex(val, "@")
	if at < 1 || at >= len(val)-3 {
		return false
	}
	_, err := mail.ParseAddress(val)
	return err == nil
}