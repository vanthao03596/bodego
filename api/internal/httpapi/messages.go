package httpapi

import "github.com/danielgtaylor/huma/v2/validation"

// checks are the messages of what Huma checks, by their names in internal/text/messages: Huma only takes strings,
// and fills in the value. The panel shows them when a value gets past its own checks. Those left out (URIs, UUIDs,
// JSON pointers and so on) are for checks this API doesn't use.
var checks = map[*string]string{
	&validation.MsgUnexpectedProperty:       "invalid_property",
	&validation.MsgExpectedRFC3339DateTime:  "invalid_date_time",
	&validation.MsgExpectedRFC3339Date:      "invalid_date",
	&validation.MsgExpectedRFC5322Email:     "invalid_email_because reason=%v",
	&validation.MsgExpectedRFC5322EmailBare: "invalid_email",
	&validation.MsgExpectedBoolean:          "must_be_true_or_false",
	&validation.MsgExpectedNumber:           "must_be_number",
	&validation.MsgExpectedInteger:          "must_be_whole_number",
	&validation.MsgExpectedString:           "must_be_text",
	&validation.MsgExpectedArray:            "must_be_list",
	&validation.MsgExpectedObject:           "invalid_structure",
	&validation.MsgExpectedArrayItemsUnique: "values_must_differ",
	&validation.MsgExpectedOneOf:            "must_be_one_of values=%s",
	&validation.MsgExpectedMinimumNumber:    "must_be_at_least min=%v",
	&validation.MsgExpectedMaximumNumber:    "must_be_at_most max=%v",
	&validation.MsgExpectedMinLength:        "enter_at_least_characters min=%d",
	&validation.MsgExpectedMaxLength:        "enter_up_to_characters max=%d",
	&validation.MsgExpectedMatchPattern:     "must_match_pattern pattern=%s",
	&validation.MsgExpectedMinItems:         "add_at_least min=%d",
	&validation.MsgExpectedMaxItems:         "add_up_to max=%d",
	&validation.MsgExpectedRequiredProperty: "is_missing field=%s",
}

func init() {
	for theirs, ours := range checks {
		*theirs = ours
	}
}
