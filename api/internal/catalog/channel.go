package catalog

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Channel is a place where the shop sells, such as the website.
type Channel struct {
	ID           int64  `json:"id"`
	Name         string `json:"name"`
	Website      bool   `json:"website" doc:"The one that the shop's website sells on. Every shop has it, so it can't be deleted."`
	ProductCount int64  `json:"productCount" doc:"Active products that are on sale there now."`
}

// ChannelFields are the parts of a channel that can be edited.
type ChannelFields struct {
	Name rest.Field[string] `json:"name,omitzero" minLength:"1" maxLength:"100"`
}

func registerChannels(api huma.API, pool *pgxpool.Pool) {
	const selectChannel = `SELECT c.id, c.name, c.website, (SELECT count(*) FROM product_publication x JOIN product p ON p.id = x.product_id
		WHERE x.channel_id = c.id AND p.status = 'active' AND x.publish_at <= now()) AS product_count FROM channel c`
	read := func(ctx context.Context, db rest.DB, id int64) (Channel, error) {
		return rest.Row[Channel](ctx, db, selectChannel+` WHERE c.id = $1`, id)
	}
	columns := func(in ChannelFields) *rest.Columns {
		var c rest.Columns
		c.Add("name", in.Name)
		return &c
	}
	rest.Handle(api, http.MethodGet, "/v1/channels", "List sales channels", func(ctx context.Context, in *rest.ListQuery) (*rest.Output[rest.Page[Channel]], error) {
		return rest.Reply(rest.Find[Channel](ctx, pool, *in, rest.List{
			SQL:   selectChannel + ` WHERE ` + rest.Found(`c.name`),
			Sorts: map[string]string{"": "id", "name": rest.ByText("name")},
		}))
	}, auth.Everyone)
	rest.Handle(api, http.MethodPost, "/v1/channels", "Add a sales channel", func(ctx context.Context, in *rest.Input[ChannelFields]) (*rest.Output[Channel], error) {
		return activity.Save(ctx, pool, "channels", 0, func(tx pgx.Tx) (int64, error) {
			return columns(in.Body).Insert(ctx, tx, "channel")
		}, read)
	}, rest.Created, auth.Needs(auth.SettingsEdit))
	rest.Handle(api, http.MethodPatch, "/v1/channels/{id}", "Change a sales channel", func(ctx context.Context, in *rest.Change[ChannelFields]) (*rest.Output[Channel], error) {
		return activity.Save(ctx, pool, "channels", in.ID, func(tx pgx.Tx) (int64, error) {
			return in.ID, columns(in.Body).Update(ctx, tx, "channel", in.ID)
		}, read)
	}, auth.Needs(auth.SettingsEdit))
	rest.Handle(api, http.MethodDelete, "/v1/channels/{id}", "Delete an unused sales channel", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return activity.Delete(ctx, pool, "channels", in.ID, func(tx pgx.Tx) error {
			channel, err := read(ctx, tx, in.ID)
			if err != nil {
				return err
			}
			if channel.Website {
				return rest.Conflict(msg.ChannelOfWebsiteStays())
			}
			return rest.Changed(tx.Exec(ctx, `DELETE FROM channel WHERE id = $1`, in.ID))
		}, read)
	}, auth.Needs(auth.SettingsEdit))
	rest.Handle(api, http.MethodPost, "/v1/channels/{id}/publish-all", "Sell every active product on a channel", func(ctx context.Context, in *rest.ID) (*rest.Output[Channel], error) {
		var channel Channel
		err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			if _, err := tx.Exec(ctx, `INSERT INTO product_publication (channel_id, product_id)
				SELECT c.id, p.id FROM channel c, product p WHERE c.id = $1 AND p.status = 'active' ON CONFLICT DO NOTHING`, in.ID); err != nil {
				return err
			}
			var err error
			if channel, err = read(ctx, tx, in.ID); err != nil {
				return err
			}
			return activity.Log(ctx, tx, activity.Entry{Action: "publish", Subject: "channels", SubjectID: channel.ID, Title: channel.Name})
		})
		return rest.Reply(channel, err)
	}, auth.Needs(auth.ProductsEdit))
}
