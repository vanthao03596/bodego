package main

import (
	"fmt"
	"net/url"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/design"
)

type websiteSchedule struct {
	StartsAt         time.Time
	EndsAt           *time.Time
	Running, Hides   bool
	SavedAt, SavedBy string
}

type scheduledPage struct {
	ownPage
	BrandColor string
	Schedule   *websiteSchedule
}

// turn runs the job once the times of everything that is scheduled have come closer by so much.
func (a *testApp) turn(t *testing.T, later time.Duration) {
	t.Helper()
	if _, err := a.pool.Exec(t.Context(), `UPDATE website_schedule SET starts_at = starts_at - $1::interval, ends_at = ends_at - $1::interval`, later); err != nil {
		t.Fatal(err)
	}
	if err := design.NewTurnWorker(a.pool).Work(t.Context(), &river.Job[design.TurnArgs]{}); err != nil {
		t.Fatal(err)
	}
}

func in(d time.Duration) string { return time.Now().Add(d).UTC().Format(time.RFC3339) }

func words(id int64, title string) string { return block(id, "text", fmt.Sprintf(`"title":%q`, title)) }

const (
	homeNow  = "/v1/website-settings"
	homeNext = "/v1/website-schedule"
)

func (b *browser) saveSchedule(method, path, body string) (saved scheduledPage) {
	b.t.Helper()
	b.want(200, method, path, body).decode(b.t, &saved)
	return saved
}

func (b *browser) opened(path string) (page scheduledPage) {
	b.t.Helper()
	b.want(200, "GET", path, "").decode(b.t, &page)
	return page
}

func (b *browser) callOff(path string, s *websiteSchedule) {
	b.t.Helper()
	b.want(204, "DELETE", path+"?savedAt="+url.QueryEscape(s.SavedAt), "")
}

func TestWebsiteSchedule(t *testing.T) {
	staff, visitor, _ := openWebsite(t)
	staff.saveLook(`{"blocks":[` + words(0, "Ngày thường") + `]}`)
	usual := visitor.home()
	designer := staff.app.staff(t, "designer", "settings.edit")

	// The draft moves to the schedule, together with what wasn't saved yet.
	designer.want(200, "PATCH", "/v1/website-draft", `{"blocks":[`+words(0, "Sale 9/9")+`]}`)
	planned := designer.saveSchedule("PUT", homeNext, fmt.Sprintf(`{"brandColor":"#7a3b2e","startsAt":%q,"endsAt":%q}`, in(time.Hour), in(3*time.Hour)))
	if s := planned.Schedule; planned.Draft != nil || planned.Blocks[0].Title != "Ngày thường" || s == nil || s.Running || s.Hides || s.EndsAt == nil || s.SavedBy == "" {
		t.Fatalf("scheduled: %+v", planned)
	}
	next := staff.opened(homeNext)
	if next.Blocks[0].Title != "Sale 9/9" || next.BrandColor != "#7a3b2e" || next.Draft != nil || !reflect.DeepEqual(next.Schedule, planned.Schedule) {
		t.Errorf("what customers see next: %+v", next)
	}
	staff.app.turn(t, 0)
	if got := visitor.home(); !reflect.DeepEqual(got, usual) {
		t.Errorf("customers see it too early: %+v", got)
	}

	// Meanwhile people work on both. The draft stays a draft when the time comes.
	staff.saveSchedule("PATCH", homeNext, `{"blocks":[`+words(0, "Sale 9/9")+","+words(0, "Freeship")+`],"seen":{"brandColor":"#7a3b2e"}}`)
	staff.want(200, "PATCH", homeNow, `{"blocks":[`+words(usual[0].ID, "Ngày rất thường")+`]}`)
	staff.want(200, "PATCH", "/v1/website-draft", `{"fonts":"soft"}`)
	staff.app.turn(t, 90*time.Minute)
	home, now := visitor.home(), staff.opened(homeNow)
	if len(home) != 2 || home[0].Title != "Sale 9/9" || home[1].Title != "Freeship" || visitor.look().BrandColor != "#7a3b2e" || visitor.look().Fonts != "modern" {
		t.Errorf("customers during the sale: %+v", home)
	}
	if s := now.Schedule; now.Draft == nil || s == nil || !s.Running || s.SavedAt == planned.Schedule.SavedAt || staff.opened(homeNext).Blocks[0].Title != "Ngày rất thường" {
		t.Errorf("staff during the sale: %+v", now)
	}

	// Afterwards the page is as it was right before, whatever was published in between.
	staff.want(200, "PATCH", homeNow, `{"blocks":[`+words(home[0].ID, "Còn 1 giờ")+`]}`)
	staff.app.turn(t, 90*time.Minute)
	if home := visitor.home(); len(home) != 1 || home[0].Title != "Ngày rất thường" || visitor.look().BrandColor != "#2b3a63" || staff.opened(homeNow).Schedule != nil {
		t.Errorf("after the sale: %+v", home)
	}
	staff.app.turn(t, 0)
	staff.want(404, "GET", homeNext, "")
	var versions []struct{ PublishedBy string }
	staff.want(200, "GET", "/v1/website-versions", "").decode(t, &versions)
	if len(versions) != 6 || versions[0].PublishedBy != now.Draft.SavedBy || versions[2].PublishedBy != now.Draft.SavedBy {
		t.Errorf("versions: %+v", versions)
	}
	log := staff.want(200, "GET", "/v1/activity?subject=website-settings", "").body
	for _, want := range []string{`"field":"publishAt"`, `"field":"returnAt"`} {
		if strings.Count(log, want) != 1 {
			t.Errorf("the log has no %s: %s", want, log)
		}
	}
}

func TestWebsiteScheduleOfPage(t *testing.T) {
	staff, visitor, _ := openWebsite(t)
	sale := staff.savePage("POST", pages, `{"title":"Trang mới"}`)
	path := fmt.Sprintf("%s/%d", pages, sale.ID)
	next := path + "/schedule"
	staff.want(200, "PATCH", path+"/draft", `{"title":"Sale 9/9","blocks":[`+words(0, "Giảm 30%")+`]}`)

	// Nobody has ever seen this page. It opens and closes with the sale.
	planned := staff.saveSchedule("PUT", next, fmt.Sprintf(`{"startsAt":%q,"endsAt":%q}`, in(time.Hour), in(2*time.Hour)))
	if planned.Visible || planned.Draft != nil || planned.Schedule == nil {
		t.Errorf("scheduled: %+v", planned)
	}
	var list struct {
		Items []struct {
			Title    string
			Schedule *websiteSchedule
		}
	}
	staff.want(200, "GET", pages, "").decode(t, &list)
	if row := list.Items[0]; row.Title != "Sale 9/9" || row.Schedule == nil || !row.Schedule.StartsAt.Equal(planned.Schedule.StartsAt) {
		t.Errorf("in the list: %+v", row)
	}
	visitor.want(404, "GET", "/v1/store/pages/trang-moi", "")
	staff.app.turn(t, time.Hour)
	if got := visitor.opens("trang-moi"); got.Title != "Sale 9/9" || got.Blocks[0].Title != "Giảm 30%" {
		t.Errorf("customers during the sale: %+v", got)
	}
	if s := staff.opened(path).Schedule; s == nil || !s.Running || !s.Hides {
		t.Errorf("during the sale: %+v", s)
	}
	staff.want(404, "GET", next, "")
	staff.app.turn(t, time.Hour)
	visitor.want(404, "GET", "/v1/store/pages/trang-moi", "")
	if got := staff.opened(path); got.Visible || got.Schedule != nil || got.PublishedAt == nil || len(got.Blocks) != 1 {
		t.Errorf("after the sale: %+v", got)
	}

	// The address and the policy can be another page's by the time it starts.
	staff.want(200, "PUT", next, fmt.Sprintf(`{"handle":"doi-tra","policy":"returns","startsAt":%q}`, in(time.Hour)))
	other := staff.savePage("POST", pages, `{"title":"Đổi trả"}`)
	staff.savePage("PATCH", fmt.Sprintf("%s/%d", pages, other.ID), `{"policy":"returns"}`)
	staff.says(409, "PATCH", next, `{"title":"Sale to"}`, `"location":"body.handle"`)
	staff.says(409, "PATCH", next, `{"handle":"sale"}`, `"location":"body.policy"`)
	staff.app.turn(t, time.Hour)
	if got := visitor.opens("trang-moi"); got.Title != "Sale 9/9" || staff.opened(path).Policy != "" || visitor.opens("doi-tra").Title != "Đổi trả" {
		t.Errorf("without its address: %+v", got)
	}

	// Someone hides it during a sale: it stays hidden.
	staff.want(200, "PUT", next, fmt.Sprintf(`{"title":"Sale 10/10","startsAt":null,"endsAt":%q}`, in(time.Hour)))
	if got := visitor.opens("trang-moi"); got.Title != "Sale 10/10" {
		t.Errorf("at once: %+v", got)
	}
	staff.want(200, "POST", path+"/hide", "")
	staff.app.turn(t, time.Hour)
	if got := staff.opened(path); got.Visible || got.Title != "Sale 9/9" || got.Schedule != nil {
		t.Errorf("hidden meanwhile: %+v", got)
	}

	staff.want(200, "PUT", next, fmt.Sprintf(`{"startsAt":%q}`, in(time.Hour)))
	staff.want(204, "DELETE", path, "")
	staff.app.turn(t, time.Hour)
	staff.want(404, "GET", next, "")
}

func TestWebsiteScheduleChanges(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	image := staff.upload(pictureOf(t, 12, 9))
	picture := block(0, "picture", fmt.Sprintf(`"title":"Hè","imageId":%q,"link":"product","linkId":%d`, image, p.ID))
	staff.app.staff(t, "writer", "products.edit").want(403, "PUT", homeNext, fmt.Sprintf(`{"startsAt":%q}`, in(time.Hour)))
	staff.want(404, "GET", homeNext, "")
	staff.want(409, "PATCH", homeNext, `{"fonts":"soft"}`)

	// As when it's published, everything has to be finished.
	for body, want := range map[string]string{
		fmt.Sprintf(`{"blocks":[%s],"startsAt":%q}`, block(0, "text", ""), in(time.Hour)): "body.blocks",
		fmt.Sprintf(`{"groundColor":"#101010","startsAt":%q}`, in(time.Hour)):             "body.groundColor",
		fmt.Sprintf(`{"startsAt":%q}`, in(-time.Minute)):                                  "body.startsAt",
		fmt.Sprintf(`{"endsAt":%q}`, in(time.Hour)):                                       "body.startsAt",
		fmt.Sprintf(`{"startsAt":null,"endsAt":%q}`, in(-time.Minute)):                    "body.endsAt",
		fmt.Sprintf(`{"startsAt":%q,"endsAt":%q}`, in(2*time.Hour), in(time.Hour)):        "body.endsAt",
		`{"startsAt":"2126-01-01T00:00:00Z"}`:                                             "body.startsAt",
	} {
		staff.says(422, "PUT", homeNext, body, want)
	}
	if staff.opened(homeNow).Schedule != nil {
		t.Fatal("something is scheduled")
	}

	// Its images stay in the library, and what was deleted doesn't get in the way.
	staff.want(200, "PUT", homeNext, fmt.Sprintf(`{"blocks":[%s],"startsAt":%q}`, picture, in(time.Hour)))
	staff.says(200, "GET", "/v1/images/"+image, "", `"usedBy":[{"kind":"schedule"`)
	staff.says(200, "POST", "/v1/images/delete", fmt.Sprintf(`{"ids":[%q]}`, image), `"count":0`)
	var replaced struct{ ID string }
	staff.want(200, "POST", "/v1/images/"+image+"/replace", pictureOf(t, 30, 30), "Content-Type", "application/octet-stream").decode(t, &replaced)
	staff.want(204, "DELETE", fmt.Sprintf("/v1/products/%d", p.ID), "")
	staff.want(200, "PATCH", homeNext, fmt.Sprintf(`{"startsAt":%q}`, in(2*time.Hour)))
	staff.says(422, "PATCH", homeNext, `{"fonts":"soft"}`, "body.blocks")
	staff.app.turn(t, 2*time.Hour)
	if home := visitor.home(); home[0].Title != "Hè" || home[0].Image.ID != replaced.ID || home[0].Slug != "" {
		t.Errorf("without the product: %+v", home[0])
	}

	// Called off, it's a draft, unless there is another one.
	schedule := func(title, times string) *websiteSchedule {
		t.Helper()
		return staff.saveSchedule("PUT", homeNext, `{"blocks":[`+words(0, title)+`],`+times+`}`).Schedule
	}
	first := schedule("Một", fmt.Sprintf(`"startsAt":%q`, in(time.Hour)))
	second := schedule("Hai", fmt.Sprintf(`"startsAt":%q`, in(time.Hour)))
	staff.want(409, "DELETE", homeNext+"?savedAt="+url.QueryEscape(first.SavedAt), "")
	staff.callOff(homeNext, second)
	if got := staff.opened(homeNow); got.Draft == nil || got.Blocks[0].Title != "Hai" || got.Schedule != nil {
		t.Errorf("called off: %+v", got)
	}
	third := schedule("Ba", fmt.Sprintf(`"startsAt":%q`, in(time.Hour)))
	staff.want(200, "PATCH", "/v1/website-draft", `{"fonts":"soft"}`)
	staff.callOff(homeNext, third)
	if got := staff.opened(homeNow); got.Blocks[0].Title != "Hè" {
		t.Errorf("the other draft: %+v", got)
	}

	// Ended early, or kept for good. Whoever still has the version from before open can't save it.
	schedule("Bốn", fmt.Sprintf(`"startsAt":null,"endsAt":%q`, in(time.Hour)))
	staff.want(409, "PUT", homeNext, fmt.Sprintf(`{"startsAt":%q}`, in(time.Hour)))
	staff.want(409, "PATCH", homeNext, `{"fonts":"soft"}`)
	staff.want(200, "PATCH", homeNext, `{"running":true,"blocks":[`+words(0, "Trở lại")+`]}`)
	if visitor.home()[0].Title != "Bốn" {
		t.Error("it should have started at once")
	}
	staff.callOff(homeNext, staff.opened(homeNow).Schedule)
	if visitor.home()[0].Title != "Trở lại" || staff.opened(homeNow).Schedule != nil {
		t.Error("it should have ended at once")
	}
	schedule("Năm", fmt.Sprintf(`"startsAt":%q,"endsAt":%q`, in(time.Hour), in(2*time.Hour)))
	staff.want(200, "PATCH", homeNext, `{"startsAt":null}`)
	staff.want(200, "PATCH", homeNext, `{"running":true,"endsAt":null}`)
	staff.app.turn(t, 3*time.Hour)
	if visitor.home()[0].Title != "Năm" || staff.opened(homeNow).Schedule != nil {
		t.Error("it should have stayed")
	}

	// The API was down for all of it, and whoever scheduled the next one has left.
	schedule("Sáu", fmt.Sprintf(`"startsAt":%q,"endsAt":%q`, in(time.Hour), in(2*time.Hour)))
	staff.app.turn(t, 3*time.Hour)
	if visitor.home()[0].Title != "Năm" || staff.opened(homeNow).Blocks[0].Title != "Sáu" {
		t.Error("it should be a draft")
	}
	leaving := staff.app.staff(t, "leaving", "settings.edit")
	leaving.want(200, "PUT", homeNext, fmt.Sprintf(`{"startsAt":%q}`, in(time.Hour)))
	staff.app.exec(t, `DELETE FROM users WHERE name = 'leaving'`)
	staff.app.turn(t, time.Hour)
	if visitor.home()[0].Title != "Sáu" || !strings.Contains(staff.want(200, "GET", "/v1/activity?subject=website-settings", "").body, `"actor":"leaving"`) {
		t.Error("it should have started without them")
	}
}

func TestWebsiteScheduleWords(t *testing.T) {
	staff, visitor, _ := openWebsite(t)
	staff.want(200, "PUT", homeNext, fmt.Sprintf(`{"blocks":[%s,%s],"startsAt":%q}`, words(0, "Giảm 30%"),
		block(0, "questions", `"title":"Hỏi đáp","items":[{"id":0,"title":"Tới khi nào?","body":"Hết ngày 9/9","detail":"","rating":0,"imageId":null}]`), in(time.Hour)))
	list := staff.want(200, "GET", "/v1/translations/words?language=en&kind=banner&todo=true", "").body
	for _, want := range []string{"Giảm 30%", "Hỏi đáp", "Tới khi nào?", "Hết ngày 9/9"} {
		if strings.Count(list, fmt.Sprintf(`"name":%q`, want)) != 1 {
			t.Errorf("%s can't be translated: %s", want, list)
		}
	}
	staff.want(204, "PUT", "/v1/translations/words", `{"language":"en","words":[{"kind":"banner","name":"Giảm 30%","text":"30% off"}]}`)
	staff.app.turn(t, time.Hour)
	if got := visitor.home("Accept-Language", "en"); got[0].Title != "30% off" {
		t.Errorf("in English: %+v", got)
	}
}
