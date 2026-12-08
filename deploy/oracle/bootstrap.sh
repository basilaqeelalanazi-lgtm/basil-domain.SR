#!/usr/bin/env bash
# نشر SRACO على Oracle Cloud Always Free (Ubuntu 24.04) بأمر واحد.
#
# الاستخدام (من داخل الخادم عبر SSH أو Cloud Shell):
#   sudo bash bootstrap.sh <domain> <admin-password> [duckdns-token]
#
# أمثلة:
#   sudo bash bootstrap.sh sraco.duckdns.org 'StrongPass!2026' 1234abcd-....
#   sudo bash bootstrap.sh maintenance.example.com 'StrongPass!2026'
#
# ملاحظات:
# - إذا كان النطاق duckdns.org يجب تمرير التوكن لتحديث IP تلقائياً.
# - يجب فتح المنفذين 80 و443 في OCI Security List يدوياً (خطوة واحدة في لوحة Oracle).
# - ADMIN_PASSWORD يُستخدم فقط عند أول تشغيل (إنشاء حساب admin) ثم يمكن تغييره من التطبيق.
set -euo pipefail

DOMAIN="${1:-}"
ADMIN_PASSWORD="${2:-}"
DUCKDNS_TOKEN="${3:-}"
REPO_URL="${REPO_URL:-https://github.com/basilaqeelalanazi-lgtm/basil-domain.SR.git}"
APP_DIR=/opt/sraco/app
DATA_DIR=/opt/sraco/data
BACKUP_DIR=/opt/sraco/backups
ENV_FILE=/etc/sraco.env
SERVICE_NAME=sraco

if [[ $EUID -ne 0 ]]; then
  echo "شغّل السكربت بصلاحية root: sudo bash $0 ..." >&2
  exit 1
fi
if [[ -z "$DOMAIN" || -z "$ADMIN_PASSWORD" ]]; then
  echo "الاستخدام: sudo bash $0 <domain> <admin-password> [duckdns-token]" >&2
  exit 1
fi
if [[ "$ADMIN_PASSWORD" == "Admin@12345" ]]; then
  echo "اختر كلمة مرور مختلفة عن الافتراضية." >&2
  exit 1
fi

echo "==> [1/8] تحديث النظام وتثبيت المتطلبات"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y git curl ca-certificates gnupg apt-transport-https debian-keyring debian-archive-keyring

echo "==> [2/8] تثبيت Node.js 24"
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v)" != v24* ]]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi
NODE_BIN="$(command -v node)"

echo "==> [3/8] تجهيز المستخدم والمجلدات"
id -u sraco >/dev/null 2>&1 || useradd --system --home /opt/sraco --shell /usr/sbin/nologin sraco
mkdir -p "$DATA_DIR" "$BACKUP_DIR" /opt/sraco
chown -R sraco:sraco /opt/sraco
if [[ -d "$APP_DIR/.git" ]]; then
  sudo -u sraco git -C "$APP_DIR" pull --ff-only
else
  sudo -u sraco git clone "$REPO_URL" "$APP_DIR"
fi

echo "==> [4/8] كتابة ملف البيئة"
esc() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/\$/\\$/g' -e 's/`/\\`/g'; }
cat > "$ENV_FILE" <<EOF
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
DATA_DIR=$DATA_DIR
TRUST_PROXY=1
ADMIN_PASSWORD="$(esc "$ADMIN_PASSWORD")"
EOF
chmod 600 "$ENV_FILE"

echo "==> [5/8] إنشاء خدمة systemd"
cat > "/etc/systemd/system/${SERVICE_NAME}.service" <<EOF
[Unit]
Description=SRACO Maintenance System
After=network.target

[Service]
Type=simple
User=sraco
WorkingDirectory=$APP_DIR
EnvironmentFile=$ENV_FILE
ExecStart=$NODE_BIN server/index.js
Restart=always
RestartSec=3
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable "$SERVICE_NAME"
systemctl restart "$SERVICE_NAME"

echo "==> [6/8] تثبيت Caddy وضبط HTTPS تلقائي"
if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi
cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000
}
EOF
systemctl enable caddy
systemctl restart caddy

echo "==> [7/8] فتح المنافذ في جدار الخادم"
iptables -C INPUT -p tcp --dport 80 -j ACCEPT 2>/dev/null || iptables -I INPUT -p tcp --dport 80 -j ACCEPT
iptables -C INPUT -p tcp --dport 443 -j ACCEPT 2>/dev/null || iptables -I INPUT -p tcp --dport 443 -j ACCEPT
mkdir -p /etc/iptables
iptables-save > /etc/iptables/rules.v4
apt-get install -y iptables-persistent

if [[ -n "$DUCKDNS_TOKEN" ]]; then
  SUB="${DOMAIN%.duckdns.org}"
  curl -fsS "https://www.duckdns.org/update?domains=${SUB}&token=${DUCKDNS_TOKEN}&ip=" >/dev/null || true
  cat > /etc/cron.d/duckdns-sraco <<EOF
*/5 * * * * root curl -fsS "https://www.duckdns.org/update?domains=${SUB}&token=${DUCKDNS_TOKEN}&ip=" >/dev/null 2>&1
EOF
fi

cat > /etc/cron.d/sraco-backup <<EOF
30 2 * * * root cd $APP_DIR && DATA_DIR=$DATA_DIR $NODE_BIN scripts/backup.js $BACKUP_DIR >/var/log/sraco-backup.log 2>&1 && find $BACKUP_DIR -name 'sraco-*.db' -mtime +30 -delete
EOF

echo "==> [8/8] التحقق من التشغيل"
OK=0
for _ in $(seq 1 20); do
  if curl -fsS http://127.0.0.1:3000/api/health >/dev/null 2>&1; then OK=1; break; fi
  sleep 1
done

echo
if [[ $OK -eq 1 ]]; then
  echo "تم النشر بنجاح."
else
  echo "الخدمة لم تستجب بعد — راجع السجل: journalctl -u $SERVICE_NAME -n 50 --no-pager" >&2
fi
echo "الرابط: https://$DOMAIN"
echo "اسم المستخدم: admin"
echo "كلمة المرور: التي أدخلتها الآن (سيُطلب تغييرها)."
echo
echo "مهم (مرة واحدة): افتح OCI Console → الشبكة → Security List للسيرفر وأضف Ingress:"
echo "  TCP 80 من 0.0.0.0/0 و TCP 443 من 0.0.0.0/0 — بدونها لن يعمل HTTPS."
echo "النسخ الاحتياطي اليومي: $BACKUP_DIR (احتفاظ 30 يوماً)."
