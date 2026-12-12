#!/usr/bin/env bash
# Local development database on localhost:5433 (data kept in a Docker volume).
#   scripts/db/dev.sh        start it and apply migrations + seed
# Then in .env.local:  DATABASE_URL=postgres://postgres:postgres@localhost:5433/postgres
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
IMAGE="discovertn-pg:17"
docker image inspect "$IMAGE" >/dev/null 2>&1 || docker build -q -t "$IMAGE" "$ROOT/scripts/db/image" >/dev/null
if ! docker ps --format '{{.Names}}' | grep -qx discovertn-dev; then
  docker start discovertn-dev >/dev/null 2>&1 || docker run -d --name discovertn-dev -p 5433:5432 \
    -e POSTGRES_PASSWORD=postgres -v discovertn-dev-data:/var/lib/postgresql/data "$IMAGE" >/dev/null
fi
until docker exec discovertn-dev psql -U postgres -h localhost -tAc "select 1" >/dev/null 2>&1; do sleep 1; done
DATABASE_URL="postgres://postgres:postgres@localhost:5433/postgres" node "$ROOT/scripts/db/migrate.mjs" --seed
