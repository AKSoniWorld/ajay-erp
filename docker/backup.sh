#!/bin/sh
# Ajay ERP backup: dumps the database and the uploaded photos, CHECKS what it wrote, and only then tidies old backups.
#
#   sh backup.sh          run forever: one backup every BACKUP_INTERVAL_SECONDS (default 24 h); after a failure try again in BACKUP_RETRY_SECONDS (15 min)
#   sh backup.sh --once   one backup, exit 0 if it is good, non-zero if not (used by the tests and for a manual run)
#
# What makes it safe (the old script had none of this):
#   * a failed or empty dump is never kept and NEVER triggers clean-up, so a broken database login can no longer delete your good backups;
#   * every dump is checked (not empty, right file format; the photos archive can be listed) before it is moved into place;
#   * the newest BACKUP_MIN_KEEP backup sets are never deleted, whatever their age;
#   * optional encryption (BACKUP_PASSPHRASE) and an optional copy to another place (BACKUP_OFFSITE_CMD);
#   * status.json says when it last worked and what went wrong; the app shows it to the admin and warns when it is stale.
set -u

BACKUP_DIR=${BACKUP_DIR:-/backups}
UPLOADS_DIR=${UPLOADS_DIR:-/uploads}
MONGO_URI=${MONGO_URI:-mongodb://mongo:27017/ajay?replicaSet=rs0}
KEEP_DAYS=${BACKUP_KEEP_DAYS:-14}
MIN_KEEP=${BACKUP_MIN_KEEP:-3}
INTERVAL=${BACKUP_INTERVAL_SECONDS:-86400}
RETRY=${BACKUP_RETRY_SECONDS:-900}
STATUS="$BACKUP_DIR/status.json"
LAST_OK="$BACKUP_DIR/.last_success"          # "<iso time>|<db file>|<db bytes>|<uploads file>|<uploads bytes>"
OFFSITE_STATE="$BACKUP_DIR/.offsite"         # "<ok time or empty>|<last error or empty>"

now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
esc() { printf '%s' "$1" | tr '\n\r\t' '   ' | sed 's/\\/\\\\/g; s/"/\\"/g'; }
size_of() { wc -c < "$1" 2>/dev/null | tr -d ' ' || echo 0; }

write_status() {   # $1 = ok|failed   $2 = error text
  attempt=$(now)
  ok_at=; db=; dbb=0; up=; upb=0
  if [ -f "$LAST_OK" ]; then IFS='|' read -r ok_at db dbb up upb < "$LAST_OK"; fi
  off_ok=; off_err=
  [ -f "$OFFSITE_STATE" ] && IFS='|' read -r off_ok off_err < "$OFFSITE_STATE"
  sets=$(ls -1 "$BACKUP_DIR"/ajay-*.gz* 2>/dev/null | wc -l | tr -d ' ')
  total=0; for f in "$BACKUP_DIR"/ajay-*.gz* "$BACKUP_DIR"/uploads-*.tgz*; do [ -f "$f" ] && total=$((total + $(size_of "$f"))); done
  enc=false; [ -n "${BACKUP_PASSPHRASE:-}" ] && enc=true
  off=false; [ -n "${BACKUP_OFFSITE_CMD:-}" ] && off=true
  tmp="$STATUS.tmp"
  cat > "$tmp" <<JSON
{"status":"$1","lastAttemptAt":"$attempt","lastSuccessAt":"$ok_at","lastError":"$(esc "$2")","lastDb":{"file":"$(esc "$db")","bytes":${dbb:-0}},"lastUploads":{"file":"$(esc "$up")","bytes":${upb:-0}},"encrypted":$enc,"keepDays":$KEEP_DAYS,"minKeep":$MIN_KEEP,"sets":${sets:-0},"totalBytes":$total,"offsite":{"configured":$off,"lastOkAt":"$off_ok","lastError":"$(esc "$off_err")"}}
JSON
  mv "$tmp" "$STATUS"
}

fail() { echo "[backup] FAILED: $1" >&2; [ -n "${work:-}" ] && rm -rf "$work"; write_status failed "$1"; return 1; }

# `mongodump --archive --gzip` packs the whole archive. It must unpack completely (a cut file does not), and what comes out starts with the bytes 6d e2 99 81
valid_dump() { [ -s "$1" ] && gzip -t < "$1" 2>/dev/null && [ "$(gzip -dc < "$1" 2>/dev/null | od -An -tx1 -N4 | tr -d ' \n')" = "6de29981" ]; }

encrypt() {   # $1 in  $2 out
  command -v openssl >/dev/null 2>&1 || return 1
  openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE -in "$1" -out "$2"
}

tidy() {   # only called after a GOOD backup: drop old sets, but always keep the newest MIN_KEEP
  ls -1t "$BACKUP_DIR"/ajay-*.gz* 2>/dev/null | tail -n +$((MIN_KEEP + 1)) | while read -r f; do
    [ -n "$(find "$f" -mtime +"$KEEP_DAYS" 2>/dev/null)" ] || continue
    base=${f##*/ajay-}; stamp=${base%%.*}
    rm -f "$BACKUP_DIR"/ajay-"$stamp".gz* "$BACKUP_DIR"/uploads-"$stamp".tgz*
  done
}

run_once() {
  mkdir -p "$BACKUP_DIR" || { echo "[backup] cannot create $BACKUP_DIR" >&2; return 1; }
  find "$BACKUP_DIR" -maxdepth 1 -name '.work-*' -mmin +720 -exec rm -rf {} + 2>/dev/null          # left behind when the server was switched off in the middle of a backup
  stamp=$(date +%F-%H%M%S); work="$BACKUP_DIR/.work-$stamp"; mkdir -p "$work" || return 1
  echo "[backup] $(now) starting"

  mongodump --uri="$MONGO_URI" --archive="$work/db.gz" --gzip >"$work/dump.log" 2>&1 || { fail "mongodump failed: $(tail -c 300 "$work/dump.log")"; return 1; }
  valid_dump "$work/db.gz" || { fail "the database dump is empty or not a valid archive"; return 1; }

  [ -d "$UPLOADS_DIR" ] || { fail "photos folder $UPLOADS_DIR not found"; return 1; }
  tar czf "$work/uploads.tgz" -C "$UPLOADS_DIR" . >"$work/tar.log" 2>&1 || { fail "photo archive failed: $(tail -c 200 "$work/tar.log")"; return 1; }
  tar tzf "$work/uploads.tgz" >/dev/null 2>&1 || { fail "the photo archive cannot be read back"; return 1; }

  dbname="ajay-$stamp.gz"; upname="uploads-$stamp.tgz"
  if [ -n "${BACKUP_PASSPHRASE:-}" ]; then
    encrypt "$work/db.gz" "$work/db.gz.enc" && encrypt "$work/uploads.tgz" "$work/uploads.tgz.enc" || { fail "encryption failed (is openssl installed?)"; return 1; }
    mv "$work/db.gz.enc" "$work/db.gz"; mv "$work/uploads.tgz.enc" "$work/uploads.tgz"; dbname="$dbname.enc"; upname="$upname.enc"
  fi
  dbb=$(size_of "$work/db.gz"); upb=$(size_of "$work/uploads.tgz")
  mv "$work/db.gz" "$BACKUP_DIR/$dbname" && mv "$work/uploads.tgz" "$BACKUP_DIR/$upname" || { fail "could not move the backup into place"; return 1; }
  rm -rf "$work"; work=

  printf '%s|%s|%s|%s|%s\n' "$(now)" "$dbname" "$dbb" "$upname" "$upb" > "$LAST_OK"
  tidy

  if [ -n "${BACKUP_OFFSITE_CMD:-}" ]; then      # e.g. rclone copy /backups remote:ajay — a problem here is reported, it does not undo the local backup
    if BACKUP_NEW_DB="$BACKUP_DIR/$dbname" BACKUP_NEW_UPLOADS="$BACKUP_DIR/$upname" sh -c "$BACKUP_OFFSITE_CMD" >"$BACKUP_DIR/.offsite.log" 2>&1; then printf '%s|\n' "$(now)" > "$OFFSITE_STATE"
    else printf '|%s\n' "$(tail -c 200 "$BACKUP_DIR/.offsite.log" | tr '\n|' '  ')" > "$OFFSITE_STATE"; echo "[backup] copy to the other place failed (the local backup is fine)" >&2; fi
  fi
  write_status ok ""
  echo "[backup] $(now) done: $dbname ($dbb bytes), $upname ($upb bytes)"
}

if [ "${1:-}" = "--once" ]; then run_once; exit $?; fi
while true; do
  if run_once; then sleep "$INTERVAL"; else sleep "$RETRY"; fi
done
