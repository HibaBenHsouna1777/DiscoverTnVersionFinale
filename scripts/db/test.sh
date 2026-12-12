#!/usr/bin/env bash
# Applies every migration and the seed to a throwaway Postgres 17 with the same
# extensions as Neon (PostGIS, pgvector), then runs the pgTAP tests.
# Usage: scripts/db/test.sh      (needs Docker)
set -euo pipefail

IMAGE="${PG_IMAGE:-discovertn-pg:17}"
NAME="discovertn-db-test-$$"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  echo "Building $IMAGE..."
  docker build -q -t "$IMAGE" "$ROOT/scripts/db/image" >/dev/null
fi
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=postgres "$IMAGE" >/dev/null

echo "Waiting for Postgres..."
for _ in $(seq 1 60); do
  if docker exec "$NAME" psql -U postgres -h localhost -tAc "select 1" 2>/dev/null | grep -q 1; then
    break
  fi
  sleep 1
done

run_sql() {
  docker exec -i "$NAME" psql -U postgres -h localhost -d postgres -v ON_ERROR_STOP=1 -q "$@"
}

for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "migrate  $(basename "$f")"
  run_sql < "$f"
done
echo "seed     seed.sql"
run_sql < "$ROOT/supabase/seed.sql"
echo "seed     seed.sql (again, must be idempotent)"
run_sql < "$ROOT/supabase/seed.sql"

status=0
for f in "$ROOT"/supabase/tests/database/*.sql; do
  echo "test     $(basename "$f")"
  out="$(run_sql -t < "$f" 2>&1)" || status=1
  echo "$out" | sed '/^\s*$/d'
  if echo "$out" | grep -qE '^\s*not ok|Looks like|ERROR'; then status=1; fi
done

[ $status -eq 0 ] && echo "All database tests passed." || echo "Database tests FAILED."
exit $status
