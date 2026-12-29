package demo

import (
	"context"
	"strings"
)

// titles are what the products are called in English, by their handle.
var titles = map[string]string{
	"ao-thun-cotton-co-tron": "Cotton crew-neck T-shirt",
	"ao-so-mi-linen-tay-dai": "Long-sleeve linen shirt",
	"ao-polo-pique":          "Piqué polo shirt",
	"ao-khoac-denim":         "Denim jacket",
	"quan-jean-ong-dung":     "Straight-leg jeans",
	"quan-chinos-slim":       "Slim chinos",
	"quan-short-kaki":        "Khaki shorts",
	"vay-midi-xep-ly":        "Pleated midi skirt",
	"dam-linen-dang-suong":   "Relaxed linen dress",
	"mu-luoi-trai":           "Baseball cap",
	"tui-tote-canvas":        "Canvas tote bag",
	"tat-co-cao-3-doi":       "Crew socks (3 pairs)",
	"that-lung-da-bo":        "Leather belt",
	"ao-len-co-lo":           "Turtleneck sweater",
	"ao-thun-tet-2026":       "Lunar New Year 2026 T-shirt",
}

// english has the other names on the website, by what they name.
var english = map[string]map[string]string{
	"category":   {"Áo": "Tops", "Quần": "Pants", "Váy đầm": "Skirts & dresses", "Phụ kiện": "Accessories"},
	"collection": {"Đồ linen": "Linen", "Dưới 200k": "Under 200k", "Hàng mới về": "New arrivals"},
	"delivery":   {"Giao tiêu chuẩn": "Standard delivery", "Giao nhanh": "Express delivery", "Giao quốc tế": "International delivery"},
	"option": {
		"Màu": "Color", "Size": "Size",
		"Trắng": "White", "Đen": "Black", "Xám": "Gray", "Be": "Beige", "Navy": "Navy", "Xanh đậm": "Dark blue", "Rêu": "Moss", "Kem": "Cream", "Nâu": "Brown",
	},
	"spec": {
		"Chất liệu & Kiểu dáng": "Material & fit", "Bảo quản & Nhãn hàng": "Care & label",
		"Chất liệu": "Material", "Kiểu dáng": "Fit", "Kiểu cổ": "Neckline", "Kiểu tay": "Sleeves", "Kiểu cạp": "Waistband", "Độ dài": "Length", "Thành phần": "Composition",
		"Hướng dẫn sử dụng và bảo quản": "Care instructions", "Xuất xứ": "Country of origin", "Đơn vị chịu trách nhiệm": "Responsible company",
		"Cotton": "Cotton", "Linen": "Linen", "Denim": "Denim", "Polyester": "Polyester", "Canvas": "Canvas", "Da": "Leather", "Len": "Wool",
		"Ôm": "Slim", "Vừa": "Regular", "Suông": "Straight", "Rộng": "Loose",
		"Cổ tròn": "Crew neck", "Cổ sơ mi": "Shirt collar", "Cổ bẻ": "Polo collar", "Cổ lọ": "Turtleneck",
		"Ngắn tay": "Short sleeves", "Dài tay": "Long sleeves", "Sát nách": "Sleeveless",
		"Cạp vừa": "Mid rise", "Cạp chun": "Elastic waist",
		"Trên gối": "Above the knee", "Ngang gối": "Knee length", "Qua gối": "Below the knee", "Dài tới mắt cá": "Ankle length",
		"Việt Nam":    "Vietnam",
		"100% cotton": "100% cotton", "100% linen": "100% linen", "100% denim": "100% denim", "100% polyester": "100% polyester", "100% canvas": "100% canvas",
		"100% da": "100% leather", "100% len": "100% wool",
		"Giặt máy ở nhiệt độ thường, không dùng thuốc tẩy":             "Machine wash at normal temperature, do not bleach",
		"Công ty TNHH Áo Quần Mẫu, 12 Lê Lợi, Quận 1, TP. Hồ Chí Minh": "Sample Clothing Co., Ltd., 12 Le Loi, District 1, Ho Chi Minh City",
	},
}

// translate puts the shop into English too, the other language of the website.
func (d *shop) translate(ctx context.Context) error {
	for _, p := range products {
		title := titles[p.handle]
		if err := d.exec(ctx, `INSERT INTO product_translation (product_id, language, title, description, title_from, description_from)
			SELECT id, 'en', $2, $3, md5(title), md5(description) FROM product WHERE handle = $1`, p.handle, title,
			"<p><strong>"+title+"</strong> in "+strings.ToLower(english["spec"][p.material])+", easy to match and right for every season.</p>"+
				"<ul><li>7-day returns</li><li>Machine wash at normal temperature</li></ul>"); err != nil {
			return err
		}
	}
	for kind, words := range english {
		for name, text := range words {
			if err := d.exec(ctx, `INSERT INTO word_translation (language, kind, name, text) VALUES ('en', $1, $2, $3)`, kind, name, text); err != nil {
				return err
			}
		}
	}
	return nil
}
