#!/bin/bash
# The `backup` service of compose.yaml. It copies the database to /backups every night at 19:00 UTC, which
# is 2:00 in Vietnam, and keeps two weeks.
#   docker compose run --rm backup now              one more, right away
#   docker compose run --rm backup restore <file>   puts one back: see README.md
set -euo pipefail
umask 077 # They have the customers' addresses.

# With && because bash ignores `set -e` in what `until` calls: half a copy must not count as one.
backup() {
  local name
  name=bodego-$(date -u +%Y-%m-%d-%H%M).dump
  pg_dump --format=custom --file="/backups/$name.part" app &&
    mv "/backups/$name.part" "/backups/$name" &&
    echo "saved $name ($(du -h "/backups/$name" | cut -f1))"
}

tonight() {
  until backup; do
    echo 'the backup failed, trying again in ten minutes' >&2
    sleep 600
  done
  find /backups -name '*.dump*' -mtime +14 -delete
}

# The shop's database only goes once the copy is complete.
restore() {
  dropdb --if-exists restored
  createdb restored
  pg_restore --exit-on-error --dbname=restored "/backups/$(basename "$1")"
  dropdb --force app
  psql --quiet --dbname=postgres --command='ALTER DATABASE restored RENAME TO app'
  echo "the database is as it was in $(basename "$1")"
}

case "${1:-every-night}" in
now) backup ;;
restore) restore "${2:?which file of backups/?}" ;;
every-night)
  # Also at the very start, and when the server was off last night.
  [ -n "$(find /backups -name '*.dump' -mmin -1440)" ] || tonight
  while true; do
    sleep $((($(date -u -d 19:00 +%s) - $(date +%s) + 86399) % 86400 + 1))
    tonight
  done
  ;;
*)
  echo "unknown: $1" >&2
  exit 2
  ;;
esac
