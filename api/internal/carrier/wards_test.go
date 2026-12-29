package carrier

import "testing"

func TestByName(t *testing.T) {
	wards := []Ward{{1, "Phường Ba Đình", ""}, {2, "Xã Tân Thành", ""}, {3, "Xã Tân Thạnh", ""}, {4, "Phường Hòa Bình", ""}, {5, "Xã Hòa Bình", ""}, {6, "Đặc khu Cồn Cỏ", ""}, {7, "Phường 1", ""}, {8, "Xã Ia Đrăng", ""}}
	for name, want := range map[string]int64{
		"Phường Ba Đình":  1,
		"phường ba đình ": 1,
		"P. Ba Đình":      1,
		"Ba Đình":         1,
		"Xã Ba Đình":      1, // It was one until last month.
		"Xã Tân Thành":    2,
		"Tân Thạnh":       3,
		"Xã Tân Thanh":    0, // Either of them.
		"Phường Hoà Bình": 4,
		"Xã Hoà Bình":     5,
		"Hòa Bình":        0, // Either of them.
		"Cồn Cỏ":          6,
		"Đặc Khu Cồn Cỏ":  6,
		"Phường 1":        7,
		"Phường 11":       0,
		"Xã Ia-Đrăng":     8,
		"Phường":          0,
		"":                0,
		"Phu\u031bo\u031b\u0300ng Ba \u0110i\u0300nh": 1, // From a Mac, which writes accents apart.
	} {
		got := int64(0)
		if w := byName(wards, name); w != nil {
			got = w.ID
		}
		if got != want {
			t.Errorf("%q is ward %d, want %d", name, got, want)
		}
	}
}

func TestDelivery(t *testing.T) {
	for status, want := range map[string]string{
		"ready_to_pick": "in_transit", "delivering": "in_transit", "delivery_fail": "in_transit", "waiting_to_return": "in_transit", "something_new": "in_transit",
		"delivered": "delivered", "return": "refused", "returned": "refused", "lost": "", "exception": "",
	} {
		if got := delivery(status); got != want {
			t.Errorf("%s means %q, want %q", status, got, want)
		}
	}
}
