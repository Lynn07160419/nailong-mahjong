#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' '连接后在浏览器打开 http://127.0.0.1:4188/ 查看访问统计。' '这个终端保持开启，按 Ctrl+C 断开。'
exec ssh -N -L 127.0.0.1:4188:127.0.0.1:8805 \
  -i "$HOME/.ssh/ecs_deploy_39_96_206_228" -o IdentitiesOnly=yes \
  -o BatchMode=yes -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 \
  root@39.96.206.228
