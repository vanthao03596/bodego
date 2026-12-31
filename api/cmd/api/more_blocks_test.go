package main

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

func item(id int64, title, body, more string) string {
	return strings.TrimSuffix(fmt.Sprintf(`{"id":%d,"title":%q,"body":%q,"detail":"","rating":0,"imageId":null,%s`, id, title, body, more), ",") + "}"
}

func items(id int64, kind string, all ...string) string {
	return block(id, kind, `"title":"Hỏi đáp","items":[`+strings.Join(all, ",")+`]`)
}

func TestQuestionsAndReviews(t *testing.T) {
	staff, visitor, _ := openWebsite(t)
	picture := staff.addImage("Lan", 0, pictureOf(t, 9, 9)).ID
	review := item(0, "Lan", "Vải mát.", fmt.Sprintf(`"detail":" Mua áo thun ","rating":5,"imageId":%q`, picture))
	// Only what fits the type is kept.
	saved := staff.saveLook(`{"blocks":[` + items(0, "questions", item(0, " Đổi hàng thế nào? ", "Trong 7 ngày.\nGiữ nguyên tem.", ""), item(0, "Phí ship?", "30.000đ.", "")) + "," +
		items(0, "reviews", review) + "," + block(0, "text", `"title":"a","items":[`+review+`],"video":"https://youtu.be/x","endsAt":"2030-01-01T00:00:00Z"`) + `]}`).Blocks
	if x := saved[2]; len(x.Items) != 0 || x.Video != "" || x.EndsAt != nil {
		t.Errorf("a text kept %+v", x)
	}
	got := visitor.home()
	if x := got[0].Items; len(x) != 2 || x[0].Title != "Đổi hàng thế nào?" || x[0].Body != "Trong 7 ngày.\nGiữ nguyên tem." || x[1].Title != "Phí ship?" {
		t.Errorf("questions: %+v", got[0])
	}
	if x := got[1].Items; len(x) != 1 || x[0].Detail != "Mua áo thun" || x[0].Rating != 5 || x[0].ImageID == nil || *x[0].ImageID != picture {
		t.Errorf("reviews: %+v", got[1])
	}

	// In another order they are still the same ones, for the log.
	first, second := saved[0].Items[0].ID, saved[0].Items[1].ID
	again := staff.saveLook(`{"blocks":[` + items(saved[0].ID, "questions", item(second, "Phí ship?", "Miễn phí.", ""), item(first, "Đổi hàng thế nào?", "Trong 7 ngày.\nGiữ nguyên tem.", ""), item(0, "Có COD không?", "Có.", "")) + "," +
		items(saved[1].ID, "reviews", strings.Replace(review, `"id":0`, fmt.Sprintf(`"id":%d`, saved[1].Items[0].ID), 1)) + `]}`).Blocks
	if x := again[0].Items; x[0].ID != second || x[1].ID != first || again[1].Items[0].ID != saved[1].Items[0].ID {
		t.Errorf("again: %+v", again)
	}
	log := staff.want(200, "GET", "/v1/activity", "").body
	for _, change := range []string{`{"field":"body","item":"Phí ship?","kind":"changed","from":"30.000đ.","to":"Miễn phí."}`, `{"field":"items","item":"Có COD không?","kind":"added"}`} {
		if !strings.Contains(log, change) {
			t.Errorf("the log lacks %s: %s", change, log)
		}
	}

	for _, wrong := range []string{items(0, "questions", item(0, "Phí ship?", " ", "")), items(0, "questions", item(0, "", "Có.", ""))} {
		staff.says(422, "PATCH", "/v1/website-settings", `{"blocks":[`+wrong+`]}`, "Nhập cả câu hỏi và câu trả lời")
	}
	staff.says(422, "PATCH", "/v1/website-settings", `{"blocks":[`+items(0, "reviews", item(0, "", "Đẹp.", ""))+`]}`, "Nhập cả tên khách và lời khách nói")
	for _, wrong := range []string{item(0, "Lan", "Đẹp", `"rating":6`), item(0, strings.Repeat("a", 201), "a", ""), item(0, "a", strings.Repeat("a", 2001), ""), strings.Repeat(review+",", 30) + review} {
		staff.want(422, "PATCH", "/v1/website-settings", `{"blocks":[`+items(0, "reviews", wrong)+`]}`)
	}
	staff.says(409, "PATCH", "/v1/website-settings", `{"blocks":[`+items(0, "reviews", item(0, "Lan", "Đẹp", `"imageId":"6f1a0f9e-6b3f-4b7e-9d53-0d3b1f0f3c11"`))+`]}`, "không còn")

	// The image is in use, and follows one that replaces it, also in what customers saw before.
	if one := staff.image(picture); one.Uses != 1 || len(one.UsedBy) != 1 {
		t.Errorf("the image of a review: %+v", one)
	}
	staff.saveLook(`{"blocks":[]}`)
	var now mediaImage
	staff.want(200, "POST", "/v1/images/"+picture+"/replace", pictureOf(t, 7, 7), "Content-Type", "image/png").decode(t, &now)
	var versions []struct{ ID int64 }
	staff.want(200, "GET", "/v1/website-versions", "").decode(t, &versions)
	older := func() (page struct{ Blocks []websiteBlock }) {
		staff.want(200, "GET", fmt.Sprintf("/v1/website-versions/%d", versions[1].ID), "").decode(t, &page)
		return page
	}
	if x := older().Blocks[1].Items[0]; x.ImageID == nil || *x.ImageID != now.ID {
		t.Errorf("an older version: %+v", x)
	}
	staff.says(200, "POST", "/v1/images/delete", fmt.Sprintf(`{"ids":%s}`, idList(now.ID)), `"count":1`)
	if x := older().Blocks[1].Items[0]; x.ImageID != nil || x.Title != "Lan" {
		t.Errorf("without its image: %+v", x)
	}

	// A draft may be unfinished.
	staff.says(200, "PATCH", "/v1/website-draft", `{"blocks":[`+items(0, "questions", item(0, "", "", ""))+","+block(0, "video", "")+","+block(0, "countdown", "")+`]}`, `"items":[{"id":0,"title":"","body":""`)
}

func TestItemTranslations(t *testing.T) {
	staff, visitor, _ := openWebsite(t)
	staff.saveLook(`{"blocks":[` + items(0, "questions", item(0, "Phí ship?", "Miễn phí.", "")) + "," + items(0, "reviews", item(0, "Lan", "Vải mát.", `"detail":"Hà Nội"`)) + `]}`)
	words := staff.want(200, "GET", "/v1/translations/words?language=en&kind=banner&pageSize=100", "").body
	for word, there := range map[string]bool{"Phí ship?": true, "Miễn phí.": true, "Vải mát.": true, "Hà Nội": true, "Lan": false} {
		if strings.Contains(words, fmt.Sprintf(`"name":%q`, word)) != there {
			t.Errorf("%s: want %v in %s", word, there, words)
		}
	}
	for from, to := range map[string]string{"Phí ship?": "Shipping?", "Miễn phí.": "Free.", "Vải mát.": "Light."} {
		staff.want(204, "PUT", "/v1/translations/words", fmt.Sprintf(`{"language":"en","words":[{"kind":"banner","name":%q,"text":%q}]}`, from, to))
	}
	got := visitor.home("Accept-Language", "en")
	if q, r := got[0].Items[0], got[1].Items[0]; q.Title != "Shipping?" || q.Body != "Free." || r.Title != "Lan" || r.Body != "Light." {
		t.Errorf("in English: %+v %+v", q, r)
	}
}

func TestVideoAndCountdown(t *testing.T) {
	staff, visitor, _ := openWebsite(t)
	at := func(ends time.Time) string {
		return block(0, "countdown", fmt.Sprintf(`"title":"Sale","link":"all","endsAt":%q`, ends.Format(time.RFC3339)))
	}
	video := func(address string) string { return block(0, "video", fmt.Sprintf(`"video":%q`, address)) }
	for body, says := range map[string]string{
		video(""): "Dán link video", video("javascript:alert(1)"): "Dán link video", block(0, "countdown", `"title":"Sale"`): "Chọn lúc kết thúc",
		block(0, "countdown", `"endsAt":"2030-01-01T00:00:00Z"`):                     "Nhập tiêu đề hoặc nội dung",
		block(0, "countdown", `"title":"Sale","endsAt":"9999-12-31T23:59:59-07:00"`): "Xem lại năm",
	} {
		staff.says(422, "PATCH", "/v1/website-settings", `{"blocks":[`+body+`]}`, says)
	}
	ends := time.Now().Add(90 * time.Minute).Truncate(time.Second).In(time.FixedZone("", 7*3600))
	all := `{"blocks":[` + video(" https://www.youtube.com/watch?v=dQw4w9WgXcQ ") + "," + at(ends) + "," + at(time.Now().Add(-time.Minute)) + `]}`
	saved := staff.saveLook(all).Blocks
	if len(saved) != 3 || saved[1].EndsAt == nil || !saved[1].EndsAt.Equal(ends) {
		t.Errorf("saved: %+v", saved)
	}
	// Customers don't see the one that is over.
	got := visitor.home()
	if len(got) != 2 || got[0].Video != "https://www.youtube.com/watch?v=dQw4w9WgXcQ" || got[1].EndsAt == nil || !got[1].EndsAt.Equal(ends) || got[1].SecondsLeft < 5390 || got[1].SecondsLeft > 5400 {
		t.Errorf("customers get %+v", got)
	}
	staff.saveLook(`{"blocks":[` + at(time.Date(2100, 1, 1, 0, 0, 0, 0, time.UTC)) + `]}`)
	if got := visitor.home(); len(got) != 1 || got[0].SecondsLeft < 1<<31 {
		t.Errorf("far away: %+v", got)
	}
	saved = staff.saveLook(all).Blocks
	// The same once more, written in another time zone, is no draft.
	for _, b := range saved {
		all = strings.Replace(all, `"id":0`, fmt.Sprintf(`"id":%d`, b.ID), 1)
	}
	staff.says(200, "PATCH", "/v1/website-draft", all, `"draft":null`)
}
