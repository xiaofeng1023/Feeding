#!/usr/bin/env bash
# 每日 SQLite 在线一致性备份（WAL 安全，使用 VACUUM INTO）
# - 本地保留最近 7 天（backups/feeding-YYYY-MM-DD.db.gz）
# - 每月 1 号（或传入 --force-gcs）额外上传当天一份到 Google Cloud Storage
set -euo pipefail

APP_DIR="$HOME/feeding-server"
DB_FILE="$APP_DIR/data/feeding.db"
BACKUP_DIR="$APP_DIR/backups"
GCS_BUCKET="gs://YOUR_GCS_BACKUP_BUCKET"
KEY_FILE="$APP_DIR/.gcs-backup-key.json"
KEEP_DAYS=7

mkdir -p "$BACKUP_DIR"

if [ "${1:-}" = "--install-cron" ]; then
  chmod 600 "$KEY_FILE" 2>/dev/null || true
  chmod +x "$APP_DIR/scripts/backup-db.sh"
  CRON_LINE="30 19 * * * /bin/bash $APP_DIR/scripts/backup-db.sh >> $BACKUP_DIR/backup.log 2>&1"
  (crontab -l 2>/dev/null | grep -v "feeding-server/scripts/backup-db.sh" || true; echo "$CRON_LINE") | crontab -
  echo "Installed crontab:"
  crontab -l
fi

TODAY=$(TZ=Asia/Shanghai date +%Y-%m-%d)
DAY_OF_MONTH=$(TZ=Asia/Shanghai date +%d)
TMP_DB="$BACKUP_DIR/.tmp-feeding-${TODAY}.db"
OUT_GZ="$BACKUP_DIR/feeding-${TODAY}.db.gz"

# 1. 使用 SQLite VACUUM INTO 生成事务一致的独立备份文件（合并 WAL，零锁表停机）
rm -f "$TMP_DB"
node - "$DB_FILE" "$TMP_DB" <<'NODE_EOF'
const { DatabaseSync } = require("node:sqlite");
const src = process.argv[2];
const dst = process.argv[3];
const db = new DatabaseSync(src);
db.exec("VACUUM INTO '" + dst.replace(/'/g, "''") + "'");
db.close();
NODE_EOF

gzip -9 -c "$TMP_DB" > "${OUT_GZ}.tmp"
mv -f "${OUT_GZ}.tmp" "$OUT_GZ"
rm -f "$TMP_DB"

SIZE=$(du -h "$OUT_GZ" | cut -f1)
echo "[$(TZ=Asia/Shanghai date '+%F %T')] Local backup OK: $OUT_GZ ($SIZE)"

# 2. 本地仅保留最近 7 天的每日备份
cd "$BACKUP_DIR"
ls -1t feeding-*.db.gz 2>/dev/null | tail -n +$((KEEP_DAYS + 1)) | xargs -r rm -f
LOCAL_COUNT=$(ls -1 feeding-*.db.gz 2>/dev/null | wc -l)
echo "[$(TZ=Asia/Shanghai date '+%F %T')] Local backups retained: $LOCAL_COUNT (max $KEEP_DAYS)"

# 3. 每月 1 号（或手动 --force-gcs / --install-cron）上传当天一份到 Google Cloud Storage
FORCE_GCS="${1:-}"
if [ "$DAY_OF_MONTH" = "01" ] || [ "$FORCE_GCS" = "--force-gcs" ] || [ "$FORCE_GCS" = "--install-cron" ]; then
  if [ -f "$KEY_FILE" ]; then
    CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE="$KEY_FILE" \
      gcloud storage cp "$OUT_GZ" "${GCS_BUCKET}/monthly/feeding-${TODAY}.db.gz" --quiet
  else
    gcloud storage cp "$OUT_GZ" "${GCS_BUCKET}/monthly/feeding-${TODAY}.db.gz" --quiet
  fi
  echo "[$(TZ=Asia/Shanghai date '+%F %T')] Monthly GCS backup OK: ${GCS_BUCKET}/monthly/feeding-${TODAY}.db.gz"
fi
