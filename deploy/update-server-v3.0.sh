#!/usr/bin/env bash
# v3.0: new front end, sound, phone layout, auto-play, emotes. Run as root on the server.
set -euo pipefail
project=/var/www/nailong-mahjong
previous=$project/releases/20261117-v2.5
release=$project/releases/20261117-v3.0
backup=/var/backups/nailong-mahjong-update-20261117-v3.0
archive=/tmp/nailong-mahjong-20261117-v3.0.tgz
others="info-hub pku-classrooms personal-vocabulary-learning group-chronicle lynn-portfolio shixian-sync"
test "$(readlink -f "$project/current")" = "$previous"
test ! -e "$release"
test ! -e "$backup"
test -f "$archive"
install -d -m 700 "$backup"
systemctl show $others --no-pager -p Id -p MainPID -p ActiveState > "$backup/other-services.before.txt"
sha256sum /etc/nginx/conf.d/*.conf /etc/nginx/snippets/nailong-mahjong.conf > "$backup/nginx.before.sha256"
cp -a /etc/systemd/system/nailong-mahjong.service "$backup/"
# v3.0 removes the old stylesheets, so the release is unpacked clean instead of on top of v2.5.
mkdir -p "$release"
tar -xzf "$archive" -C "$release"
# The downloadable asset archive is unchanged; reuse the copy already on the server.
cp -a "$previous/assets/nailong-mahjong-assets.zip" "$release/assets/"
chmod -R a+rX "$release"
cd "$release"
python3 - <<'PY'
import json,hashlib
from pathlib import Path
m=json.loads(Path('deploy/release-manifest.json').read_text())
assert m['version']=='20261117-v3.0'
for file,want in m['files'].items():
 assert hashlib.sha256(Path(file).read_bytes()).hexdigest()==want,file
print('PASS: complete release manifest,',len(m['files']),'files')
PY
chown -R nailong-mahjong:nailong-mahjong "$release"
runuser -u nailong-mahjong -- npm ci --omit=dev --ignore-scripts --no-audit --no-fund --cache "$release/.npm-cache"
runuser -u nailong-mahjong -- node --test --test-concurrency=1 tests/*.test.mjs
runuser -u nailong-mahjong -- npm run check
stopped=false
rollback(){
 if test "$stopped" = true; then
  systemctl stop nailong-mahjong || true
  # v2.5 reads v3.0 room files: the new fields (auto, timeouts) are additive.
  ln -s "$previous" "$project/.rollback-v30"
  mv -Tf "$project/.rollback-v30" "$project/current"
  systemctl start nailong-mahjong || true
  printf '%s\n' 'ROLLED BACK to v2.5' >&2
 fi
}
trap rollback ERR
systemctl stop nailong-mahjong
stopped=true
cp -a /var/lib/nailong-mahjong "$backup/data"
ln -s "$release" "$project/.current-v30"
mv -Tf "$project/.current-v30" "$project/current"
systemctl start nailong-mahjong
healthy=false
for attempt in 1 2 3 4 5 6 7 8; do
 if health_response=$(curl --fail --silent http://127.0.0.1:8803/mahjong/api/health); then
  if python3 -c 'import json,sys; assert json.load(sys.stdin)=={"ok": True,"version":"3.0.0"}' <<< "$health_response"; then healthy=true; break; fi
 fi
 sleep 1
done
test "$healthy" = true
for path in "" game/app.js game/ui.css game/audio.js game/viewport.js manifest.webmanifest assets/tiles/dots-1.webp assets/ui/icon-192.png; do
 test "$(curl --silent --output /dev/null --write-out '%{http_code}' "http://127.0.0.1:8444/$path")" = 200
done
sha256sum -c --quiet "$backup/nginx.before.sha256"
systemctl show $others --no-pager -p Id -p MainPID -p ActiveState > "$backup/other-services.after.txt"
diff -u "$backup/other-services.before.txt" "$backup/other-services.after.txt"
stopped=false
trap - ERR
systemctl show nailong-mahjong --no-pager -p MainPID -p ActiveState -p MemoryCurrent -p NRestarts
echo "DEPLOYED 20261117-v3.0"
