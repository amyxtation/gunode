#!/usr/bin/env bash
# Gunode PostgreSQL Automated Backup Script (PRD 02 / PRD 05)
# Example Ubuntu cron (02:00 daily):
#   0 2 * * * /opt/gunode/database/scripts/backup.sh >> /var/log/gunode-backup.log 2>&1

set -euo pipefail

CONTAINER_NAME="${POSTGRES_CONTAINER:-gunode-postgres}"
DB_NAME="${POSTGRES_DB:-gunode}"
DB_USER="${POSTGRES_USER:-gunode_app}"
BACKUP_DIR="${BACKUP_DIR:-$(cd "$(dirname "$0")/../backups" && pwd)}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
OUT_FILE="${BACKUP_DIR}/gunode_${TIMESTAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"

echo "[$(date -Iseconds)] Starting pg_dump for database '${DB_NAME}'..."
docker exec -t "${CONTAINER_NAME}" pg_dump -U "${DB_USER}" -d "${DB_NAME}" --no-owner --no-privileges \
  | gzip -9 > "${OUT_FILE}"

echo "[$(date -Iseconds)] Backup saved: ${OUT_FILE} ($(du -h "${OUT_FILE}" | cut -f1))"

# Prune backups older than RETENTION_DAYS
find "${BACKUP_DIR}" -type f -name "gunode_*.sql.gz" -mtime +"${RETENTION_DAYS}" -delete
echo "[$(date -Iseconds)] Pruned backups older than ${RETENTION_DAYS} days."
