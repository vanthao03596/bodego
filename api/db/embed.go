// Package db embeds the SQL migrations so they ship inside the binary.
package db

import "embed"

// Migrations holds the goose migration files under "migrations/".
//
//go:embed migrations/*.sql
var Migrations embed.FS
