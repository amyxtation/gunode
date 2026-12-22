#!/usr/bin/env bash
# Gunode PostgreSQL Restore Script (PRD 02 / PRD 05)
# Usage: ./database/scripts/restore.sh database/backups/gunode_YYYYMMDD_HHMMSS.sql.gz

set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <path-to-backup.sql.gz>"
  exit 1
fi

BACKUP_FILE="$1"
CONTAINER_NAME="${POSTGRES_CONTAINER:-gunode-postgres}"
DB_NAME="${POSTGRES_DB:-gunode}"
DB_USER="${POSTGRES_USER:-gunode_app}"

if [[ ! -f "${BACKUP_FILE}" ]]; then
  echo "Error: Backup file '${BACKUP_FILE}' not found."
  exit 1
fi

echo "Restoring '${BACKUP_FILE}' into PostgreSQL database '${DB_NAME}'..."
gunzip -c "${BACKUP_FILE}" | docker exec -i "${CONTAINER_NAME}" psql -v ON_ERROR_STOP=1 -U "${DB_USER}" -d "${DB_NAME}"
echo "Restore completed successfully."
