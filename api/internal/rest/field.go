package rest

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"reflect"
	"strconv"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Field is one value in a request that may leave it out. It tells "not sent"
// (keep what's there) from "sent as null" (clear it), so a save only touches
// what the user edited. Give it the omitzero JSON option.
type Field[T any] struct {
	Sent  bool
	Null  bool
	Value T
}

// UnmarshalJSON is only called for fields that were sent.
func (f *Field[T]) UnmarshalJSON(data []byte) error {
	f.Sent = true
	if bytes.Equal(data, []byte("null")) {
		f.Null = true
		return nil
	}
	return json.Unmarshal(data, &f.Value)
}

// MarshalJSON is for a field that is also part of an answer.
func (f Field[T]) MarshalJSON() ([]byte, error) {
	if f.Null {
		return []byte("null"), nil
	}
	return json.Marshal(f.Value)
}

// Schema describes the field as a plain, nullable T.
func (Field[T]) Schema(r huma.Registry) *huma.Schema {
	schema := r.Schema(reflect.TypeFor[T](), true, "")
	if schema.Ref == "" {
		schema.Nullable = true
	}
	return schema
}

func (f Field[T]) argument() (any, bool) {
	if f.Null {
		return nil, f.Sent
	}
	return f.Value, f.Sent
}

// Columns collects the columns of one row that a request changes. Table and
// column names come from the code, never from the request.
type Columns struct {
	names []string
	args  []any
}

// Add includes the column if its field was sent.
func (c *Columns) Add(name string, field interface{ argument() (any, bool) }) {
	if value, sent := field.argument(); sent {
		c.Put(name, value)
	}
}

// Put always includes the column.
func (c *Columns) Put(name string, value any) {
	c.names = append(c.names, name)
	c.args = append(c.args, value)
}

// Insert adds a row and returns its ID. Columns left out get their default; a
// missing required one becomes a 422 (see Translate).
func (c *Columns) Insert(ctx context.Context, db DB, table string) (id int64, err error) {
	if len(c.names) == 0 {
		return 0, Refuse(http.StatusUnprocessableEntity, msg.NothingEntered())
	}
	marks := make([]string, len(c.names))
	for i := range marks {
		marks[i] = placeholder(i + 1)
	}
	err = db.QueryRow(ctx, "INSERT INTO "+table+" ("+strings.Join(c.names, ", ")+") VALUES ("+
		strings.Join(marks, ", ")+") RETURNING id", c.args...).Scan(&id)
	return id, err
}

// Update changes the row and locks it until the transaction ends, also when no
// column changed. It returns pgx.ErrNoRows if there is no such row.
func (c *Columns) Update(ctx context.Context, db DB, table string, id int64) error {
	if len(c.names) == 0 {
		// The same lock as an update below that leaves the keys alone, so new rows can still refer to this one.
		return db.QueryRow(ctx, "SELECT id FROM "+table+" WHERE id = $1 FOR NO KEY UPDATE", id).Scan(new(int64))
	}
	return Changed(db.Exec(ctx, "UPDATE "+table+" SET "+c.set()+" WHERE id = $1", append([]any{id}, c.args...)...))
}

// UpdateAll changes several rows, which the caller has locked already.
func (c *Columns) UpdateAll(ctx context.Context, db DB, table string, ids []int64) error {
	if len(c.names) == 0 {
		return nil
	}
	_, err := db.Exec(ctx, "UPDATE "+table+" SET "+c.set()+" WHERE id = ANY ($1)", append([]any{ids}, c.args...)...)
	return err
}

// set lists the columns with their arguments, after $1.
func (c *Columns) set() string {
	set := make([]string, 0, len(c.names))
	for i, name := range c.names {
		set = append(set, name+" = "+placeholder(i+2))
	}
	return strings.Join(set, ", ")
}

func placeholder(n int) string { return "$" + strconv.Itoa(n) }

// Save runs fn in a transaction and then reads the result, so every write
// answers with the complete record.
func Save[T any](ctx context.Context, db interface {
	DB
	Begin(ctx context.Context) (pgx.Tx, error)
}, write func(pgx.Tx) (int64, error), read func(context.Context, DB, int64) (T, error)) (*Output[T], error) {
	var id int64
	err := pgx.BeginFunc(ctx, db, func(tx pgx.Tx) (err error) {
		id, err = write(tx)
		return err
	})
	if err != nil {
		return nil, err
	}
	return Reply(read(ctx, db, id))
}
