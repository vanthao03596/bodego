// Package pricing tính giá một giỏ hàng: giảm giá, phí ship, thuế, tổng tiền.
//
// Gói này không đọc database và không có trạng thái: cùng đầu vào thì luôn ra cùng kết quả.
// Mọi số tiền là int64 theo đơn vị nhỏ nhất (VND: 1 = 1đ). Tỷ lệ tính theo bps: 1000 = 10%.
package pricing

type Class string

const (
	ClassProduct  Class = "product"
	ClassOrder    Class = "order"
	ClassShipping Class = "shipping"
)

type Kind string

const (
	AmountOffProducts Kind = "amount_off_products"
	AmountOffOrder    Kind = "amount_off_order"
	BuyXGetY          Kind = "buy_x_get_y"
	FreeShipping      Kind = "free_shipping"
)

type ValueType string

const (
	Percentage ValueType = "percentage" // Value theo bps
	Fixed      ValueType = "fixed"      // Value là số tiền
)

// Line là một dòng trong giỏ. UnitPrice đã qua bảng giá (variant_price trong SQL).
type Line struct {
	ID               int64
	VariantID        int64
	ProductID        int64
	CollectionIDs    []int64
	Quantity         int64
	UnitPrice        int64
	Taxable          bool
	TaxRateBps       float64 // của danh mục, hoặc của cả shop; chỉ dùng khi Taxable. 887.5 là 8,875%
	RequiresShipping bool
	Manual           ManualDiscount // bớt cho riêng dòng này; số tiền là của từng món
}

// ManualDiscount là khoản nhân viên tự bớt cho một đơn nháp, không cần mã. Value = 0 là không bớt.
// Nó dùng được cùng mọi mã và chương trình, và tính trên số tiền còn lại sau chúng.
type ManualDiscount struct {
	ValueType ValueType
	Value     int64
}

// Targets nói một chương trình áp cho hàng nào. All thắng mọi danh sách;
// tất cả đều rỗng nghĩa là KHÔNG áp cho món nào.
type Targets struct {
	All           bool
	ProductIDs    []int64
	VariantIDs    []int64
	CollectionIDs []int64
}

type Discount struct {
	ID   int64
	Code string // rỗng = chương trình tự động
	Kind Kind

	ValueType ValueType
	Value     int64
	PerItem   bool // chỉ cho amount_off_products + fixed: trừ từng món thay vì một lần cho cả đơn
	// MaxDiscount là số tiền tối đa mà mức phần trăm được giảm trong cả đơn, 0 = không giới hạn. Không dùng cho free_shipping.
	MaxDiscount int64

	MinSubtotal      int64 // 0 = không yêu cầu
	MinQuantity      int64
	MaxShippingPrice *int64 // chỉ cho free_shipping

	Buys, Gets   Targets
	BuysQuantity int64
	GetsQuantity int64
	UsesPerOrder int64 // số lần mua X tặng Y được lặp trong một đơn, 0 = không giới hạn

	CombinesProduct, CombinesOrder, CombinesShipping bool

	// Blocked khác rỗng thì mã không được xét, và chính là lý do báo cho khách (hết hạn, hết lượt...).
	Blocked Reason
}

func (d *Discount) Class() Class {
	switch d.Kind {
	case AmountOffOrder:
		return ClassOrder
	case FreeShipping:
		return ClassShipping
	}
	return ClassProduct
}

type ShippingOption struct {
	MethodID int64  `json:"method_id"`
	Name     string `json:"name"`
	Price    int64  `json:"price"`
	MinDays  *int16 `json:"min_days,omitempty"`
	MaxDays  *int16 `json:"max_days,omitempty"`
}

// ShippingFunc trả về các cách giao khi tiền hàng sau giảm giá (chưa thuế) bằng merchandise.
type ShippingFunc func(merchandise int64) []ShippingOption

type Input struct {
	Lines            []Line
	Discounts        []Discount // mã khách nhập đứng trước, rồi tới chương trình tự động
	ShippingMethodID int64      // 0 = khách chưa chọn
	// TaxIncluded = true: giá và phí ship đã gồm thuế, thuế chỉ được tách ra chứ không cộng thêm.
	// Phí ship chịu thuế như hàng đi cùng: hàng có nhiều thuế suất thì chia theo giá trị.
	// false: thuế cộng thêm vào tiền hàng; phí ship không tính thuế.
	TaxIncluded bool
	// Manual là khoản bớt cho tiền hàng của cả đơn, sau mọi khoản giảm khác. Không bớt phí ship.
	Manual ManualDiscount
}

// Reason là lý do một mã chưa có tác dụng.
type Reason string

const (
	ReasonNotStarted     Reason = "NOT_STARTED"
	ReasonExpired        Reason = "EXPIRED"
	ReasonUsageLimit     Reason = "USAGE_LIMIT"
	ReasonAlreadyUsed    Reason = "ALREADY_USED"
	ReasonNotForCustomer Reason = "NOT_FOR_CUSTOMER"
	ReasonNoMatchingItem Reason = "NO_MATCHING_ITEM" // giỏ không có (hoặc chưa đủ) món được giảm
	ReasonMinimumNotMet  Reason = "MINIMUM_NOT_MET"
	ReasonChooseShipping Reason = "CHOOSE_SHIPPING"  // mã phí ship nhưng chưa có cách giao
	ReasonShippingTooBig Reason = "SHIPPING_TOO_BIG" // phí ship vượt mức mã cho phép
	ReasonNoEffect       Reason = "NO_EFFECT"        // không còn gì để giảm, ví dụ ship đã miễn phí
	ReasonBetterChosen   Reason = "BETTER_CHOSEN"    // dùng được, nhưng cách khác lợi hơn và không cộng dồn được
)

type CodeStatus struct {
	Code    string `json:"code"`
	Applied bool   `json:"applied"`
	Reason  Reason `json:"reason,omitempty"`
}

// Quote đúng khuôn tham số p_quote của hàm place_order trong SQL.
type Quote struct {
	Subtotal      int64           `json:"subtotal"`
	DiscountTotal int64           `json:"discount_total"`
	ManualTotal   int64           `json:"manual_total"` // phần của DiscountTotal do nhân viên bớt
	ShippingTotal int64           `json:"shipping_total"`
	TaxTotal      int64           `json:"tax_total"`
	TaxIncluded   bool            `json:"tax_included"` // thuế đã nằm trong Total
	Total         int64           `json:"total"`
	Discounts     []QuoteDiscount `json:"discounts"`
	Shipping      *QuoteShipping  `json:"shipping"`
	Lines         []QuoteLine     `json:"lines"`
}

// QuoteDiscount là một chương trình, hoặc một khoản nhân viên bớt: khi đó DiscountID = 0.
type QuoteDiscount struct {
	DiscountID int64   `json:"discount_id,omitempty"`
	Code       *string `json:"code"`
	Allocation string  `json:"allocation"` // across: chia một khoản; each: tính riêng từng món

	// Chỉ cho khoản nhân viên bớt. CartLineID = 0 là bớt cho cả đơn.
	CartLineID int64     `json:"cart_line_id,omitempty"`
	ValueType  ValueType `json:"value_type,omitempty"`
	Value      int64     `json:"value,omitempty"`
}

type QuoteShipping struct {
	Price       int64   `json:"price"`
	Allocations []int64 `json:"allocations"`
	Tax         int64   `json:"tax"`
}

type QuoteLine struct {
	CartLineID  int64   `json:"cart_line_id"`
	Quantity    int64   `json:"quantity"`
	UnitPrice   int64   `json:"unit_price"`
	Allocations []int64 `json:"allocations"` // theo thứ tự của Quote.Discounts
	TaxRateBps  float64 `json:"tax_rate_bps"`
	Tax         int64   `json:"tax"`
}

type Result struct {
	Quote           Quote            `json:"quote"`
	Codes           []CodeStatus     `json:"codes"`
	ShippingOptions []ShippingOption `json:"shipping_options"`
	// NeedsShipping: có món cần giao nhưng khách chưa chọn cách giao, hoặc cách đã chọn không còn.
	// Khi đó Quote chỉ để hiển thị tạm, chưa đặt hàng được.
	NeedsShipping bool `json:"needs_shipping"`
}
