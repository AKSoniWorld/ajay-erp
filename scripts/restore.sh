#!/bin/sh
# Restore a backup made by docker/backup.sh.
#   scripts/restore.sh backups/ajay-2026-12-01-030000.gz [backups/uploads-2026-12-01-030000.tgz]
# Encrypted files (.enc) need BACKUP_PASSPHRASE. This REPLACES the current database, so it asks you to type RESTORE (or pass --yes).
set -eu
YES=; [ "${1:-}" = "--yes" ] && { YES=1; shift; }
DB=${1:-}; UP=${2:-}
[ -n "$DB" ] && [ -f "$DB" ] || { echo "usage: $0 [--yes] <database backup file> [photos backup file]" >&2; exit 2; }
COMPOSE=${COMPOSE:-docker compose -f docker-compose.prod.yml}
plain() {   # print a backup file as plain data, decrypting if needed
  case "$1" in
    *.enc) [ -n "${BACKUP_PASSPHRASE:-}" ] || { echo "BACKUP_PASSPHRASE is needed for $1" >&2; exit 3; }
           openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in "$1" ;;
    *) cat "$1" ;;
  esac
}
# Open and CHECK the backup first. Nothing in the running system is touched until it is known to be a good database dump
# (a wrong passphrase or a damaged file must never reach `mongorestore --drop`).
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT
plain "$DB" > "$WORK/db" || { echo "Could not open $DB (wrong passphrase?). Nothing was changed." >&2; exit 3; }
gzip -t < "$WORK/db" 2>/dev/null && [ "$(gzip -dc < "$WORK/db" 2>/dev/null | od -An -tx1 -N4 | tr -d ' \n')" = "6de29981" ] || { echo "$DB is not a valid database backup (or the passphrase is wrong). Nothing was changed." >&2; exit 3; }
if [ -n "$UP" ]; then
  [ -f "$UP" ] || { echo "photos backup not found: $UP" >&2; exit 2; }
  plain "$UP" > "$WORK/up" || { echo "Could not open $UP. Nothing was changed." >&2; exit 3; }
  tar tzf "$WORK/up" >/dev/null 2>&1 || { echo "$UP is not a valid photos backup. Nothing was changed." >&2; exit 3; }
fi
if [ -z "$YES" ]; then
  echo "This will REPLACE the current database with $DB."; printf 'Type RESTORE to continue: '; read -r answer
  [ "$answer" = "RESTORE" ] || { echo "Cancelled."; exit 1; }
fi
$COMPOSE exec -T mongo mongorestore --archive --gzip --drop < "$WORK/db"
if [ -n "$UP" ]; then $COMPOSE exec -T api sh -c 'tar xzf - -C /data/uploads' < "$WORK/up"; fi
$COMPOSE restart api
echo "Restore finished. Log in and check the latest bills."
