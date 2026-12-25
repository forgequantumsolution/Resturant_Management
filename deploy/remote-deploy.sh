#!/usr/bin/env bash
# Runs on the VPS (piped over SSH by the GitHub Actions deploy job).
# Unpacks the release uploaded to /var/www/rms/incoming and reloads PM2.
set -euo pipefail

APP_DIR=/var/www/rms
INCOMING="$APP_DIR/incoming"

[ -f "$APP_DIR/server/.env" ] || { echo "Missing $APP_DIR/server/.env (see DEPLOY.md)"; exit 1; }
[ -f "$INCOMING/api.tar.gz" ] && [ -f "$INCOMING/web.tar.gz" ] || { echo "Release archives not found in $INCOMING"; exit 1; }

echo "==> API"
# .env and uploads/ stay in place; only the compiled code is replaced.
rm -rf "$APP_DIR/server/dist"
tar -xzf "$INCOMING/api.tar.gz" -C "$APP_DIR/server"
(cd "$APP_DIR/server" && npm ci --omit=dev --no-audit --no-fund)

echo "==> Web"
rm -rf "$APP_DIR/web.new"
mkdir -p "$APP_DIR/web.new"
tar -xzf "$INCOMING/web.tar.gz" -C "$APP_DIR/web.new"
rm -rf "$APP_DIR/web.old"
[ -d "$APP_DIR/web" ] && mv "$APP_DIR/web" "$APP_DIR/web.old"
mv "$APP_DIR/web.new" "$APP_DIR/web"

echo "==> PM2"
cp "$INCOMING/ecosystem.config.js" "$APP_DIR/ecosystem.config.js"
pm2 startOrReload "$APP_DIR/ecosystem.config.js" --update-env
pm2 save

echo "==> Health check"
for i in $(seq 1 30); do
  if curl -fsS -o /dev/null http://127.0.0.1:5100/health && curl -fsS -o /dev/null http://127.0.0.1:3100/login; then
    echo "API and web are responding"
    rm -rf "$APP_DIR/web.old" "$INCOMING"/*.tar.gz
    exit 0
  fi
  sleep 2
done

echo "Health check failed. Recent logs:"
pm2 logs --nostream --lines 40 || true
exit 1
