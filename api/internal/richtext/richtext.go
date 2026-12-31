// Package richtext has the rules for texts that staff format: descriptions of products, and articles on the website.
package richtext

import (
	"html"
	"regexp"
	"strings"
	"uuid"

	"github.com/microcosm-cc/bluemonday"
)

var policy = func() *bluemonday.Policy {
	p := bluemonday.NewPolicy()
	p.AllowElements("p", "br", "strong", "em", "u", "s", "h2", "h3", "h4", "ul", "ol", "li", "blockquote", "hr")
	// "/san-pham" is a page of the shop, "//a.vn" another website.
	p.AllowAttrs("href").Matching(regexp.MustCompile(`(?i)^((https?|mailto|tel):|/([^/\\]|$))`)).OnElements("a")
	p.AllowURLSchemes("http", "https", "mailto", "tel")
	p.RequireNoFollowOnLinks(true)
	// Only images of the library. Others would be gone one day, or tell another website who reads this one.
	p.AllowRelativeURLs(true)
	p.AllowAttrs("src").Matching(regexp.MustCompile(`^/images/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)).OnElements("img")
	p.AllowAttrs("alt").OnElements("img")
	// Its caption, and how it stands in the text. The stylesheets of the panel and the website know these values.
	p.AllowElements("figure", "figcaption")
	p.AllowAttrs("data-align").Matching(regexp.MustCompile(`^(left|right)$`)).OnElements("figure")
	p.AllowAttrs("data-width").Matching(regexp.MustCompile(`^(25|50|75)$`)).OnElements("figure")
	return p
}()

var (
	tag       = regexp.MustCompile(`<[^>]*(>|$)`) // Also one that was cut off.
	imageTag  = regexp.MustCompile(`<img\b[^>]*>`)
	imageLink = regexp.MustCompile(` src="/images/([0-9a-f-]{36})"`)
	// With its caption, or alone.
	picture = regexp.MustCompile(`(?s)<figure\b[^>]*>.*?</figure>|<img\b[^>]*>`)
)

// Clean takes out everything but simple formatting and images of the library: this text ends up on the shop's website.
func Clean(text string) string {
	return imageTag.ReplaceAllStringFunc(policy.Sanitize(text), func(tag string) string {
		if !imageLink.MatchString(tag) {
			return ""
		}
		return tag
	})
}

// Plain are its words on one line, without what is formatting.
func Plain(text string) string {
	return strings.Join(strings.Fields(html.UnescapeString(tag.ReplaceAllString(text, " "))), " ")
}

// IsEmpty is whether there's nothing to read or to see.
func IsEmpty(text string) bool { return Plain(text) == "" && !imageTag.MatchString(text) }

// Images are the ones that it shows.
func Images(text string) (ids []uuid.UUID) {
	for _, found := range imageLink.FindAllStringSubmatch(text, -1) {
		if id, err := uuid.Parse(found[1]); err == nil {
			ids = append(ids, id)
		}
	}
	return ids
}

// WithImages shows what each image is now. The ones that are gone are left out, with their captions.
func WithImages(text string, now map[uuid.UUID]uuid.UUID) string {
	return picture.ReplaceAllStringFunc(text, func(part string) string {
		for _, id := range Images(part) {
			other, there := now[id]
			if !there {
				return ""
			}
			part = strings.ReplaceAll(part, "/images/"+id.String(), "/images/"+other.String())
		}
		return part
	})
}
