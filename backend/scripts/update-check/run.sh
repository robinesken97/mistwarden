#!/bin/bash
# Added for Mistwarden on 2027-01-02.
# The update check: fills an instance of an older version through its own API, runs this checkout's migrations on it, and
# compares every row before and after; then starts this checkout's server on it, reads everything as every user, and compares again.
# Last, the older version's backup is restored on an empty server of this checkout, and that one's own backup on another.
#
#   PGSERVER=postgresql://user:password@localhost:55500 backend/scripts/update-check/run.sh [v2.0.0]
#
# PGSERVER is a throw-away PostgreSQL server: the databases update_*_test on it are dropped and made anew. Needs psql, pg_dump of
# the server's version or later, and this checkout's packages; the older one is checked out and installed in a folder under TMPDIR.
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
OLD_BACKUP="$WORK/old/backups/$(node "$HERE/backup.mjs" http://localhost:4170 make)"
stop

echo "== The migrations of this checkout"
fresh update_new_test update_old_test
(cd "$BACKEND" && DATABASE_URL="$PGSERVER/update_new_test" npx prisma migrate deploy) | tail -1
fresh update_migrated_test update_new_test
node "$HERE/compare.mjs" "$PGSERVER/update_old_test" "$PGSERVER/update_new_test" migrations

# The two halves that are left share nothing but the migrated database, and run side by side.
read_back() {
echo "== This checkout's server, started and read"
mkdir -p "$WORK/new" && cp -r "$WORK/old/uploads" "$WORK/new/"
serve "$BACKEND" update_new_test 4180 "$WORK/new"
node "$HERE/compare.mjs" "$PGSERVER/update_migrated_test" "$PGSERVER/update_new_test"
DATABASE_URL="$PGSERVER/update_new_test" node "$HERE/read.mjs" http://localhost:4180 "$WORK/state.json"
node "$HERE/compare.mjs" "$PGSERVER/update_migrated_test" "$PGSERVER/update_new_test" reading
if grep -E '^(.{0,40})?(error|warn)' "$WORK/new/server.log"; then echo "The server logged the lines above."; exit 1; fi
}

# restored <backup> <what it is> <database to compare with> <folder of its files> <number of the server>
restored() {
  echo "== $2, restored on an empty server"
  fresh "update_restored$5_test" update_empty_test
  serve "$BACKEND" "update_restored$5_test" "$((4180 + $5))" "$WORK/restored$5"
  node "$HERE/backup.mjs" "http://localhost:$((4180 + $5))" restore "$1"
  node "$HERE/compare.mjs" "$PGSERVER/$3" "$PGSERVER/update_restored$5_test" restoring | grep -v '^  new '
  # Files alone: a backup holds no empty folder.
  diff <(cd "$4" && find . -type f ! -path './cache/*' | sort | xargs sha256sum) <(cd "$WORK/restored$5/uploads" && find . -type f ! -path './cache/*' | sort | xargs sha256sum)
}
back_up_and_restore() {
fresh update_empty_test
(cd "$BACKEND" && DATABASE_URL="$PGSERVER/update_empty_test" npx prisma migrate deploy) | tail -1
restored "$OLD_BACKUP" "The backup of $VERSION" update_migrated_test "$WORK/old/uploads" 1
NEW_BACKUP="$WORK/restored1/backups/$(node "$HERE/backup.mjs" http://localhost:4181 make)"
restored "$NEW_BACKUP" "This checkout's own backup" update_restored1_test "$WORK/restored1/uploads" 2
}
half() { trap 'for pid in ${PIDS[@]+"${PIDS[@]}"}; do kill "$pid" 2>/dev/null || true; done' EXIT; PIDS=(); "$@"; }
(half back_up_and_restore) > "$WORK/restore.log" 2>&1 & RESTORING=$!
READ=0; (half read_back) || READ=$?
RESTORED=0; wait "$RESTORING" || RESTORED=$?
cat "$WORK/restore.log"
if [ "$READ" -ne 0 ] || [ "$RESTORED" -ne 0 ]; then echo "== Something differs, see above"; exit 1; fi
echo "== Nothing was lost"
