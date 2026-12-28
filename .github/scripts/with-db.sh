#!/usr/bin/env bash
# Runs a command, such as the tests, once the container `db` accepts connections.
for _ in {1..300}; do
  docker exec db pg_isready --quiet --username app --host 127.0.0.1 2> /dev/null && exec "$@"
  sleep 0.2
done
echo 'The database did not start:' >&2
cat "$RUNNER_TEMP/db.log" >&2
docker logs db >&2
exit 1
