#!/usr/bin/env bash
set -euo pipefail

export DEBIAN_FRONTEND=noninteractive
APP_DIR="$HOME/feeding-server"
mkdir -p "$APP_DIR/data" "$APP_DIR/migration"

echo "=== 1. Installing Node.js 22 & Caddy ==="
sudo apt-get update -y
sudo apt-get install -y ca-certificates curl gnupg caddy
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
echo "Node: $(node -v), npm: $(npm -v), caddy: $(caddy version)"

echo "=== 2. Installing npm dependencies ==="
cd "$APP_DIR"
npm install --omit=dev

echo "=== 3. Preparing .env ==="
if [ ! -f "$APP_DIR/.env" ]; then
  JWT_RAND=$(openssl rand -hex 32)
  cat > "$APP_DIR/.env" <<EOF
PORT=3000
WX_APPID=YOUR_WECHAT_APPID
WX_APPSECRET=REPLACE_WITH_YOUR_WECHAT_APPSECRET
JWT_SECRET=$JWT_RAND
DB_PATH=$APP_DIR/data/feeding.db
DOMAIN=api.your-domain.example.com
EOF
  chmod 600 "$APP_DIR/.env"
fi

echo "=== 4. Importing CloudBase exported data into SQLite ==="
node "$APP_DIR/scripts/import-cloudbase.js" "$APP_DIR/migration"

echo "=== 5. Configuring systemd service ==="
sudo tee /etc/systemd/system/feeding-api.service >/dev/null <<EOF
[Unit]
Description=Xiaoya Baby Growth Feeding API (Node.js + SQLite)
After=network.target

[Service]
Type=simple
User=$USER
WorkingDirectory=$APP_DIR
EnvironmentFile=$APP_DIR/.env
ExecStart=/usr/bin/node $APP_DIR/src/index.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable feeding-api
sudo systemctl restart feeding-api
sleep 2
curl -fsS http://127.0.0.1:3000/health
echo ""

echo "=== 6. Configuring Caddy reverse proxy for api.your-domain.example.com ==="
sudo tee /etc/caddy/Caddyfile >/dev/null <<EOF
api.your-domain.example.com {
    encode gzip
    reverse_proxy 127.0.0.1:3000
}
EOF
sudo systemctl enable caddy
sudo systemctl restart caddy
echo "=== SETUP COMPLETE ==="
