#!/bin/sh
# Nightly logical DB dump + MinIO data archive with local retention.
# Offsite copy/encryption is expected from the host (restic/rclone/scp) — see docs/RUNBOOK.md.
set -eu

: "${PGHOST:?PGHOST is required}"
: "${PGUSER:?PGUSER is required}"
: "${PGDATABASE:?PGDATABASE is required}"
: "${BACKUP_DIR:?BACKUP_DIR is required}"

RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"

echo "[backup] dumping database to $BACKUP_DIR/db-$STAMP.dump"
pg_dump -Fc -h "$PGHOST" -U "$PGUSER" -d "$PGDATABASE" -f "$BACKUP_DIR/db-$STAMP.dump"

if [ -d /minio-data ]; then
  echo "[backup] archiving media volume to $BACKUP_DIR/minio-$STAMP.tar.gz"
  tar -czf "$BACKUP_DIR/minio-$STAMP.tar.gz" -C /minio-data .
fi

find "$BACKUP_DIR" -type f -name 'db-*.dump' -mtime +"$RETENTION_DAYS" -delete
find "$BACKUP_DIR" -type f -name 'minio-*.tar.gz' -mtime +"$RETENTION_DAYS" -delete
echo "[backup] done: $(ls -1 "$BACKUP_DIR" | wc -l) files retained"
