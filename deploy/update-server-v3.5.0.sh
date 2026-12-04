#!/usr/bin/env bash
set -euo pipefail
project=/var/www/nailong-mahjong
previous=$project/releases/20261125-v3.4.7
release=$project/releases/20261204-v3.5.0
backup=/var/backups/nailong-mahjong-update-20261204-v3.5.0
archive=/tmp/nailong-mahjong-20261204-v3.5.0.tgz
others='nginx info-hub pku-classrooms personal-vocabulary-learning group-chronicle lynn-portfolio shixian-sync random-room shuaci shixian-study pku-browser-collector pku-browser-display cai-personality'
test "$(readlink -f "$project/current")" = "$previous"
test ! -e "$release"
test ! -e "$backup"
test -f "$archive"
test "$(df -Pk "$project" | awk 'NR==2 {print $4}')" -gt 1048576
install -d -m 700 "$backup"
systemctl show $others --no-pager -p Id -p MainPID -p ActiveState > "$backup/other-services.before.txt"
sha256sum /etc/nginx/conf.d/*.conf /etc/nginx/snippets/*.conf > "$backup/nginx.before.sha256"
cp -a /etc/systemd/system/nailong-mahjong.service "$backup/"
cp -a /etc/systemd/system/nailong-mahjong.service.d "$backup/service-dropins"
mkdir -p "$release"
cp -a "$previous/." "$release/"
tar -xzf "$archive" -C "$release"
cd "$release"
python3 - "$previous" <<'PY'
import hashlib,json,sys
from pathlib import Path
m=json.loads(Path('deploy/release-manifest.json').read_text())
assert m['version']=='20261204-v3.5.0'
for file,want in m['files'].items():
    assert hashlib.sha256(Path(file).read_bytes()).hexdigest()==want,file
oldroot=Path(sys.argv[1])
for file,want in m['baseFiles'].items():
    assert hashlib.sha256((oldroot/file).read_bytes()).hexdigest()==want, 'Server file changed: '+file
old=json.loads((oldroot/'package-lock.json').read_text());new=json.loads(Path('package-lock.json').read_text())
assert {k:v for k,v in old['packages'].items() if k}=={k:v for k,v in new['packages'].items() if k}
assert old['packages']['']['dependencies']==new['packages']['']['dependencies']
print('PASS: release manifest, server baseline, unchanged dependencies',len(m['files']))
PY
chmod -R a+rX "$release"
chown -R nailong-mahjong:nailong-mahjong "$release"
runuser -u nailong-mahjong -- node --test --test-concurrency=1 tests/*.test.mjs
runuser -u nailong-mahjong -- npm run check

switched=false
restore_dir=''
rollback(){
  if test "$switched" = true; then
    systemctl stop nailong-mahjong || true
    ln -s "$previous" "$project/.rollback-v350"
    mv -Tf "$project/.rollback-v350" "$project/current"
    systemctl start nailong-mahjong || true
    printf '%s\n' 'Restored v3.4.7 code; latest room data, statistics and password kept.' >&2
  fi
}
cleanup(){ if test -n "$restore_dir"; then rm -rf -- "$restore_dir"; fi; }
trap rollback ERR
trap cleanup EXIT
switched=true
systemctl stop nailong-mahjong
cp -a /var/lib/nailong-mahjong "$backup/data"
restore_dir=$(mktemp -d /tmp/nailong-v350-restore.XXXXXX)
cp -a "$backup/data/rooms.json" "$restore_dir/rooms.json"
chown -R nailong-mahjong:nailong-mahjong "$restore_dir"
runuser -u nailong-mahjong -- node --input-type=module - "$restore_dir" <<'JS'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {RoomStore} from './server/rooms.mjs';
const dir=process.argv[2],now=Date.now();
const saved=JSON.parse(readFileSync(dir+'/rooms.json','utf8'));
const store=new RoomStore({dataDir:dir,now:()=>now});
const expected=saved.rooms.filter(r=>now-r.updatedAt<=86400000);
assert.deepEqual([...store.rooms.keys()].sort(),expected.map(r=>r.code).sort());
assert.equal(store.quarantined.length,(saved.quarantined||[]).length);
for(const room of store.rooms.values())for(let seat=0;seat<4;seat++)if(room.players[seat])store.public(room,seat);
console.log('PASS: isolated restore of saved rooms',expected.length);
await store.close();
JS
ln -s "$release" "$project/.current-v350"
mv -Tf "$project/.current-v350" "$project/current"
systemctl start nailong-mahjong
healthy=false
for attempt in 1 2 3 4 5 6 7 8; do
  if response=$(curl --fail --silent http://127.0.0.1:8803/mahjong/api/health); then
    if python3 -c 'import json,sys; assert json.load(sys.stdin)=={"ok":True,"version":"3.5.0"}' <<< "$response"; then healthy=true; break; fi
  fi
  sleep 1
done
test "$healthy" = true
for path in '' game/app.js game/replay.js game/replay-view.js game/replay.css game/rules.js; do
  test "$(curl --silent --output /dev/null --write-out '%{http_code}' "http://127.0.0.1:8444/$path")" = 200
done
for path in server/replay.mjs .data/rooms.json api/traffic; do
  test "$(curl --silent --output /dev/null --write-out '%{http_code}' "http://127.0.0.1:8444/$path")" = 404
done
curl --fail --silent http://127.0.0.1:8805/api/traffic > "$backup/traffic-after-start.json"
python3 - "$backup" <<'PY'
import json,sqlite3,sys
from pathlib import Path
b=Path(sys.argv[1]);db=sqlite3.connect(b/'data/traffic/visits.sqlite')
old=db.execute('SELECT count(*) FROM visits').fetchone()[0]
report=json.loads((b/'traffic-after-start.json').read_text())
assert report['total']['opens']>=old
assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
for name in ['ip-hmac.key','admin-auth.json']:
    assert (b/'data/traffic'/name).read_bytes()==(Path('/var/lib/nailong-mahjong/traffic')/name).read_bytes()
print('PASS: statistics, IP hash key and admin password preserved')
PY
test "$(curl --silent --resolve 39.96.206.228:8446:127.0.0.1 --output /dev/null --write-out '%{http_code}' https://39.96.206.228:8446/api/traffic)" = 401
sha256sum -c --quiet "$backup/nginx.before.sha256"
systemctl show $others --no-pager -p Id -p MainPID -p ActiveState > "$backup/other-services.after.txt"
diff -u "$backup/other-services.before.txt" "$backup/other-services.after.txt"
switched=false
trap - ERR
systemctl show nailong-mahjong --no-pager -p MainPID -p ActiveState -p MemoryCurrent -p NRestarts
printf '%s\n' 'DEPLOYED 20261204-v3.5.0'
