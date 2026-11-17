#!/usr/bin/env bash
set -euo pipefail
config=/etc/nginx/conf.d/nailong-mahjong-port-8444.conf
backup=/var/backups/nailong-mahjong-port-8444-20261117
source_config=/tmp/nginx-mahjong-port-8444.conf
test ! -e "$config"
test ! -e "$backup"
test -f "$source_config"
if ss -ltnH | awk '{print $4}' | grep -Eq ':8444$'; then
    printf '%s\n' 'Port 8444 is already occupied.' >&2
    exit 1
fi
nginx -t
install -d -m 700 "$backup"
cp -a /etc/nginx/conf.d/pku-classrooms-https.conf /etc/nginx/snippets/nailong-mahjong.conf "$backup/"
cp -a /var/lib/nailong-mahjong/rooms.json "$backup/rooms.before.json"
sha256sum /etc/nginx/conf.d/*.conf /etc/nginx/snippets/nailong-mahjong.conf > "$backup/nginx.before.sha256"
systemctl show info-hub pku-classrooms personal-vocabulary-learning group-chronicle lynn-portfolio shixian-sync nailong-mahjong --no-pager -p Id -p MainPID -p ActiveState > "$backup/services.before.txt"
rollback(){
    rm -f "$config"
    nginx -t && systemctl reload nginx
}
trap rollback ERR
install -m 644 "$source_config" "$config"
nginx -t
systemctl reload nginx
curl --fail --silent --show-error --retry 3 --retry-connrefused --retry-delay 1 -H 'Host: 39.96.206.228:8444' http://127.0.0.1:8444/api/health
sha256sum -c "$backup/nginx.before.sha256"
systemctl show info-hub pku-classrooms personal-vocabulary-learning group-chronicle lynn-portfolio shixian-sync nailong-mahjong --no-pager -p Id -p MainPID -p ActiveState > "$backup/services.after.txt"
diff -u "$backup/services.before.txt" "$backup/services.after.txt"
trap - ERR
printf '\n%s\n' 'Dedicated HTTP listener installed; all seven app processes preserved.'
