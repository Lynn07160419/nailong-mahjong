#!/usr/bin/env bash
set -euo pipefail
project=/var/www/nailong-mahjong
previous=/var/www/nailong-mahjong/releases/20261117-v2.1
release=/var/www/nailong-mahjong/releases/20261117-v2.2
backup=/var/backups/nailong-mahjong-update-20261117-v2.2
test "$(readlink -f "$project/current")" = "$previous"
test ! -e "$release"
test ! -e "$backup"
install -d -m 700 "$backup"
systemctl show info-hub pku-classrooms personal-vocabulary-learning group-chronicle lynn-portfolio shixian-sync --no-pager -p Id -p MainPID -p ActiveState > "$backup/other-services.before.txt"
sha256sum /etc/nginx/conf.d/pku-classrooms-https.conf /etc/nginx/snippets/nailong-mahjong.conf > "$backup/nginx.before.sha256"
cp -a /etc/systemd/system/nailong-mahjong.service "$backup/"
mkdir -p "$release"
cp -a "$previous/." "$release/"
tar -xzf /tmp/nailong-mahjong-20261117-v2.2.tgz -C "$release"
chmod -R a+rX "$release"
cd "$release"
python3 - <<'PY'
import json,hashlib
from pathlib import Path
m=json.loads(Path('deploy/release-manifest.json').read_text())
for file,want in m['files'].items():
 assert hashlib.sha256(Path(file).read_bytes()).hexdigest()==want,file
old=json.loads(Path('/var/www/nailong-mahjong/releases/20261117-v2.1/package-lock.json').read_text())
new=json.loads(Path('package-lock.json').read_text())
assert {k:v for k,v in old['packages'].items() if k}=={k:v for k,v in new['packages'].items() if k}
print('PASS: release manifest and unchanged Linux dependencies')
PY
runuser -u nailong-mahjong -- node --test --test-concurrency=1 tests/*.test.mjs
runuser -u nailong-mahjong -- npm run check
stopped=false
rollback(){
 if test "$stopped" = true; then
  systemctl stop nailong-mahjong || true
  ln -s "$previous" "$project/.rollback-v22"
  mv -Tf "$project/.rollback-v22" "$project/current"
  systemctl start nailong-mahjong
 fi
}
trap rollback ERR
systemctl stop nailong-mahjong
stopped=true
cp -a /var/lib/nailong-mahjong "$backup/data"
ln -s "$release" "$project/.current-v22"
mv -Tf "$project/.current-v22" "$project/current"
systemctl start nailong-mahjong
healthy=false
for attempt in 1 2 3 4 5; do
 if curl --fail --silent http://127.0.0.1:8803/mahjong/api/health | python3 -c 'import json,sys; assert json.load(sys.stdin)=={"ok": True,"version":"2.2.0"}'; then healthy=true; break; fi
 sleep 1
done
test "$healthy" = true
sha256sum -c "$backup/nginx.before.sha256"
systemctl show info-hub pku-classrooms personal-vocabulary-learning group-chronicle lynn-portfolio shixian-sync --no-pager -p Id -p MainPID -p ActiveState > "$backup/other-services.after.txt"
diff -u "$backup/other-services.before.txt" "$backup/other-services.after.txt"
stopped=false
trap - ERR
systemctl show nailong-mahjong --no-pager -p MainPID -p ActiveState -p MemoryCurrent
