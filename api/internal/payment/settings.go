package payment

import (
	"context"
	"net/http"
	"regexp"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
)

// The ways to pay on the website.
const (
	COD          = "cod"
	BankTransfer = "bank_transfer"
	Online       = "online" // Through the gateway. Orders keep its name instead.
)

// Settings say how customers can pay on the website. Orders that staff enter can be paid in any way.
type Settings struct {
	Cod           bool   `json:"cod" doc:"In cash, when it's delivered."`
	BankTransfer  bool   `json:"bankTransfer"`
	Online        bool   `json:"online" doc:"Through the payment gateway."`
	BankBin       string `json:"bankBin" doc:"The bank's six digits in VietQR, such as 970436. Only for a shop that sells in VND."`
	BankName      string `json:"bankName"`
	BankAccount   string `json:"bankAccount"`
	BankHolder    string `json:"bankHolder"`
	TransferGuide string `json:"transferGuide" doc:"What the shop tells customers about where to send a transfer. Required where there is no VietQR."`
}

// Fields are the parts of Settings that can be edited: all of them.
type Fields struct {
	Cod           rest.Field[bool]   `json:"cod,omitzero"`
	BankTransfer  rest.Field[bool]   `json:"bankTransfer,omitzero"`
	Online        rest.Field[bool]   `json:"online,omitzero"`
	BankBin       rest.Field[string] `json:"bankBin,omitzero" pattern:"^([0-9]{6})?$"`
	BankName      rest.Field[string] `json:"bankName,omitzero" maxLength:"100"`
	BankAccount   rest.Field[string] `json:"bankAccount,omitzero" maxLength:"40"`
	BankHolder    rest.Field[string] `json:"bankHolder,omitzero" maxLength:"100"`
	TransferGuide rest.Field[string] `json:"transferGuide,omitzero" maxLength:"1000"`
	Seen          rest.Seen          `json:"seen,omitempty"`
}

// The only row of payment_setting.
const only = 1

func readSettings(ctx context.Context, db rest.DB, id int64) (Settings, error) {
	return rest.Row[Settings](ctx, db, `SELECT cod, bank_transfer, online, bank_bin, bank_name, bank_account, bank_holder, transfer_guide FROM payment_setting WHERE id = $1`, id)
}

// Transfer is where customers send a bank transfer.
type Transfer struct {
	BankBin  string `json:"bankBin" doc:"For the VietQR code. Empty in a shop that has none: then guide says it all."`
	BankName string `json:"bankName"`
	Account  string `json:"account"`
	Holder   string `json:"holder"`
	Guide    string `json:"guide"`
}

// transfer is nil when the shop hasn't said where to send the money. VietQR codes are only for amounts in VND.
func (s Settings) transfer(currency string) *Transfer {
	switch {
	case currency == "VND" && s.BankBin != "" && s.BankAccount != "":
		return &Transfer{s.BankBin, s.BankName, s.BankAccount, s.BankHolder, s.TransferGuide}
	case currency != "VND" && s.TransferGuide != "":
		return &Transfer{Guide: s.TransferGuide}
	}
	return nil
}

func (s *Service) current(ctx context.Context, db rest.DB) (set Settings, currency string, err error) {
	if set, err = readSettings(ctx, db, only); err == nil {
		err = db.QueryRow(ctx, `SELECT currency FROM regional_setting`).Scan(&currency)
	}
	return set, currency, err
}

// Methods lists how customers can pay on the website now.
func (s *Service) Methods(ctx context.Context) ([]string, error) {
	set, currency, err := s.current(ctx, s.pool)
	methods := []string{}
	if set.Cod {
		methods = append(methods, COD)
	}
	if set.BankTransfer && set.transfer(currency) != nil {
		methods = append(methods, BankTransfer)
	}
	if set.Online && s.gateway != nil {
		methods = append(methods, Online)
	}
	return methods, err
}

// Transfer says where to send the money, or nil if the shop doesn't.
func (s *Service) Transfer(ctx context.Context) (*Transfer, error) {
	set, currency, err := s.current(ctx, s.pool)
	return set.transfer(currency), err
}

// usable refuses settings that would leave customers unable to pay.
func (s *Service) usable(ctx context.Context, tx pgx.Tx) error {
	set, currency, err := s.current(ctx, tx)
	switch {
	case err != nil:
		return err
	case !set.Cod && !set.BankTransfer && !set.Online:
		return rest.Conflict("Bật ít nhất một cách thanh toán, nếu không khách không đặt hàng được.")
	case set.Online && s.gateway == nil:
		return rest.Invalid("online", "Chưa nối cổng thanh toán nên chưa bật được.")
	case !set.BankTransfer || set.transfer(currency) != nil:
		return nil
	case currency != "VND":
		return rest.Invalid("transferGuide", "Viết cho khách biết chuyển tiền vào đâu.")
	case set.BankBin == "":
		return rest.Invalid("bankBin", "Chọn ngân hàng nhận tiền.")
	}
	return rest.Invalid("bankAccount", "Nhập số tài khoản nhận tiền.")
}

// account is what VietQR takes: some banks let people choose letters.
var account = regexp.MustCompile(`^[0-9A-Za-z]{0,19}$`)

func (s *Service) registerSettings(api huma.API) {
	rest.Handle(api, http.MethodGet, "/v1/payment-settings", "Get how customers can pay", func(ctx context.Context, _ *struct{}) (*rest.Output[Settings], error) {
		return rest.Reply(readSettings(ctx, s.pool, only))
	}, auth.Everyone)
	rest.Handle(api, http.MethodPatch, "/v1/payment-settings", "Change how customers can pay", func(ctx context.Context, in *rest.Input[Fields]) (*rest.Output[Settings], error) {
		body := &in.Body
		body.BankAccount.Value = strings.NewReplacer(" ", "", ".", "", "-", "").Replace(body.BankAccount.Value)
		if !account.MatchString(body.BankAccount.Value) {
			return nil, rest.Invalid("bankAccount", "Số tài khoản chỉ có chữ số hoặc chữ không dấu, tối đa 19 ký tự.")
		}
		for _, field := range []*rest.Field[string]{&body.BankName, &body.BankHolder, &body.TransferGuide} {
			field.Value = strings.TrimSpace(field.Value)
		}
		return activity.Update(ctx, s.pool, "payment-settings", "payment_setting", only, body.Seen, func(tx pgx.Tx) (int64, error) {
			var c rest.Columns
			c.Add("cod", body.Cod)
			c.Add("bank_transfer", body.BankTransfer)
			c.Add("online", body.Online)
			c.Add("bank_bin", body.BankBin)
			c.Add("bank_name", body.BankName)
			c.Add("bank_account", body.BankAccount)
			c.Add("bank_holder", body.BankHolder)
			c.Add("transfer_guide", body.TransferGuide)
			if err := c.Update(ctx, tx, "payment_setting", only); err != nil {
				return 0, err
			}
			return only, s.usable(ctx, tx)
		}, readSettings)
	}, auth.Needs(auth.PaymentsEdit))
}
