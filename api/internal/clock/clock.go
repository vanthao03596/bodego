// Package clock knows the shop's time zone, which decides when a day starts.
package clock

import (
	"context"
	"time"

	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// Zone reads the shop's time zone. Staff can change it at any time, so ask for
// it on every request.
func Zone(ctx context.Context, db rest.DB) (*time.Location, error) {
	var name string
	if err := db.QueryRow(ctx, `SELECT timezone FROM regional_setting`).Scan(&name); err != nil {
		return nil, err
	}
	return time.LoadLocation(name)
}
