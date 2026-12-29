// Package country knows the countries a shop can be in: what people there pay with, and how they
// write amounts and days.
package country

import (
	"context"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
)

// Country is what a shop in it starts with. Staff can choose others.
type Country struct {
	Code           string `json:"code" doc:"ISO 3166-1, such as VN."`
	Currency       string `json:"currency" doc:"ISO 4217, such as VND."`
	CurrencyDigits int    `json:"currencyDigits" doc:"How many decimals an amount in it has. The API counts in the smallest unit: 1250 is 12.50 with two."`
	Locale         string `json:"locale" doc:"How numbers are written there, as a language tag. English where the language has its own script."`
	Language       string `json:"language" doc:"What a shop there talks to its customers in, of the ones it can choose."`
	Timezone       string `json:"timezone" doc:"Where most people live, if there are several."`
	DateFormat     string `json:"dateFormat"`
	TimeFormat     string `json:"timeFormat" enum:"24h,12h"`
	TaxName        string `json:"taxName" doc:"What people there call the tax on what they buy. Empty where shops charge none, or it isn't that simple."`
	TaxRateBps     *int32 `json:"taxRateBps" doc:"What most goods are taxed at. Null where it differs from place to place."`
	TaxIncluded    bool   `json:"taxIncluded" doc:"Whether shops there show prices with the tax in them."`
	amount         string // An example: ¤ is the currency, _ a space that doesn't break.
}

// All are the countries to choose from, Vietnam first.
var All = []Country{
	{Code: "VN", Currency: "VND", Locale: "vi-VN", Timezone: "Asia/Ho_Chi_Minh", DateFormat: "dd/MM/yyyy", amount: "1.234,5_¤"},
	// Asia
	{Code: "SG", Currency: "SGD", Locale: "en-SG", Timezone: "Asia/Singapore", DateFormat: "dd/MM/yyyy", amount: "¤1,234.5"},
	{Code: "MY", Currency: "MYR", Locale: "en-MY", Timezone: "Asia/Singapore", DateFormat: "dd/MM/yyyy", amount: "¤_1,234.5"},
	{Code: "TH", Currency: "THB", Locale: "en-TH", Timezone: "Asia/Bangkok", DateFormat: "dd/MM/yyyy", amount: "¤1,234.5"},
	{Code: "ID", Currency: "IDR", Locale: "id-ID", Timezone: "Asia/Jakarta", DateFormat: "dd/MM/yyyy", amount: "¤_1.234,5"},
	{Code: "PH", Currency: "PHP", Locale: "en-PH", Timezone: "Asia/Singapore", DateFormat: "MM/dd/yyyy", amount: "¤1,234.5"},
	{Code: "KH", Currency: "KHR", Locale: "en-KH", Timezone: "Asia/Bangkok", DateFormat: "dd/MM/yyyy", amount: "¤1,234.5"},
	{Code: "LA", Currency: "LAK", Locale: "en-LA", Timezone: "Asia/Bangkok", DateFormat: "dd/MM/yyyy", amount: "¤1,234.5"},
	{Code: "JP", Currency: "JPY", Locale: "en-JP", Timezone: "Asia/Tokyo", DateFormat: "yyyy-MM-dd", amount: "¤1,234.5"},
	{Code: "KR", Currency: "KRW", Locale: "en-KR", Timezone: "Asia/Seoul", DateFormat: "yyyy-MM-dd", amount: "¤1,234.5"},
	{Code: "CN", Currency: "CNY", Locale: "en-CN", Timezone: "Asia/Shanghai", DateFormat: "yyyy-MM-dd", amount: "¤1,234.5"},
	{Code: "TW", Currency: "TWD", Locale: "en-TW", Timezone: "Asia/Taipei", DateFormat: "yyyy-MM-dd", amount: "¤1,234.5"},
	{Code: "HK", Currency: "HKD", Locale: "en-HK", Timezone: "Asia/Shanghai", DateFormat: "dd/MM/yyyy", amount: "¤1,234.5"},
	{Code: "AE", Currency: "AED", Locale: "en-AE", Timezone: "Asia/Dubai", DateFormat: "dd/MM/yyyy", amount: "¤_1,234.5"},
	// Oceania and America
	{Code: "AU", Currency: "AUD", Locale: "en-AU", Timezone: "Australia/Sydney", DateFormat: "dd/MM/yyyy", amount: "¤1,234.5"},
	{Code: "NZ", Currency: "NZD", Locale: "en-NZ", Timezone: "Pacific/Auckland", DateFormat: "dd/MM/yyyy", amount: "¤1,234.5"},
	{Code: "US", Currency: "USD", Locale: "en-US", Timezone: "America/New_York", DateFormat: "MM/dd/yyyy", amount: "¤1,234.5"},
	{Code: "CA", Currency: "CAD", Locale: "en-CA", Timezone: "America/New_York", DateFormat: "yyyy-MM-dd", amount: "¤1,234.5"},
	{Code: "MX", Currency: "MXN", Locale: "es-MX", Timezone: "America/Mexico_City", DateFormat: "dd/MM/yyyy", amount: "¤1,234.5"},
	{Code: "BR", Currency: "BRL", Locale: "pt-BR", Timezone: "America/Sao_Paulo", DateFormat: "dd/MM/yyyy", amount: "¤_1.234,5"},
	// Europe
	{Code: "GB", Currency: "GBP", Locale: "en-GB", Timezone: "Europe/London", DateFormat: "dd/MM/yyyy", amount: "¤1,234.5"},
	{Code: "IE", Currency: "EUR", Locale: "en-IE", Timezone: "Europe/London", DateFormat: "dd/MM/yyyy", amount: "¤1,234.5"},
	{Code: "DE", Currency: "EUR", Locale: "de-DE", Timezone: "Europe/Paris", DateFormat: "dd.MM.yyyy", amount: "1.234,5_¤"},
	{Code: "FR", Currency: "EUR", Locale: "fr-FR", Timezone: "Europe/Paris", DateFormat: "dd/MM/yyyy", amount: "1_234,5_¤"},
	{Code: "ES", Currency: "EUR", Locale: "es-ES", Timezone: "Europe/Paris", DateFormat: "dd/MM/yyyy", amount: "1.234,5_¤"},
	{Code: "PT", Currency: "EUR", Locale: "pt-PT", Timezone: "Europe/London", DateFormat: "dd/MM/yyyy", amount: "1_234,5_¤"},
	{Code: "IT", Currency: "EUR", Locale: "it-IT", Timezone: "Europe/Paris", DateFormat: "dd/MM/yyyy", amount: "1.234,5_¤"},
	{Code: "NL", Currency: "EUR", Locale: "nl-NL", Timezone: "Europe/Paris", DateFormat: "dd-MM-yyyy", amount: "¤_1.234,5"},
	{Code: "BE", Currency: "EUR", Locale: "nl-BE", Timezone: "Europe/Paris", DateFormat: "dd/MM/yyyy", amount: "¤_1.234,5"},
	{Code: "LU", Currency: "EUR", Locale: "fr-LU", Timezone: "Europe/Paris", DateFormat: "dd/MM/yyyy", amount: "1.234,5_¤"},
	{Code: "AT", Currency: "EUR", Locale: "de-AT", Timezone: "Europe/Paris", DateFormat: "dd.MM.yyyy", amount: "¤_1.234,5"},
	{Code: "CH", Currency: "CHF", Locale: "de-CH", Timezone: "Europe/Paris", DateFormat: "dd.MM.yyyy", amount: "¤_1'234.5"},
	{Code: "DK", Currency: "DKK", Locale: "da-DK", Timezone: "Europe/Paris", DateFormat: "dd.MM.yyyy", amount: "1.234,5_¤"},
	{Code: "SE", Currency: "SEK", Locale: "sv-SE", Timezone: "Europe/Paris", DateFormat: "yyyy-MM-dd", amount: "1_234,5_¤"},
	{Code: "NO", Currency: "NOK", Locale: "nb-NO", Timezone: "Europe/Paris", DateFormat: "dd.MM.yyyy", amount: "1_234,5_¤"},
	{Code: "FI", Currency: "EUR", Locale: "fi-FI", Timezone: "Europe/Athens", DateFormat: "dd.MM.yyyy", amount: "1_234,5_¤"},
	{Code: "PL", Currency: "PLN", Locale: "pl-PL", Timezone: "Europe/Paris", DateFormat: "dd.MM.yyyy", amount: "1_234,5_¤"},
	{Code: "CZ", Currency: "CZK", Locale: "cs-CZ", Timezone: "Europe/Paris", DateFormat: "dd.MM.yyyy", amount: "1_234,5_¤"},
	{Code: "SK", Currency: "EUR", Locale: "sk-SK", Timezone: "Europe/Paris", DateFormat: "dd.MM.yyyy", amount: "1_234,5_¤"},
	{Code: "HU", Currency: "HUF", Locale: "hu-HU", Timezone: "Europe/Paris", DateFormat: "yyyy-MM-dd", amount: "1_234,5_¤"},
	{Code: "RO", Currency: "RON", Locale: "ro-RO", Timezone: "Europe/Athens", DateFormat: "dd.MM.yyyy", amount: "1.234,5_¤"},
	{Code: "BG", Currency: "EUR", Locale: "bg-BG", Timezone: "Europe/Athens", DateFormat: "dd.MM.yyyy", amount: "1_234,5_¤"},
	{Code: "GR", Currency: "EUR", Locale: "el-GR", Timezone: "Europe/Athens", DateFormat: "dd/MM/yyyy", amount: "1.234,5_¤"},
	{Code: "CY", Currency: "EUR", Locale: "el-CY", Timezone: "Europe/Athens", DateFormat: "dd/MM/yyyy", amount: "1.234,5_¤"},
	{Code: "MT", Currency: "EUR", Locale: "en-MT", Timezone: "Europe/Paris", DateFormat: "dd/MM/yyyy", amount: "¤1,234.5"},
	{Code: "HR", Currency: "EUR", Locale: "hr-HR", Timezone: "Europe/Paris", DateFormat: "dd.MM.yyyy", amount: "1.234,5_¤"},
	{Code: "SI", Currency: "EUR", Locale: "sl-SI", Timezone: "Europe/Paris", DateFormat: "dd.MM.yyyy", amount: "1.234,5_¤"},
	{Code: "EE", Currency: "EUR", Locale: "et-EE", Timezone: "Europe/Athens", DateFormat: "dd.MM.yyyy", amount: "1_234,5_¤"},
	{Code: "LV", Currency: "EUR", Locale: "lv-LV", Timezone: "Europe/Athens", DateFormat: "dd.MM.yyyy", amount: "1_234,5_¤"},
	{Code: "LT", Currency: "EUR", Locale: "lt-LT", Timezone: "Europe/Athens", DateFormat: "yyyy-MM-dd", amount: "1_234,5_¤"},
}

// The rate of most goods from January 2027 on. Brazil is missing: it's replacing its taxes until 2033.
var vat = map[string]int32{
	"VN": 1000, "TH": 700, "ID": 1100, "PH": 1200, "KH": 1000, "LA": 1000, "JP": 1000, "KR": 1000, "CN": 1300, "TW": 500, "AE": 500,
	"MX": 1600, "GB": 2000, "CH": 810, "NO": 2500,
	"AT": 2000, "BE": 2100, "BG": 2000, "HR": 2500, "CY": 1900, "CZ": 2100, "DK": 2500, "EE": 2400, "FI": 2550, "FR": 2000, "DE": 1900, "GR": 2400,
	"HU": 2700, "IE": 2300, "IT": 2200, "LV": 2100, "LT": 2100, "LU": 1700, "MT": 1800, "NL": 2100, "PL": 2300, "PT": 2300, "RO": 2100, "SK": 2300,
	"SI": 2200, "ES": 2100, "SE": 2500,
}

func init() {
	for i := range All {
		c := &All[i]
		c.CurrencyDigits, c.Language, c.TaxIncluded = Digits(c.Currency), "en", true
		c.TimeFormat = "24h"
		if strings.Contains("AE AU CA CY GR HK KH KR MX MY NZ PH SG TW US", c.Code) {
			c.TimeFormat = "12h"
		}
		if rate, ok := vat[c.Code]; ok {
			c.TaxName, c.TaxRateBps = "VAT", &rate
		}
		switch c.Code {
		case "VN":
			c.Language = "vi"
		case "SG":
			c.TaxName, c.TaxRateBps = "GST", new(int32(900))
		case "AU":
			c.TaxName, c.TaxRateBps = "GST", new(int32(1000))
		case "NZ":
			c.TaxName, c.TaxRateBps = "GST", new(int32(1500))
		case "JP":
			c.TaxName = "Consumption tax"
		case "HK", "MY": // Malaysia taxes makers and importers, not shops.
			c.TaxRateBps = new(int32(0))
		case "US":
			c.TaxName, c.TaxIncluded = "Sales tax", false
		case "CA":
			c.TaxName, c.TaxIncluded = "GST/HST", false
		}
	}
}

// Get finds a country, or Vietnam and false for a code that isn't in All.
func Get(code string) (c Country, known bool) {
	if i := slices.IndexFunc(All, func(c Country) bool { return c.Code == code }); i >= 0 {
		return All[i], true
	}
	return All[0], false
}

// OfShop reads the country the shop is in. Staff can change it at any time, so ask for it on every request.
func OfShop(ctx context.Context, db interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}) (code string, err error) {
	err = db.QueryRow(ctx, `SELECT country FROM regional_setting`).Scan(&code)
	return code, err
}

// Uses says whether any of the countries uses the currency. No others can be chosen.
func Uses(currency string) bool {
	return slices.ContainsFunc(All, func(c Country) bool { return c.Currency == currency })
}
