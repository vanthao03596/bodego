package ghn

import (
	"context"
	"regexp"
	"slices"
	"strings"
	"unicode"

	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/address"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"golang.org/x/sync/errgroup"
	"golang.org/x/text/unicode/norm"
)

// Ward is one in GHN's list.
type Ward struct {
	ID       int64  `json:"id"`
	Name     string `json:"name"`
	Province string `json:"province"`
}

// match is what the shop knows about where an address is in GHN's list.
type match struct {
	Ward   *Ward  // Nil: staff have to choose.
	ByName bool   // Or else staff chose it, for another address in the same ward.
	Others []Ward // What they can choose from: the wards of the province. Empty if GHN doesn't have the province.
}

// find looks an address up. It never guesses: Xã Tân Thành and Xã Tân Thạnh are both in Tây Ninh, and a parcel for
// one that goes to the other comes back.
func find(ctx context.Context, db rest.DB, to address.Address) (m match, err error) {
	if m.Others, err = rest.Rows[Ward](ctx, db, `SELECT id, name, province FROM ghn_ward WHERE city_key(province) = city_key($1) ORDER BY name`, to.City); err != nil {
		return m, err
	}
	if m.Ward = byName(m.Others, to.Ward); m.Ward != nil {
		m.ByName = true
		return m, nil
	}
	var chosen int64
	if err := db.QueryRow(ctx, `SELECT coalesce((SELECT ward_id FROM ghn_ward_choice WHERE city = city_key($1) AND ward = $2), 0)`, to.City, wardKey(to.Ward)).Scan(&chosen); err != nil {
		return m, err
	}
	m.Ward = byID(m.Others, chosen)
	return m, nil
}

// remember has find return this ward for every address that is written the same way.
func remember(ctx context.Context, db rest.DB, to address.Address, ward int64) error {
	if wardKey(to.Ward) == "" {
		return nil
	}
	_, err := db.Exec(ctx, `INSERT INTO ghn_ward_choice (city, ward, ward_id) VALUES (city_key($1), $2, $3) ON CONFLICT (city, ward) DO UPDATE SET ward_id = EXCLUDED.ward_id`,
		to.City, wardKey(to.Ward), ward)
	return err
}

func byID(wards []Ward, id int64) *Ward {
	if i := slices.IndexFunc(wards, func(w Ward) bool { return w.ID == id }); i >= 0 {
		return &wards[i]
	}
	return nil
}

// byName finds the ward of a province that a name means. Accents have to be the same. "Phường" or "Xã" doesn't when
// only one ward has the name: communes become wards, and neither list knows on the same day.
func byName(wards []Ward, name string) *Ward {
	for _, key := range []func(string) string{wardKey, bareKey} {
		wanted, found := key(name), []int{}
		if wanted == "" {
			continue
		}
		for i, w := range wards {
			if key(w.Name) == wanted {
				found = append(found, i)
			}
		}
		if len(found) == 1 {
			return &wards[found[0]]
		}
	}
	return nil
}

// wardKey is the same for every way to write a name: hòa and hoà, small and capital letters, hyphens or spaces.
func wardKey(name string) string {
	words := strings.FieldsFunc(norm.NFD.String(strings.ToLower(name)), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) && !unicode.IsMark(r) })
	for i, word := range words {
		// The tone goes to the end, since people don't agree on which vowel has it.
		tone := ""
		letters := strings.Map(func(r rune) rune {
			if isTone(r) {
				tone += string(r)
				return -1
			}
			return r
		}, word)
		words[i] = letters + tone
	}
	return strings.Join(words, " ")
}

// isTone tells the five marks of a word's tone from the others, as in ô and ư, which change the letter.
func isTone(r rune) bool { return slices.Contains([]rune{0x300, 0x301, 0x303, 0x309, 0x323}, r) }

var kinds = regexp.MustCompile(`^(?:` + strings.Join([]string{wardKey("phường"), wardKey("xã"), wardKey("đặc khu"), "p", "x"}, "|") + `) `)

func bareKey(name string) string { return kinds.ReplaceAllString(wardKey(name), "") }

// loadWards reads GHN's whole list.
func (c *client) loadWards(ctx context.Context, shop int64) ([]Ward, error) {
	provinces, err := c.provinces(ctx, shop)
	if err != nil {
		return nil, err
	}
	lists := make([][]unit, len(provinces))
	group, ctx := errgroup.WithContext(ctx)
	group.SetLimit(8)
	for i, p := range provinces {
		if p.Status != inUse {
			continue
		}
		group.Go(func() (err error) {
			lists[i], err = c.wards(ctx, shop, p.ID)
			return err
		})
	}
	if err := group.Wait(); err != nil {
		return nil, err
	}
	all := []Ward{}
	for i, p := range provinces {
		for _, w := range lists[i] {
			if w.Status == inUse {
				all = append(all, Ward{w.ID, norm.NFC.String(w.Name), norm.NFC.String(p.Name)})
			}
		}
	}
	return all, nil
}

// inUse is the status of a unit or a shop that GHN hasn't turned off or deleted.
const inUse = 1

// saveWards replaces the list. What staff chose stays, unless GHN doesn't have that ward anymore.
func saveWards(ctx context.Context, tx pgx.Tx, all []Ward) error {
	ids, names, provinces := make([]int64, len(all)), make([]string, len(all)), make([]string, len(all))
	for i, w := range all {
		ids[i], names[i], provinces[i] = w.ID, w.Name, w.Province
	}
	if _, err := tx.Exec(ctx, `DELETE FROM ghn_ward WHERE id <> ALL ($1)`, ids); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `INSERT INTO ghn_ward (id, name, province) SELECT * FROM unnest($1::bigint[], $2::text[], $3::text[])
		ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, province = EXCLUDED.province`, ids, names, provinces)
	return err
}
