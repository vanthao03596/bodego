// Package customer manages customers and customer groups.
package customer

import (
	"context"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/activity"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// Row is a customer in the list.
type Row struct {
	ID         int64     `json:"id"`
	Name       string    `json:"name"`
	Email      *string   `json:"email"`
	Phone      *string   `json:"phone"`
	State      string    `json:"state" enum:"guest,active,disabled"`
	OrderCount int64     `json:"orderCount"`
	Spent      int64     `json:"spent" doc:"Paid minus refunded."`
	CreatedAt  time.Time `json:"createdAt"`
}

// Address is a postal address. Orders keep their own copy.
type Address struct {
	FirstName string `json:"first_name,omitempty" maxLength:"100"`
	LastName  string `json:"last_name,omitempty" maxLength:"100"`
	Phone     string `json:"phone,omitempty" maxLength:"30"`
	Address1  string `json:"address1,omitempty" maxLength:"300"`
	Ward      string `json:"ward,omitempty" maxLength:"100"`
	City      string `json:"city,omitempty" maxLength:"100"`
	Country   string `json:"country,omitempty" maxLength:"2"`
}

// Group is a set of customers for prices and discounts.
type Group struct {
	ID          int64  `json:"id"`
	Name        string `json:"name"`
	MinOrders   *int64 `json:"minOrders" doc:"Everyone with this many orders is in the group. Null: only the customers added by hand."`
	MemberCount int64  `json:"memberCount" doc:"Customers added by hand."`
}

// Customer has everything the detail page needs.
type Customer struct {
	ID               int64     `json:"id"`
	FirstName        *string   `json:"firstName"`
	LastName         *string   `json:"lastName"`
	Email            *string   `json:"email"`
	Phone            *string   `json:"phone"`
	State            string    `json:"state" enum:"guest,active,disabled"`
	AcceptsMarketing bool      `json:"acceptsMarketing"`
	CreatedAt        time.Time `json:"createdAt"`
	OrderCount       int64     `json:"orderCount"`
	Spent            int64     `json:"spent"`
	GroupIDs         []int64   `json:"groupIds" nullable:"false" doc:"Groups this customer was added to by hand."`
	Address          *Address  `json:"address" doc:"The default address."`
	Addresses        []Address `json:"addresses" nullable:"false" doc:"All of them, the default one first."`
}

// Fields are the parts of a customer that can be edited.
type Fields struct {
	FirstName        rest.Field[string] `json:"firstName,omitzero" maxLength:"100"`
	LastName         rest.Field[string] `json:"lastName,omitzero" maxLength:"100"`
	Email            rest.Field[string] `json:"email,omitzero" maxLength:"200"`
	Phone            rest.Field[string] `json:"phone,omitzero" maxLength:"30"`
	State            rest.Field[string] `json:"state,omitzero" enum:"guest,active,disabled"`
	AcceptsMarketing rest.Field[bool]   `json:"acceptsMarketing,omitzero"`
	GroupIDs         *[]int64           `json:"groupIds,omitempty"`
	Addresses        *[]Address         `json:"addresses,omitempty" maxItems:"50" doc:"Replaces the address book. The first one is the default."`
	Seen             rest.Seen          `json:"seen,omitempty"`
}

// GroupFields are the parts of a group that can be edited.
type GroupFields struct {
	Name      rest.Field[string] `json:"name,omitzero" minLength:"1" maxLength:"80"`
	MinOrders rest.Field[int64]  `json:"minOrders,omitzero" minimum:"1" maximum:"100000"`
}

// totals adds up what a customer c bought.
const totals = `
	(SELECT count(*) FROM orders o WHERE o.customer_id = c.id AND o.cancelled_at IS NULL) AS order_count,
	(SELECT coalesce(sum(CASE t.kind WHEN 'refund' THEN -t.amount ELSE t.amount END), 0)::bigint
	 FROM payment_transaction t JOIN orders o ON o.id = t.order_id
	 WHERE o.customer_id = c.id AND t.status = 'success' AND t.kind IN ('sale', 'capture', 'refund')) AS spent`

// inGroup is the rule of customer_in_group for a list of customers "c": it goes
// through the orders once, where the function looks up those of each customer.
const inGroup = `c.id IN (SELECT customer_id FROM customer_group_member WHERE group_id = @group
	UNION ALL SELECT customer_id FROM orders WHERE customer_id IS NOT NULL AND cancelled_at IS NULL GROUP BY customer_id
	HAVING count(*) >= (SELECT min_orders FROM customer_group WHERE id = @group))`

func read(ctx context.Context, db rest.DB, id int64) (Customer, error) {
	c, err := rest.Row[Customer](ctx, db, `
		SELECT c.id, c.first_name, c.last_name, c.email, c.phone, c.state, c.accepts_marketing, c.created_at, `+totals+`,
		       ARRAY(SELECT group_id FROM customer_group_member WHERE customer_id = c.id ORDER BY 1) AS group_ids,
		       (SELECT address FROM customer_address a WHERE a.customer_id = c.id AND a.is_default) AS address,
		       (SELECT coalesce(json_agg(a.address ORDER BY a.is_default DESC, a.id), '[]') FROM customer_address a WHERE a.customer_id = c.id) AS addresses
		FROM customer c WHERE c.id = $1`, id)
	HideEmail(ctx, c.Email)
	HidePhone(ctx, c.Phone)
	HideAddress(ctx, c.Address)
	for i := range c.Addresses {
		HideAddress(ctx, &c.Addresses[i])
	}
	return c, err
}

// PhoneSearch makes the part of a stored number that a search for 0901 234 567
// has to find: 901234567, without the zero that stands for +84. Compare it only
// when it isn't empty.
func PhoneSearch(q string) string {
	return strings.TrimLeft(strings.NewReplacer(" ", "", ".", "", "-", "").Replace(q), "0")
}

// NormalizePhone turns 0901 234 567 into +84901234567, the form the database
// stores, so that one person doesn't become two customers.
func NormalizePhone(phone string) (string, error) {
	digits := strings.NewReplacer(" ", "", ".", "", "-", "", "(", "", ")", "").Replace(phone)
	if strings.HasPrefix(digits, "00") {
		digits = "+" + digits[2:]
	} else if strings.HasPrefix(digits, "0") {
		digits = "+84" + digits[1:]
	}
	if digits != "" && !phonePattern.MatchString(digits) {
		return "", rest.Invalid("phone", "Nhập số điện thoại, ví dụ 0901 234 567.")
	}
	return digits, nil
}

var (
	phonePattern = regexp.MustCompile(`^\+[1-9][0-9]{7,14}$`)
	emailPattern = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)
)

// ValidEmail says whether text looks like an email address.
func ValidEmail(text string) bool { return emailPattern.MatchString(text) }

func columns(in Fields) (*rest.Columns, error) {
	// Emptying a box means "no value", not an empty text.
	for _, f := range []*rest.Field[string]{&in.FirstName, &in.LastName, &in.Email, &in.Phone} {
		f.Value = strings.TrimSpace(f.Value)
		f.Null = f.Null || f.Value == ""
	}
	in.Email.Value = strings.ToLower(in.Email.Value)
	if !in.Email.Null && !ValidEmail(in.Email.Value) {
		return nil, rest.Invalid("email", "Nhập địa chỉ email hợp lệ.")
	}
	var err error
	if in.Phone.Value, err = NormalizePhone(in.Phone.Value); err != nil {
		return nil, err
	}
	var c rest.Columns
	c.Add("first_name", in.FirstName)
	c.Add("last_name", in.LastName)
	c.Add("email", in.Email)
	c.Add("phone", in.Phone)
	c.Add("state", in.State)
	c.Add("accepts_marketing", in.AcceptsMarketing)
	return &c, nil
}

func saveParts(ctx context.Context, tx pgx.Tx, id int64, in Fields) error {
	if in.GroupIDs != nil {
		if _, err := tx.Exec(ctx, `DELETE FROM customer_group_member WHERE customer_id = $1 AND group_id <> ALL ($2)`, id, *in.GroupIDs); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO customer_group_member (group_id, customer_id) SELECT unnest($2::bigint[]), $1 ON CONFLICT DO NOTHING`, id, *in.GroupIDs); err != nil {
			return err
		}
	}
	if in.Addresses == nil {
		return nil
	}
	// Orders have their own copies, so nothing points at these rows.
	if _, err := tx.Exec(ctx, `DELETE FROM customer_address WHERE customer_id = $1`, id); err != nil {
		return err
	}
	first := true
	for _, address := range *in.Addresses {
		if (address == Address{}) {
			continue
		}
		if err := CheckAddresses(&address); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO customer_address (customer_id, is_default, address) VALUES ($1, $2, $3)`, id, first, address); err != nil {
			return err
		}
		first = false
	}
	return nil
}

// reachable makes sure there's a way to contact the customer, or at least a name.
func reachable(ctx context.Context, tx pgx.Tx, id int64) error {
	var ok bool
	err := tx.QueryRow(ctx, `SELECT num_nonnulls(first_name, last_name, email, phone) > 0 FROM customer WHERE id = $1`, id).Scan(&ok)
	if err == nil && !ok {
		return rest.Invalid("firstName", "Nhập tên, email hoặc số điện thoại.")
	}
	return err
}

// Register adds the customer routes.
func Register(api huma.API, pool *pgxpool.Pool) {
	registerGroups(api, pool)

	type listInput struct {
		rest.ListQuery
		State   []string `query:"state,explode" enum:"guest,active,disabled"`
		GroupID int64    `query:"groupId" minimum:"0"`
	}
	activity.List(api, pool, "/v1/customers", "List customers", func(ctx context.Context, in *listInput) (*rest.Output[rest.Page[Row]], error) {
		q := in.ListQuery
		args, err := ContactSearch(ctx, pool, q.Q)
		if err != nil {
			return nil, err
		}
		args["state"], args["group"] = append([]string{}, in.State...), in.GroupID
		page, err := rest.Find[Row](ctx, pool, q, rest.List{
			SQL: `SELECT c.id, coalesce(nullif(concat_ws(' ', c.last_name, c.first_name), ''), c.email, c.phone, '') AS name,
				c.email, c.phone, c.state, c.created_at, ` + totals + `
				FROM customer c
				WHERE (@q = '' OR strpos(search_text(concat_ws(' ', c.last_name, c.first_name, c.last_name)), search_text(@q)) > 0 OR ` + ContactMatches([]string{"c.email"}, []string{"c.phone"}) + `)
				AND (cardinality(@state::text[]) = 0 OR c.state = ANY (@state))
				AND (@group = 0 OR ` + inGroup + `)`,
			Args:      args,
			Sorts:     map[string]string{"": "created_at", "name": rest.ByText("name"), "createdAt": "created_at", "orderCount": "order_count", "spent": "spent"},
			PageFirst: true,
		})
		for i := range page.Items {
			row := &page.Items[i]
			HideName(ctx, &row.Name)
			HideEmail(ctx, row.Email)
			HidePhone(ctx, row.Phone)
		}
		return rest.Reply(page, err)
	}, auth.Needs(auth.CustomersView))
	rest.Handle(api, http.MethodGet, "/v1/customers/{id}", "Get a customer", func(ctx context.Context, in *rest.ID) (*rest.Output[Customer], error) {
		return rest.Reply(read(ctx, pool, in.ID))
	}, auth.Needs(auth.CustomersView))
	rest.Handle(api, http.MethodPost, "/v1/customers", "Add a customer", func(ctx context.Context, in *rest.Input[Fields]) (*rest.Output[Customer], error) {
		return activity.Save(ctx, pool, "customers", 0, func(tx pgx.Tx) (int64, error) {
			c, err := columns(in.Body)
			if err != nil {
				return 0, err
			}
			id, err := c.Insert(ctx, tx, "customer")
			if err != nil {
				return 0, err
			}
			if err := saveParts(ctx, tx, id, in.Body); err != nil {
				return 0, err
			}
			return id, reachable(ctx, tx, id)
		}, read)
	}, rest.Created, auth.Needs(auth.CustomersEdit))
	rest.Handle(api, http.MethodPatch, "/v1/customers/{id}", "Change a customer", func(ctx context.Context, in *rest.Change[Fields]) (*rest.Output[Customer], error) {
		return activity.Update(ctx, pool, "customers", "customer", in.ID, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			c, err := columns(in.Body)
			if err != nil {
				return 0, err
			}
			if err := c.Update(ctx, tx, "customer", in.ID); err != nil {
				return 0, err
			}
			if err := saveParts(ctx, tx, in.ID, in.Body); err != nil {
				return 0, err
			}
			return in.ID, reachable(ctx, tx, in.ID)
		}, read)
	}, auth.Needs(auth.CustomersEdit))
	rest.Handle(api, http.MethodDelete, "/v1/customers/{id}", "Delete a customer; their orders stay", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return activity.Delete(ctx, pool, "customers", in.ID, func(tx pgx.Tx) error {
			return rest.Changed(tx.Exec(ctx, `DELETE FROM customer WHERE id = $1`, in.ID))
		}, read)
	}, auth.Needs(auth.CustomersDelete))
}

func registerGroups(api huma.API, pool *pgxpool.Pool) {
	const selectGroup = `SELECT g.id, g.name, g.min_orders, (SELECT count(*) FROM customer_group_member m WHERE m.group_id = g.id) AS member_count FROM customer_group g`
	readGroup := func(ctx context.Context, db rest.DB, id int64) (Group, error) {
		return rest.Row[Group](ctx, db, selectGroup+` WHERE g.id = $1`, id)
	}
	groupColumns := func(in GroupFields) *rest.Columns {
		var c rest.Columns
		c.Add("name", in.Name)
		c.Add("min_orders", in.MinOrders)
		return &c
	}
	rest.Handle(api, http.MethodGet, "/v1/customer-groups", "List customer groups", func(ctx context.Context, in *rest.ListQuery) (*rest.Output[rest.Page[Group]], error) {
		return rest.Reply(rest.Find[Group](ctx, pool, *in, rest.List{
			SQL:   selectGroup + ` WHERE strpos(search_text(g.name), search_text(@q)) > 0`,
			Sorts: map[string]string{"": rest.ByText("name"), "name": rest.ByText("name")},
		}))
	}, auth.Everyone)
	rest.Handle(api, http.MethodPost, "/v1/customer-groups", "Add a customer group", func(ctx context.Context, in *rest.Input[GroupFields]) (*rest.Output[Group], error) {
		return activity.Save(ctx, pool, "customer-groups", 0, func(tx pgx.Tx) (int64, error) {
			return groupColumns(in.Body).Insert(ctx, tx, "customer_group")
		}, readGroup)
	}, rest.Created, auth.Needs(auth.SettingsEdit))
	rest.Handle(api, http.MethodPatch, "/v1/customer-groups/{id}", "Change a customer group", func(ctx context.Context, in *rest.Change[GroupFields]) (*rest.Output[Group], error) {
		return activity.Save(ctx, pool, "customer-groups", in.ID, func(tx pgx.Tx) (int64, error) {
			return in.ID, groupColumns(in.Body).Update(ctx, tx, "customer_group", in.ID)
		}, readGroup)
	}, auth.Needs(auth.SettingsEdit))
	rest.Handle(api, http.MethodDelete, "/v1/customer-groups/{id}", "Delete a customer group", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return activity.Delete(ctx, pool, "customer-groups", in.ID, func(tx pgx.Tx) error {
			return rest.Changed(tx.Exec(ctx, `DELETE FROM customer_group WHERE id = $1`, in.ID))
		}, readGroup)
	}, auth.Needs(auth.SettingsEdit))
}
