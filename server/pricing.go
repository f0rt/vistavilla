package main

import (
	"math"
	"strings"
	"time"
)

const (
	rateChangeDateISO = "2027-02-01"
	currentNightlyEur = 300.0
	nextNightlyEur    = 350.0
)

type stayCalc struct {
	Nights            int
	CurrentTierNights int
	NextTierNights    int
	SubtotalEur       float64
}

type pricingResult struct {
	stayCalc
	LongStayPercent     int
	LongStayDiscount    float64
	VistaActive         bool
	VistaDiscount       float64
	DiscountEur         float64
	ReducedSubtotalEur      float64
	PrePromoTotalEur        float64
	BookingPromoApplied     bool
	BookingPromoPerNightEur float64
	BookingPromoDiscountEur float64
	GrandTotalEur           float64
	ClientTotalMismatch bool
}

func parseIsoDate(iso string) (time.Time, bool) {
	if iso == "" || len(iso) != 10 {
		return time.Time{}, false
	}
	t, err := time.ParseInLocation("2006-01-02", iso, time.UTC)
	if err != nil {
		return time.Time{}, false
	}
	if t.Format("2006-01-02") != iso {
		return time.Time{}, false
	}
	return t, true
}

func calculateStayPrice(checkin, checkout string) (*stayCalc, bool) {
	start, ok := parseIsoDate(checkin)
	if !ok {
		return nil, false
	}
	end, ok := parseIsoDate(checkout)
	if !ok {
		return nil, false
	}
	nights := int(end.Sub(start).Hours() / 24)
	if nights <= 0 || nights > 365 {
		return nil, false
	}
	change, _ := parseIsoDate(rateChangeDateISO)
	var curN, nextN int
	for i := 0; i < nights; i++ {
		day := start.AddDate(0, 0, i)
		if day.Before(change) {
			curN++
		} else {
			nextN++
		}
	}
	sub := float64(curN)*currentNightlyEur + float64(nextN)*nextNightlyEur
	return &stayCalc{
		Nights:            nights,
		CurrentTierNights: curN,
		NextTierNights:    nextN,
		SubtotalEur:       roundMoney(sub),
	}, true
}

func roundMoney(amount float64) float64 {
	return math.Round(amount*100) / 100
}

func longStayPercent(nights int) int {
	if nights >= 30 {
		return 30
	}
	if nights >= 7 {
		return 15
	}
	return 0
}

func computeStayPricing(checkin, checkout, promoCode string, clientTotal *float64) (*pricingResult, bool) {
	calc, ok := calculateStayPrice(checkin, checkout)
	if !ok {
		return nil, false
	}
	code := strings.TrimSpace(strings.ToUpper(promoCode))
	longPct := longStayPercent(calc.Nights)
	longDisc := 0.0
	if longPct > 0 {
		longDisc = roundMoney(calc.SubtotalEur * float64(longPct) / 100)
	}
	vistaActive := code == "VISTA10" && calc.Nights < 7
	vistaDisc := 0.0
	if vistaActive {
		vistaDisc = roundMoney(calc.SubtotalEur * 0.1)
	}
	disc := longDisc
	if disc == 0 {
		disc = vistaDisc
	}
	grand := roundMoney(calc.SubtotalEur - disc)
	res := &pricingResult{
		stayCalc:         *calc,
		LongStayPercent:  longPct,
		LongStayDiscount: longDisc,
		VistaActive:      vistaActive,
		VistaDiscount:    vistaDisc,
		DiscountEur:      disc,
		GrandTotalEur:    grand,
	}
	if clientTotal != nil && math.Abs(*clientTotal-res.GrandTotalEur) > 0.01 {
		res.ClientTotalMismatch = true
	}
	return res, true
}

func quoteStayPricing(checkin, checkout, promoCode string, promoCfg bookingPromoConfig, bookingTime time.Time, clientTotal *float64) (*pricingResult, bool) {
	calc, ok := calculateStayPrice(checkin, checkout)
	if !ok {
		return nil, false
	}
	code := strings.TrimSpace(strings.ToUpper(promoCode))
	vistaEntered := code == "VISTA10"
	fullSub := calc.SubtotalEur
	subForPct := fullSub
	var bookingPerNight, bookingDisc float64
	bookingApplied := false
	if bookingPromoEligible(promoCfg, bookingTime, checkin, checkout, calc.Nights, vistaEntered) {
		reduced, ok := reducedSubtotalWithPerNightPromo(checkin, checkout, promoCfg.PerNightEur)
		if ok {
			bookingApplied = true
			bookingPerNight = promoCfg.PerNightEur
			bookingDisc = roundMoney(fullSub - reduced)
			subForPct = reduced
		}
	}
	longPct := longStayPercent(calc.Nights)
	longDisc := 0.0
	if longPct > 0 {
		longDisc = roundMoney(subForPct * float64(longPct) / 100)
	}
	vistaActive := vistaEntered && calc.Nights < 7
	vistaDisc := 0.0
	if vistaActive {
		vistaDisc = roundMoney(subForPct * 0.1)
	}
	disc := longDisc
	if disc == 0 {
		disc = vistaDisc
	}
	grand := roundMoney(subForPct - disc)
	if grand < 0 {
		grand = 0
	}
	res := &pricingResult{
		stayCalc:                *calc,
		LongStayPercent:         longPct,
		LongStayDiscount:        longDisc,
		VistaActive:             vistaActive,
		VistaDiscount:           vistaDisc,
		DiscountEur:             disc,
		ReducedSubtotalEur:      subForPct,
		PrePromoTotalEur:        fullSub,
		BookingPromoApplied:     bookingApplied,
		BookingPromoPerNightEur: bookingPerNight,
		BookingPromoDiscountEur: bookingDisc,
		GrandTotalEur:           grand,
	}
	if clientTotal != nil && math.Abs(*clientTotal-res.GrandTotalEur) > 0.01 {
		res.ClientTotalMismatch = true
	}
	return res, true
}