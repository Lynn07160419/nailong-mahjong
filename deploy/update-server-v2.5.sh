#!/usr/bin/env bash
set -euo pipefail
project=/var/www/nailong-mahjong
previous=$project/releases/20261117-v2.4
release=$project/releases/20261117-v2.5
backup=/var/backups/nailong-mahjong-update-20261117-v2.5
test "$(readlink -f "$project/current")" = "$previous"
test ! -e "$release"
test ! -e "$backup"
install -d -m 700 "$backup"
systemctl show info-hub pku-classrooms personal-vocabulary-learning group-chronicle lynn-portfolio shixian-sync --no-pager -p Id -p MainPID -p ActiveState > "$backup/other-services.before.txt"
sha256sum /etc/nginx/conf.d/*.conf /etc/nginx/snippets/nailong-mahjong.conf > "$backup/nginx.before.sha256"
cp -a /etc/systemd/system/nailong-mahjong.service "$backup/"
mkdir -p "$release"
cp -a "$previous/." "$release/"
tar -xzf /tmp/nailong-mahjong-20261117-v2.5.tgz -C "$release"
chmod -R a+rX "$release"
cd "$release"
python3 - <<'PY'
import json,hashlib
from pathlib import Path
m=json.loads(Path('deploy/release-manifest.json').read_text())
assert m['version']=='20261117-v2.5'
for file,want in m['files'].items():
 assert hashlib.sha256(Path(file).read_bytes()).hexdigest()==want,file
print('PASS: complete release manifest')
PY
# Resolve the new AI dependency for the server's Linux architecture.
chown -R nailong-mahjong:nailong-mahjong "$release"
runuser -u nailong-mahjong -- npm ci --omit=dev --ignore-scripts --no-audit --no-fund --cache "$release/.npm-cache"
runuser -u nailong-mahjong -- node --test --test-concurrency=1 tests/*.test.mjs
runuser -u nailong-mahjong -- npm run check
stopped=false
rollback(){
 if test "$stopped" = true; then
  systemctl stop nailong-mahjong || true
  # v2.4's implicit else branch must NEVER read MCR as Sichuan.
  if python3 - <<'PY'
import json
with open('/var/lib/nailong-mahjong/rooms.json') as f:d=json.load(f)
assert all(r.get('mode') in ('riichi','sichuan') for r in d['rooms'])
assert not d.get('quarantined')
PY
  then
   ln -s "$previous" "$project/.rollback-v25"
   mv -Tf "$project/.rollback-v25" "$project/current"
   systemctl start nailong-mahjong
  else
   printf '%s\n' 'MCR data exists: unsafe v2.4 rollback refused. Latest rooms preserved; deploy a compatible fix-forward release.' >&2
   systemctl start nailong-mahjong || true
  fi
 fi
}
trap rollback ERR
systemctl stop nailong-mahjong
stopped=true
cp -a /var/lib/nailong-mahjong "$backup/data"
ln -s "$release" "$project/.current-v25"
mv -Tf "$project/.current-v25" "$project/current"
systemctl start nailong-mahjong
healthy=false
for attempt in 1 2 3 4 5; do
 if health_response=$(curl --fail --silent http://127.0.0.1:8803/mahjong/api/health); then
  if python3 -c 'import json,sys; assert json.load(sys.stdin)=={"ok": True,"version":"2.5.0"}' <<< "$health_response"; then healthy=true; break; fi
 fi
 sleep 1
done
test "$healthy" = true
sha256sum -c "$backup/nginx.before.sha256"
systemctl show info-hub pku-classrooms personal-vocabulary-learning group-chronicle lynn-portfolio shixian-sync --no-pager -p Id -p MainPID -p ActiveState > "$backup/other-services.after.txt"
diff -u "$backup/other-services.before.txt" "$backup/other-services.after.txt"
stopped=false
trap - ERR
systemctl show nailong-mahjong --no-pager -p MainPID -p ActiveState -p MemoryCurrent -p NRestarts
