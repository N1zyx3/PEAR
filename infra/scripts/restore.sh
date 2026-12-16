#!/bin/sh
# Restores a dump and (optionally) the media archive produced by backup.sh.
# Usage (inside the backup container or with matching env/tools):
#   CONFIRM=restore /scripts/restore.sh /backups/db-<stamp>.dump [/backups/minio-<stamp>.tar.gz]
# Stop web/realtime/worker first. The media restore extracts into /minio-data.
set -eu

if [ "${CONFIRM:-}" != "restore" ]; then
  echo "Refusing to wipe data without CONFIRM=restore" >&2
  exit 1
fi

DUMP="${1:?path to db dump is required}"
MEDIA_ARCHIVE="${2:-}"

: "${PGHOST:?PGHOST is required}"
: "${PGUSER:?PGUSER is required}"
: "${PGDATABASE:?PGDATABASE is required}"

test -f "$DUMP"

echo "[restore] recreating schema in $PGDATABASE"
psql -h "$PGHOST" -U "$PGUSER" -d "$PGDATABASE" -v ON_ERROR_STOP=1 \
  -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;' >/dev/null

echo "[restore] loading $DUMP"
pg_restore -h "$PGHOST" -U "$PGUSER" -d "$PGDATABASE" --no-owner "$DUMP"

if [ -n "$MEDIA_ARCHIVE" ]; then
  test -f "$MEDIA_ARCHIVE"
  echo "[restore] extracting $MEDIA_ARCHIVE into /minio-data"
  rm -rf /minio-data/*
  tar -xzf "$MEDIA_ARCHIVE" -C /minio-data
fi

echo "[restore] done. Start services and run /api/health smoke check."
