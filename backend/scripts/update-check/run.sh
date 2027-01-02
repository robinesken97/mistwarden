#!/bin/bash
# Added for Mistwarden on 2027-01-02.
# The update check: fills an instance of an older version through its own API, runs this checkout's migrations on it, and
# compares every row before and after; then starts this checkout's server on it, reads everything as every user, and compares again.
#
#   PGSERVER=postgresql://user:password@localhost:55500 backend/scripts/update-check/run.sh [v2.0.0]
#
# PGSERVER is a throw-away PostgreSQL server: the databases update_old_test, update_migrated_test and update_new_test on it are
# dropped and made anew. Needs psql and both checkouts' packages; the older one is checked out and installed in a folder under TMPDIR.
set -euo pipefail
VERSION="${1:-v2.0.0}"
: "${PGSERVER:?PGSERVER names a throw-away PostgreSQL server, such as postgresql://cozyvtt:cozyvtt@localhost:55500}"
HERE="$(cd "$(dirname "$0")" && pwd)"; BACKEND="$(cd "$HERE/../.." && pwd)"
WORK="$(mktemp -d)"; OLD="$WORK/repo"; PIDS=()
cleanup() {
  for pid in ${PIDS[@]+"${PIDS[@]}"}; do kill "$pid" 2>/dev/null || true; done
  git -C "$BACKEND" worktree remove --force "$OLD" 2>/dev/null || true
  rm -rf "$WORK"
}
trap cleanup EXIT

sql() { psql -q -v ON_ERROR_STOP=1 "$PGSERVER/postgres" -c "SET client_min_messages = warning" "$@"; }
fresh() { sql -c "DROP DATABASE IF EXISTS $1 WITH (FORCE)" -c "CREATE DATABASE $1 ${2:+TEMPLATE $2}"; }
# serve <backend folder> <database> <port> <folder for its files>
serve() {
  mkdir -p "$4/uploads"
  (cd "$1" && DATABASE_URL="$PGSERVER/$2" PORT="$3" UPLOAD_DIR="$4/uploads" BACKUP_DIR="$4/backups" NODE_ENV=development LOG_LEVEL=warn \
    SESSION_SECRET=throw-away-secret-of-the-update-check SETUP_TOKEN=throwaway-token RATE_LIMIT_MAX_REQUESTS=1000000 ASSET_UPLOAD_RATE_LIMIT=10000 \
    exec node -r ts-node/register/transpile-only src/server.ts) > "$4/server.log" 2>&1 &
  PIDS+=($!)
  for _ in $(seq 90); do curl -sf "http://localhost:$3/health" > /dev/null && return; sleep 1; done
  tail -20 "$4/server.log"; exit 1
}
stop() { kill "${PIDS[-1]}"; wait "${PIDS[-1]}" 2>/dev/null || true; unset 'PIDS[-1]'; }

echo "== $VERSION, filled"
git -C "$BACKEND" worktree add -q --detach "$OLD" "$VERSION"
(cd "$OLD/backend" && npm ci --silent && npx prisma generate) > "$WORK/install.log" 2>&1 || { tail -20 "$WORK/install.log"; exit 1; }
fresh update_old_test
(cd "$OLD/backend" && DATABASE_URL="$PGSERVER/update_old_test" npx prisma migrate deploy) | tail -1
serve "$OLD/backend" update_old_test 4170 "$WORK/old"
DATABASE_URL="$PGSERVER/update_old_test" node "$HERE/fill.mjs" http://localhost:4170 "$OLD/Examples" "$WORK/state.json"
stop

echo "== The migrations of this checkout"
fresh update_new_test update_old_test
(cd "$BACKEND" && DATABASE_URL="$PGSERVER/update_new_test" npx prisma migrate deploy) | tail -1
fresh update_migrated_test update_new_test
node "$HERE/compare.mjs" "$PGSERVER/update_old_test" "$PGSERVER/update_new_test" migrations

echo "== This checkout's server, started and read"
mkdir -p "$WORK/new" && cp -r "$WORK/old/uploads" "$WORK/new/"
serve "$BACKEND" update_new_test 4180 "$WORK/new"
node "$HERE/compare.mjs" "$PGSERVER/update_migrated_test" "$PGSERVER/update_new_test"
DATABASE_URL="$PGSERVER/update_new_test" node "$HERE/read.mjs" http://localhost:4180 "$WORK/state.json"
node "$HERE/compare.mjs" "$PGSERVER/update_migrated_test" "$PGSERVER/update_new_test" reading
if grep -E '^(.{0,40})?(error|warn)' "$WORK/new/server.log"; then echo "The server logged the lines above."; exit 1; fi
echo "== Nothing was lost"
