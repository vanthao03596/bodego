// Package activity keeps a record of who did what in the panel, for what has no
// history of its own: orders and stock keep theirs.
package activity

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/rest"
)

// Entry is one thing that the logged-in user did.
type Entry struct {
	Action    string // create, update, delete, publish or export.
	Subject   string // What it was done to: a collection of the API, such as "orders".
	SubjectID int64  // Zero when it's about the whole collection.
	Title     string // The record's name.
	Details   Details
}

// Details say more about an Entry.
type Details struct {
	Changes []Change `json:"changes,omitempty"`
	More    int      `json:"more,omitempty" doc:"How many changes there were beyond the ones kept."`
	Rows    int      `json:"rows,omitempty" doc:"How many rows were exported."`
}

// Log records an entry. Pass the transaction of the change, so that neither is
// saved without the other.
func Log(ctx context.Context, db rest.DB, e Entry) error {
	_, err := db.Exec(ctx, insertEntry, e.args(ctx)...)
	return err
}

const insertEntry = `INSERT INTO activity (actor_id, actor, action, subject, subject_id, title, details) VALUES (nullif($1::bigint, 0), $2, $3, $4, nullif($5, 0), $6, $7)`

func (e Entry) args(ctx context.Context) []any {
	who := auth.User(ctx)
	return []any{who.ID, who.Name, e.Action, e.Subject, e.SubjectID, e.Title, e.Details}
}

type reader[T any] = func(context.Context, rest.DB, int64) (T, error)

// Save is rest.Save for a record whose changes are logged. For a new record id
// is zero.
func Save[T any](ctx context.Context, pool *pgxpool.Pool, subject string, id int64, write func(pgx.Tx) (int64, error), read reader[T]) (*rest.Output[T], error) {
	var after T
	err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		var before any
		if id != 0 {
			var err error
			if before, err = read(ctx, tx, id); err != nil {
				return err
			}
		}
		saved, err := write(tx)
		if err != nil {
			return err
		}
		if after, err = read(ctx, tx, saved); err != nil {
			return err
		}
		return Changed(ctx, tx, subject, saved, before, after)
	})
	return rest.Reply(after, err)
}

// Update is Save for a record that was open in a form: it refuses to write over
// what someone else changed since. table is where the record is.
func Update[T any](ctx context.Context, pool *pgxpool.Pool, subject, table string, id int64, seen rest.Seen, write func(pgx.Tx) (int64, error), read reader[T]) (*rest.Output[T], error) {
	return Save(ctx, pool, subject, id, func(tx pgx.Tx) (int64, error) {
		if err := Unchanged(ctx, tx, table, id, seen, read); err != nil {
			return 0, err
		}
		return write(tx)
	}, read)
}

// Unchanged locks a record, and refuses when it isn't as someone saw it anymore.
func Unchanged[T any](ctx context.Context, tx pgx.Tx, table string, id int64, seen rest.Seen, read reader[T]) error {
	// Read behind the lock: of two people saving at once, the second sees the first one's work.
	if err := tx.QueryRow(ctx, "SELECT id FROM "+table+" WHERE id = $1 FOR UPDATE", id).Scan(new(int64)); err != nil {
		return err
	}
	now, err := read(ctx, tx, id)
	if err != nil {
		return err
	}
	fields, err := fieldsOf(now)
	if err != nil {
		return err
	}
	return seen.Check(fields)
}

// Delete deletes a record and logs what it was called, except for a customer:
// the log outlives them, so it forgets their name, also in earlier entries.
func Delete[T any](ctx context.Context, pool *pgxpool.Pool, subject string, id int64, remove func(pgx.Tx) error, read reader[T]) (*struct{}, error) {
	return nil, pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		before, err := read(ctx, tx, id)
		if err != nil {
			return err
		}
		if err := remove(tx); err != nil {
			return err
		}
		fields, err := fieldsOf(before)
		if err != nil {
			return err
		}
		title := titleOf(fields, "") // Customers get none below.
		if subject == "customers" {
			title = ""
			if _, err := tx.Exec(ctx, `UPDATE activity SET title = '' WHERE subject = $1 AND subject_id = $2`, subject, id); err != nil {
				return err
			}
		}
		return Log(ctx, tx, Entry{Action: "delete", Subject: subject, SubjectID: id, Title: title})
	})
}

// DeleteRow is Delete for a record that goes with its row in table.
func DeleteRow[T any](ctx context.Context, pool *pgxpool.Pool, subject, table string, id int64, read reader[T]) (*struct{}, error) {
	return Delete(ctx, pool, subject, id, func(tx pgx.Tx) error {
		return rest.Changed(tx.Exec(ctx, "DELETE FROM "+table+" WHERE id = $1", id))
	}, read)
}

// Changed logs how a record differs from before, which is nil for a new one.
// Saving without changing anything leaves no entry.
func Changed(ctx context.Context, tx pgx.Tx, subject string, id int64, before, after any) error {
	shop, err := country.OfShop(ctx, tx)
	if err != nil {
		return err
	}
	e, err := entryFor(shop, subject, id, before, after)
	if err != nil || e == nil {
		return err
	}
	return Log(ctx, tx, *e)
}

// ChangedAll is Changed for several records that were there before, in the
// order of ids.
func ChangedAll[T any](ctx context.Context, tx pgx.Tx, subject string, ids []int64, before, after []T) error {
	batch := &pgx.Batch{}
	for i, id := range ids {
		e, err := entryFor("", subject, id, before[i], after[i]) // Only customers have a name that depends on the shop.
		if err != nil {
			return err
		}
		if e != nil {
			batch.Queue(insertEntry, e.args(ctx)...)
		}
	}
	return tx.SendBatch(ctx, batch).Close()
}

// CreatedAll logs several new records with their titles, in the order of ids.
func CreatedAll(ctx context.Context, tx pgx.Tx, subject string, ids []int64, titles []string) error {
	batch := &pgx.Batch{}
	for i, id := range ids {
		batch.Queue(insertEntry, Entry{Action: "create", Subject: subject, SubjectID: id, Title: titles[i]}.args(ctx)...)
	}
	return tx.SendBatch(ctx, batch).Close()
}

// entryFor is nil when nothing changed.
func entryFor(shop, subject string, id int64, before, after any) (*Entry, error) {
	was, err := fieldsOf(before)
	if err != nil {
		return nil, err
	}
	is, err := fieldsOf(after)
	if err != nil {
		return nil, err
	}
	e := Entry{Action: "update", Subject: subject, SubjectID: id, Title: titleOf(is, shop)}
	if before == nil {
		e.Action = "create"
		// What someone new may do matters. Other new records speak for themselves.
		if subject == "users" || subject == "roles" {
			e.Details = compare(subject, was, is)
		}
	} else if e.Details = compare(subject, was, is); len(e.Details.Changes) == 0 {
		return nil, nil
	}
	return &e, nil
}

func fieldsOf(record any) (map[string]any, error) {
	data, err := json.Marshal(record)
	if err != nil {
		return nil, err
	}
	var fields map[string]any
	return fields, json.Unmarshal(data, &fields)
}
