package ghn

import (
	"context"

	"github.com/vanthao03596/bodego/api/internal/carrier"
	"golang.org/x/sync/errgroup"
	"golang.org/x/text/unicode/norm"
)

// loadWards reads GHN's whole list.
func (c *client) loadWards(ctx context.Context, shop int64) ([]carrier.Ward, error) {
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
	all := []carrier.Ward{}
	for i, p := range provinces {
		for _, w := range lists[i] {
			if w.Status == inUse {
				all = append(all, carrier.Ward{ID: w.ID, Name: norm.NFC.String(w.Name), Province: norm.NFC.String(p.Name)})
			}
		}
	}
	return all, nil
}

// inUse is the status of a unit or a shop that GHN hasn't turned off or deleted.
const inUse = 1
