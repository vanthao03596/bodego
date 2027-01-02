package auth

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"slices"

	"github.com/danielgtaylor/huma/v2"
)

// Permission is one thing that a role lets people do. Roles store them, so
// renaming one takes a migration.
type Permission string

// The permissions. The panel has their names in src/lib/auth/permissions.ts.
const (
	OrdersView   Permission = "orders.view"
	OrdersEdit   Permission = "orders.edit" // Also entering new ones.
	OrdersPay    Permission = "orders.pay"
	OrdersShip   Permission = "orders.ship"
	OrdersReturn Permission = "orders.return"
	OrdersCancel Permission = "orders.cancel" // Also removing products that haven't shipped.
	OrdersRefund Permission = "orders.refund"

	// Taking money off an order while entering it, without a code. Discounts that are there already, such as codes, and
	// money off in an exchange don't need it.
	OrdersDiscount Permission = "orders.discount"

	CustomersView   Permission = "customers.view"
	CustomersEdit   Permission = "customers.edit"
	CustomersDelete Permission = "customers.delete"

	// Full phone numbers, email addresses and street addresses. Others see them masked.
	ContactsView Permission = "contacts.view"

	ProductsView   Permission = "products.view" // Also collections.
	ProductsEdit   Permission = "products.edit" // Also categories and colors.
	ProductsDelete Permission = "products.delete"

	ReviewsEdit Permission = "reviews.edit" // Choosing which reviews of customers the website shows, and replying.

	CostsView Permission = "costs.view" // Seeing what products cost the shop, and with products.edit changing it.

	InventoryView     Permission = "inventory.view"
	InventoryAdjust   Permission = "inventory.adjust"
	InventoryTransfer Permission = "inventory.transfer" // Also taking in what a purchase order brings.

	PurchasesView Permission = "purchases.view" // Purchase orders, with what they cost, and suppliers.
	PurchasesEdit Permission = "purchases.edit"

	DiscountsView Permission = "discounts.view" // Also price lists.
	DiscountsEdit Permission = "discounts.edit"

	ReportsView  Permission = "reports.view"
	Export       Permission = "export"        // Any list they can see. Each export is logged.
	SettingsEdit Permission = "settings.edit" // Channels, shipping, locations, taxes and customer groups. Everyone sees them.

	// How customers pay. Apart from the other settings, since it decides whose account the money goes to.
	PaymentsEdit Permission = "payments.edit"
)

// needs says which other permissions one is useless without. An order can't be
// entered without looking up a customer and a product, for example.
var needs = map[Permission][]Permission{
	OrdersView:        nil,
	OrdersEdit:        {OrdersView, CustomersView, ProductsView, ContactsView},
	OrdersPay:         {OrdersView},
	OrdersShip:        {OrdersView},
	OrdersReturn:      {OrdersView},
	OrdersCancel:      {OrdersView},
	OrdersRefund:      {OrdersView},
	OrdersDiscount:    {OrdersEdit, OrdersView, CustomersView, ProductsView, ContactsView},
	CustomersView:     nil,
	CustomersEdit:     {CustomersView, ContactsView},
	CustomersDelete:   {CustomersView},
	ContactsView:      nil,
	ProductsView:      nil,
	CostsView:         {ProductsView},
	ProductsEdit:      {ProductsView},
	ProductsDelete:    {ProductsView},
	ReviewsEdit:       {ProductsView},
	InventoryView:     {ProductsView},
	InventoryAdjust:   {InventoryView, ProductsView},
	InventoryTransfer: {InventoryView, ProductsView},
	PurchasesView:     {CostsView, InventoryView, ProductsView},
	PurchasesEdit:     {PurchasesView, CostsView, InventoryView, ProductsView},
	DiscountsView:     {ProductsView},
	DiscountsEdit:     {DiscountsView, ProductsView},
	ReportsView:       nil,
	Export:            nil,
	SettingsEdit:      nil,
	PaymentsEdit:      nil,
}

// Person is the logged-in user.
type Person struct {
	ID          int64
	Email       string
	Name        string
	Role        string
	IsAdmin     bool
	Permissions []string
	Language    string // The one they chose, or the shop's.
}

// Can tells whether someone's role lets them do this.
func (p Person) Can(what Permission) bool {
	return p.IsAdmin || slices.Contains(p.Permissions, string(what))
}

// Can tells whether the logged-in user may do this, for a rule that depends on
// more than the route.
func Can(ctx context.Context, what Permission) bool { return User(ctx).Can(what) }

// all lists what someone may do, so that clients don't need a rule for admins.
func (p Person) all() []string {
	if !p.IsAdmin {
		return p.Permissions
	}
	list := []string{}
	for _, one := range slices.Sorted(maps.Keys(needs)) {
		list = append(list, string(one))
	}
	return list
}

// Complete checks the permissions of a role and adds the ones they need.
func Complete(chosen []string) ([]string, error) {
	all := map[string]bool{}
	for _, one := range chosen {
		others, known := needs[Permission(one)]
		if !known {
			return nil, fmt.Errorf("no such permission: %s", one)
		}
		all[one] = true
		for _, other := range others {
			all[string(other)] = true
		}
	}
	return slices.Sorted(maps.Keys(all)), nil
}

const accessKey = "access"

// Beside a Permission, the access of an operation can be one of these.
type special string

const (
	adminOnly special = "admin"
	everyone  special = "everyone"
)

// Needs limits an operation to people whose role has this permission. Every
// operation says who may use it: with Needs, NeedsOne, AdminOnly, Everyone or Public.
func Needs(what Permission) func(*huma.Operation) {
	return func(op *huma.Operation) { setAccess(op, what) }
}

// NeedsOne is Needs for what belongs to several parts of the panel: one of the
// permissions is enough.
func NeedsOne(of ...Permission) func(*huma.Operation) {
	return func(op *huma.Operation) { setAccess(op, of) }
}

// AdminOnly limits an operation to admins.
func AdminOnly(op *huma.Operation) { setAccess(op, adminOnly) }

// Everyone opens an operation to all staff: for what is only theirs, and for
// lists that many forms choose from.
func Everyone(op *huma.Operation) { setAccess(op, everyone) }

func setAccess(op *huma.Operation, access any) {
	if op.Metadata == nil {
		op.Metadata = map[string]any{}
	}
	op.Metadata[accessKey] = access
}

// allowed is false for an operation that doesn't say who may use it.
func allowed(p Person, op *huma.Operation) bool {
	switch access := op.Metadata[accessKey].(type) {
	case Permission:
		return p.Can(access)
	case []Permission:
		return slices.ContainsFunc(access, p.Can)
	case special:
		return access == everyone || p.IsAdmin
	}
	return false
}

func known(what Permission) bool {
	_, ok := needs[what]
	return ok
}

// CheckAccess fails when an operation doesn't say who may use it. Call it after
// registering all of them.
func CheckAccess(api huma.API) error {
	var errs []error
	for path, item := range api.OpenAPI().Paths {
		for method, op := range map[string]*huma.Operation{
			http.MethodGet: item.Get, http.MethodPost: item.Post, http.MethodPut: item.Put,
			http.MethodPatch: item.Patch, http.MethodDelete: item.Delete,
		} {
			if op == nil || isPublic(op) {
				continue
			}
			says := false
			switch access := op.Metadata[accessKey].(type) {
			case Permission:
				says = known(access)
			case []Permission:
				says = len(access) > 0 && !slices.ContainsFunc(access, func(one Permission) bool { return !known(one) })
			case special:
				says = true
			}
			if !says {
				errs = append(errs, fmt.Errorf("%s %s doesn't say who may use it: pass auth.Needs, auth.NeedsOne, auth.AdminOnly or auth.Everyone", method, path))
			}
		}
	}
	return errors.Join(errs...)
}
