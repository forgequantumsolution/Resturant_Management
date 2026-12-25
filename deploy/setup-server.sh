#!/usr/bin/env bash
# One-time setup of a fresh GoDaddy VPS (Ubuntu/Debian or AlmaLinux/Rocky).
# Run as root:   bash setup-server.sh example.com you@example.com
# Installs Node 22, PM2, Nginx and Certbot, creates the `deploy` user and the
# /var/www/rms layout, and requests an HTTPS certificate for the domain.
set -euo pipefail

DOMAIN="${1:?Usage: setup-server.sh <domain> <email-for-lets-encrypt>}"
EMAIL="${2:?Usage: setup-server.sh <domain> <email-for-lets-encrypt>}"
APP_DIR=/var/www/rms
DEPLOY_USER=deploy
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

[ "$(id -u)" -eq 0 ] || { echo "Run this script as root"; exit 1; }

echo "==> Packages"
if command -v apt-get >/dev/null; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get install -y curl ca-certificates nginx certbot python3-certbot-nginx
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
elif command -v dnf >/dev/null; then
  dnf install -y epel-release
  dnf install -y curl nginx certbot python3-certbot-nginx
  curl -fsSL https://rpm.nodesource.com/setup_22.x | bash -
  dnf install -y nodejs
  # Let Nginx reach the Node processes when SELinux is enforcing
  command -v setsebool >/dev/null && setsebool -P httpd_can_network_connect 1 || true
else
  echo "Unsupported distribution: need apt-get or dnf"; exit 1
fi
npm install -g pm2

echo "==> Deploy user and folders"
id "$DEPLOY_USER" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$DEPLOY_USER"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh"
touch "/home/$DEPLOY_USER/.ssh/authorized_keys"
chown "$DEPLOY_USER:$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh/authorized_keys"
chmod 600 "/home/$DEPLOY_USER/.ssh/authorized_keys"
mkdir -p "$APP_DIR"/{server/uploads,web,incoming}
chown -R "$DEPLOY_USER:$DEPLOY_USER" "$APP_DIR"

echo "==> PM2 on boot"
env PATH="$PATH" pm2 startup systemd -u "$DEPLOY_USER" --hp "/home/$DEPLOY_USER" >/dev/null

echo "==> Nginx"
sed "s/__DOMAIN__/$DOMAIN/g" "$SCRIPT_DIR/nginx.conf" > /etc/nginx/conf.d/rms.conf
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable --now nginx
systemctl reload nginx

echo "==> Firewall"
if command -v ufw >/dev/null; then
  ufw allow OpenSSH >/dev/null; ufw allow 'Nginx Full' >/dev/null
elif command -v firewall-cmd >/dev/null && systemctl is-active --quiet firewalld; then
  firewall-cmd --permanent --add-service=http --add-service=https >/dev/null; firewall-cmd --reload >/dev/null
fi

echo "==> HTTPS certificate"
CERT_DOMAINS=(-d "$DOMAIN")
getent hosts "www.$DOMAIN" >/dev/null && CERT_DOMAINS+=(-d "www.$DOMAIN")
certbot --nginx --non-interactive --agree-tos --redirect -m "$EMAIL" "${CERT_DOMAINS[@]}" \
  || echo "Certbot failed. Point the domain's A record at this server, then run: certbot --nginx -d $DOMAIN"

cat <<EOF

Server is ready. Remaining steps (details in DEPLOY.md):
  1. Add the GitHub Actions public key to /home/$DEPLOY_USER/.ssh/authorized_keys
  2. Create $APP_DIR/server/.env (owner $DEPLOY_USER, mode 600)
  3. Allow this server's public IP in MongoDB Atlas -> Network Access
EOF
