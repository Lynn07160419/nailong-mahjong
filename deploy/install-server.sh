#!/usr/bin/env bash
set -euo pipefail
release=/var/www/nailong-mahjong/releases/20261116-v2
backup=/var/backups/nailong-mahjong-initial-20261116-v2
config=/etc/nginx/conf.d/pku-classrooms-https.conf
unit=/etc/systemd/system/nailong-mahjong.service
snippet=/etc/nginx/snippets/nailong-mahjong.conf
if test -e "$unit" || test -e "$snippet" || test -e /var/www/nailong-mahjong/current; then
  printf '%s\n' 'Existing Mahjong deployment found; review before replacing.' >&2
  exit 1
fi
if ss -ltnH | awk '{print $4}' | grep -q ':8803$'; then
  printf '%s\n' 'Port 8803 is occupied.' >&2
  exit 1
fi
mkdir -p "$backup"
chmod 700 "$backup"
cp -a "$config" "$backup/pku-classrooms-https.before.conf"
systemctl show info-hub pku-classrooms personal-vocabulary-learning group-chronicle lynn-portfolio shixian-sync --no-pager -p Id -p MainPID -p ActiveState > "$backup/other-services.before.txt"
sha256sum /etc/nginx/sites-available/info-hub /etc/nginx/snippets/dining-path.conf /etc/nginx/snippets/shixian.conf /etc/nginx/conf.d/vocabulary.conf /etc/nginx/conf.d/group-chronicle.conf /etc/nginx/conf.d/shixian-port-8443.conf > "$backup/other-nginx.before.sha256"
getent group nailong-mahjong >/dev/null || groupadd --system nailong-mahjong
id nailong-mahjong >/dev/null 2>&1 || useradd --system --gid nailong-mahjong --home-dir /var/lib/nailong-mahjong --shell /usr/sbin/nologin nailong-mahjong
install -d -m 700 -o nailong-mahjong -g nailong-mahjong /var/lib/nailong-mahjong
chmod -R a+rX "$release"
runuser -u nailong-mahjong -- bash -c 'cd /var/www/nailong-mahjong/releases/20261116-v2 && npm test && npm run check'
ln -s "$release" /var/www/nailong-mahjong/current
install -m 644 "$release/deploy/nailong-mahjong.service" "$unit"
systemctl daemon-reload
systemctl enable --now nailong-mahjong
for attempt in 1 2 3 4 5; do
  if curl --fail --silent http://127.0.0.1:8803/mahjong/api/health; then break; fi
  sleep 1
done
curl --fail --silent http://127.0.0.1:8803/mahjong/api/health
install -m 644 "$release/deploy/nginx-mahjong.conf" "$snippet"
python3 - <<'PY'
from pathlib import Path
p=Path('/etc/nginx/conf.d/pku-classrooms-https.conf')
s=p.read_text()
needle='server {'
assert s.count(needle)==1
assert '/etc/nginx/snippets/nailong-mahjong.conf' not in s
p.write_text(s.replace(needle,needle+'\n    include /etc/nginx/snippets/nailong-mahjong.conf;',1))
PY
if ! nginx -t; then
  cp -a "$backup/pku-classrooms-https.before.conf" "$config"
  systemctl stop nailong-mahjong
  exit 1
fi
systemctl reload nginx
systemctl is-active nailong-mahjong
sha256sum -c "$backup/other-nginx.before.sha256"
systemctl show info-hub pku-classrooms personal-vocabulary-learning group-chronicle lynn-portfolio shixian-sync --no-pager -p Id -p MainPID -p ActiveState > "$backup/other-services.after.txt"
diff -u "$backup/other-services.before.txt" "$backup/other-services.after.txt"
printf '\nDeployment: https://39.96.206.228/mahjong/\nBackup: %s\n' "$backup"
