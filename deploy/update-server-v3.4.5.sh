#!/usr/bin/env bash
set -euo pipefail
project=/var/www/nailong-mahjong
previous=$project/releases/20261118-v3.4.4
release=$project/releases/20261118-v3.4.5
backup=/var/backups/nailong-mahjong-update-20261118-v3.4.5
archive=/tmp/nailong-mahjong-20261118-v3.4.5.tgz
others='info-hub pku-classrooms personal-vocabulary-learning group-chronicle lynn-portfolio shixian-sync'
test "$(readlink -f "$project/current")" = "$previous"
test ! -e "$release"
test ! -e "$backup"
test -f "$archive"
install -d -m 700 "$backup"
systemctl show $others --no-pager -p Id -p MainPID -p ActiveState > "$backup/other-services.before.txt"
sha256sum /etc/nginx/conf.d/*.conf /etc/nginx/snippets/nailong-mahjong.conf > "$backup/nginx.before.sha256"
cp -a /etc/systemd/system/nailong-mahjong.service "$backup/"
mkdir -p "$release"
# The archive is a source delta; copy the verified previous Linux release first.
cp -a "$previous/." "$release/"
tar -xzf "$archive" -C "$release"
cd "$release"
python3 - "$previous" <<'PY'
import hashlib,json,sys
from pathlib import Path
m=json.loads(Path('deploy/release-manifest.json').read_text())
assert m['version']=='20261118-v3.4.5'
for file,want in m['files'].items():
    assert hashlib.sha256(Path(file).read_bytes()).hexdigest()==want,file
old=json.loads((Path(sys.argv[1])/'package-lock.json').read_text())
new=json.loads(Path('package-lock.json').read_text())
assert {k:v for k,v in old['packages'].items() if k}=={k:v for k,v in new['packages'].items() if k}
assert old['packages']['']['dependencies']==new['packages']['']['dependencies']
print('PASS: release manifest and unchanged dependency packages',len(m['files']))
PY
# Linux dependencies were copied from the previous release.
chmod -R a+rX "$release"
chown -R nailong-mahjong:nailong-mahjong "$release"
runuser -u nailong-mahjong -- node --test --test-concurrency=1 tests/*.test.mjs
runuser -u nailong-mahjong -- npm run check

stopped=false
restore_dir=''
rollback(){
  if test "$stopped" = true; then
    systemctl stop nailong-mahjong || true
    ln -s "$previous" "$project/.rollback-v345"
    mv -Tf "$project/.rollback-v345" "$project/current"
    systemctl start nailong-mahjong || true
    printf '%s\n' 'Restored v3.4.4 code; latest room data kept.' >&2
  fi
}
cleanup(){ if test -n "$restore_dir"; then rm -rf -- "$restore_dir"; fi; }
trap rollback ERR
trap cleanup EXIT
systemctl stop nailong-mahjong
stopped=true
cp -a /var/lib/nailong-mahjong "$backup/data"
restore_dir=$(mktemp -d /tmp/nailong-v345-restore.XXXXXX)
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
for(const room of store.rooms.values()){
  for(let seat=0;seat<4;seat++)if(room.players[seat])store.public(room,seat);
}
console.log('PASS: saved rooms restored in isolated data directory',expected.length);
await store.close();
JS
ln -s "$release" "$project/.current-v345"
mv -Tf "$project/.current-v345" "$project/current"
systemctl start nailong-mahjong
healthy=false
for attempt in 1 2 3 4 5 6 7 8; do
  if response=$(curl --fail --silent http://127.0.0.1:8803/mahjong/api/health); then
    if python3 -c 'import json,sys; assert json.load(sys.stdin)=={"ok":True,"version":"3.4.5"}' <<< "$response"; then healthy=true; break; fi
  fi
  sleep 1
done
test "$healthy" = true
for path in '' catalog.html assets/audio/voice-ja-v1/chi.mp3 assets/audio/voice-ja-v1/pong.mp3 assets/audio/voice-ja-v1/kong.mp3 assets/audio/voice-ja-v1/riichi.mp3 assets/audio/voice-ja-v1/hu.mp3 assets/audio/voice-ja-v1/zimo.mp3 game/recorded-voice.js assets/audio/voice-v1/chi.mp3 assets/audio/voice-v1/pong.mp3 assets/audio/voice-v1/kong.mp3 assets/audio/voice-v1/hu.mp3 assets/audio/voice-v1/zimo.mp3 game/audio.js game/app.js game/ui.css game/course.css game/learn.js game/scoring-lessons.js game/waiting-lessons.js game/random-waits.js game/random-waits-view.js game/waiting-solver.js game/waiting-shapes.js game/bot-levels.js game/table-layout.js game/viewport.js manifest.webmanifest assets/ui/icon-64.png; do
  test "$(curl --silent --output /dev/null --write-out '%{http_code}' "http://127.0.0.1:8444/$path")" = 200
done
stopped=false
trap - ERR
sha256sum -c --quiet "$backup/nginx.before.sha256"
systemctl show $others --no-pager -p Id -p MainPID -p ActiveState > "$backup/other-services.after.txt"
diff -u "$backup/other-services.before.txt" "$backup/other-services.after.txt"
systemctl show nailong-mahjong --no-pager -p MainPID -p ActiveState -p MemoryCurrent -p NRestarts
printf '%s\n' 'DEPLOYED 20261118-v3.4.5'
