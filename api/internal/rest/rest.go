// Package rest holds what the admin routes share: registering operations,
// reading rows, list pages and turning database errors into answers a person
// can act on.
package rest

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// DB is a pool or a transaction.
type DB interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

// ID is the input of a route that only needs the record's number.
type ID struct {
	ID int64 `path:"id" minimum:"1"`
}

// Input is a request body on its own.
type Input[T any] struct{ Body T }

// Change is a request body for one record.
type Change[T any] struct {
	ID   int64 `path:"id" minimum:"1"`
	Body T
}

// Output is a response body.
type Output[T any] struct{ Body T }

// Reply wraps a result and its error, so a handler can end with
// `return rest.Reply(s.get(ctx, id))`.
func Reply[T any](body T, err error) (*Output[T], error) {
	if err != nil {
		return nil, err
	}
	return &Output[T]{body}, nil
}

// Handle registers an operation whose handler may return any database or
// business error: Translate decides what the client sees.
func Handle[I, O any](api huma.API, method, path, summary string, handler func(context.Context, *I) (*O, error), options ...func(*huma.Operation)) {
	var out *O
	op := huma.Operation{
		OperationID: huma.GenerateOperationID(method, path, out),
		Method:      method, Path: path, Summary: summary,
		Errors: []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusUnprocessableEntity},
	}
	for _, option := range options {
		option(&op)
	}
	huma.Register(api, op, func(ctx context.Context, in *I) (*O, error) {
		out, err := handler(ctx, in)
		if err != nil {
			return nil, Translate(err)
		}
		return out, nil
	})
}

// Created makes an operation answer 201.
func Created(op *huma.Operation) { op.DefaultStatus = http.StatusCreated }

// Rows reads every row into a T, matching columns to fields by name: created_at
// goes to CreatedAt. The result is never nil, so it encodes as [].
func Rows[T any](ctx context.Context, db DB, sql string, args ...any) ([]T, error) {
	rows, err := db.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	return pgx.AppendRows([]T{}, rows, pgx.RowToStructByName[T])
}

// Row reads one row into a T, or returns pgx.ErrNoRows, which clients see as 404.
func Row[T any](ctx context.Context, db DB, sql string, args ...any) (T, error) {
	rows, err := db.Query(ctx, sql, args...)
	if err != nil {
		var zero T
		return zero, err
	}
	return pgx.CollectExactlyOneRow(rows, pgx.RowToStructByName[T])
}

// Changed turns "no row was changed" into pgx.ErrNoRows.
func Changed(tag pgconn.CommandTag, err error) error {
	if err == nil && tag.RowsAffected() == 0 {
		return pgx.ErrNoRows
	}
	return err
}
