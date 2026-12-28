#!/usr/bin/env bash
# Runs one part of the Go tests, so that CI can run them all on several machines at
# once. In api/, for the first of five: ../.github/scripts/go-test-part.sh 1 5
#
# Parts 1 and 2 are all packages but cmd/api, whose tests take longer than those of all
# others together. The other parts share that one: each takes every nth test, by name.
# The last part leaves out what the others take instead of naming its own tests, so a
# test that this script doesn't recognize still runs.
set -euo pipefail
part=$1 parts=$2
shares=$((parts - 2))

# with-db.sh: the database may still be starting when the tests have been compiled.
# -count=1: Go's cache keeps results too, but some tests depend on the date.
run=(go test -race -count=1 -exec "$(realpath "$(dirname "$0")")/with-db.sh")

# Which tests of cmd/api the shares from $1 to $2 take.
tests() {
  grep -hoE '^func Test\w+' cmd/api/*_test.go | cut -d ' ' -f 2 | sort |
    awk -v from="$1" -v to="$2" -v shares="$shares" \
      '{ share = (NR - 1) % shares + 1 } share >= from && share <= to' |
    paste -sd '|' | sed 's/.*/^(&)$/'
}

if [ "$part" = 1 ]; then
  "${run[@]}" ./internal/catalog
elif [ "$part" = 2 ]; then
  go list ./... | grep -vE '/(cmd/api|internal/catalog)$' | xargs "${run[@]}"
elif [ "$part" = "$parts" ]; then
  "${run[@]}" -skip "$(tests 1 $((shares - 1)))" ./cmd/api
else
  "${run[@]}" -run "$(tests $((part - 2)) $((part - 2)))" ./cmd/api
fi
