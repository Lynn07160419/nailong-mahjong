#!/usr/bin/env bash
# One-time conversion of the prepared 8444 listener to HTTP, plus the portrait copy edit.
set -euo pipefail
stage=/tmp/nailong-mahjong-port-8444-http
release=/var/www/nailong-mahjong/releases/20261117-v2.3
config=/etc/nginx/conf.d/nailong-mahjong-port-8444.conf
backup=/var/backups/nailong-mahjong-port-8444-http-20261117
test "$(readlink -f /var/www/nailong-mahjong/current)" = "$release"
test ! -e "$backup"
printf '%s\n' \
  "8979622ae77fcaa77d89084a82f5915ff3c3c73c2bf6c599d4e73c86218bfd77  $config" \
  "fd491c909c63031e55a6fab50d7fe333e5cffef9eba029608d6a2f476fc0b9ed  $release/game/orientation.js" | sha256sum -c -
nginx -t
install -d -m 700 "$backup"
cp -a "$config" "$backup/listener.before.conf"
cp -a "$release/game/orientation.js" "$backup/orientation.before.js"
systemctl show info-hub pku-classrooms personal-vocabulary-learning group-chronicle lynn-portfolio shixian-sync nailong-mahjong --no-pager -p Id -p MainPID -p ActiveState > "$backup/services.before.txt"
rollback(){
    cp -a "$backup/listener.before.conf" "$config"
    cp -a "$backup/orientation.before.js" "$release/game/orientation.js"
    nginx -t && systemctl reload nginx
}
trap rollback ERR
install -m 644 "$stage/nginx-mahjong-port-8444.conf" "$config"
install -m 644 -o nailong-mahjong -g nailong-mahjong "$stage/orientation.js" "$release/game/orientation.js.next"
mv "$release/game/orientation.js.next" "$release/game/orientation.js"
nginx -t
systemctl reload nginx
healthy=0
for attempt in 1 2 3 4 5; do
    if curl --fail --silent --show-error -H 'Host: 39.96.206.228:8444' http://127.0.0.1:8444/api/health | python3 -c 'import json,sys; assert json.load(sys.stdin)=={"ok":True,"version":"2.3.0"}' 2>/dev/null; then
        healthy=1
        break
    fi
    sleep 1
done
test "$healthy" = 1
sha256sum -c /var/backups/nailong-mahjong-port-8444-20261117/nginx.before.sha256
systemctl show info-hub pku-classrooms personal-vocabulary-learning group-chronicle lynn-portfolio shixian-sync nailong-mahjong --no-pager -p Id -p MainPID -p ActiveState > "$backup/services.after.txt"
diff -u "$backup/services.before.txt" "$backup/services.after.txt"
trap - ERR
printf '\n%s\n' 'HTTP 8444 and portrait copy updated; all seven app processes preserved.'
