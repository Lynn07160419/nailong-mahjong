#!/usr/bin/env bash
set -euo pipefail
if [[ "$(uname -s)" != Darwin ]]; then
  printf '%s\n' '连接后打开 http://127.0.0.1:4188/ 。保持终端开启，按 Ctrl+C 断开。'
  exec ssh -N -L 127.0.0.1:4188:127.0.0.1:8805 \
    -i "$HOME/.ssh/ecs_deploy_39_96_206_228" -o IdentitiesOnly=yes \
    -o BatchMode=yes -o ExitOnForwardFailure=yes -o ConnectTimeout=10 \
    -o ServerAliveInterval=30 -o ServerAliveCountMax=3 root@39.96.206.228
fi

label=com.lynn.naijia-traffic-tunnel
domain="gui/$(id -u)"
plist="$HOME/Library/LaunchAgents/$label.plist"
if [[ "${1:-}" == --stop ]]; then
  launchctl disable "$domain/$label"
  launchctl bootout "$domain/$label" 2>/dev/null || true
  printf '%s\n' '已停止本机统计后台连接。再次运行此脚本即可恢复。'
  exit 0
fi

mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
python3 - "$plist" "$HOME" <<'PY'
import os,plistlib,sys
from pathlib import Path
target=Path(sys.argv[1]); user_dir=Path(sys.argv[2])
config={
    'Label':'com.lynn.naijia-traffic-tunnel',
    'ProgramArguments':[
        '/usr/bin/ssh','-N','-T','-L','127.0.0.1:4188:127.0.0.1:8805',
        '-i',str(user_dir/'.ssh/ecs_deploy_39_96_206_228'),
        '-o','IdentitiesOnly=yes','-o','BatchMode=yes',
        '-o','ExitOnForwardFailure=yes','-o','ConnectTimeout=10',
        '-o','ServerAliveInterval=30','-o','ServerAliveCountMax=3',
        'root@39.96.206.228'],
    'RunAtLoad':True,'KeepAlive':True,'ThrottleInterval':30,
    'ProcessType':'Background',
    'StandardErrorPath':str(user_dir/'Library/Logs/naijia-traffic-tunnel.log'),
}
target.write_bytes(plistlib.dumps(config));os.chmod(target,0o600)
PY
launchctl enable "$domain/$label"
if ! launchctl print "$domain/$label" >/dev/null 2>&1; then
  launchctl bootstrap "$domain" "$plist"
else
  launchctl kickstart "$domain/$label"
fi

for attempt in 1 2 3 4 5 6 7 8 9 10; do
  if curl --max-time 2 --fail --silent http://127.0.0.1:4188/api/traffic >/dev/null; then
    printf '%s\n' '统计后台已连接：http://127.0.0.1:4188/' '可以关闭终端，断线后会自动重连。'
    exit 0
  fi
  sleep 1
done
printf '%s\n' '后台连接正在重试，请稍后打开 http://127.0.0.1:4188/ 。' "连接日志：$HOME/Library/Logs/naijia-traffic-tunnel.log" >&2
exit 1
