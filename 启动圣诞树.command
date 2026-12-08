#!/bin/bash
# 双击这个文件即可在本机启动奶蛙圣诞树，并自动打开浏览器。关闭终端窗口就会停止。
cd "$(dirname "$0")" || exit 1
URL="http://127.0.0.1:4175/?tree=shared"
pause() { echo; read -n 1 -s -r -p "按任意键关闭这个窗口"; echo; }

if ! command -v node >/dev/null 2>&1; then
  echo "没有找到 Node.js。请先到 https://nodejs.org 下载安装 LTS 版本（24 或更新），装好后再双击我。"
  pause; exit 1
fi
VERSION="$(node -v)"; MAJOR="${VERSION#v}"; MINOR="${MAJOR#*.}"; MAJOR="${MAJOR%%.*}"; MINOR="${MINOR%%.*}"
echo "Node 版本：$VERSION"
FLAGS=""
if [ "$MAJOR" -lt 22 ] || { [ "$MAJOR" -eq 22 ] && [ "$MINOR" -lt 5 ]; }; then
  echo "这个 Node 版本太旧，圣诞树需要 Node 24 或更新。请到 https://nodejs.org 安装新版。"
  pause; exit 1
elif [ "$MAJOR" -eq 22 ] && [ "$MINOR" -lt 13 ]; then
  FLAGS="--experimental-sqlite"
fi
if [ ! -d node_modules/three ]; then
  echo "第一次运行，正在安装依赖……"
  npm install || { echo "依赖安装失败，请检查网络后重试。"; pause; exit 1; }
fi
# 如果之前开过的圣诞树服务还在运行，先关掉它，确保用的是最新代码。
OLD_PID="$(lsof -nP -tiTCP:4175 -sTCP:LISTEN 2>/dev/null | head -n 1)"
if [ -n "$OLD_PID" ]; then
  if ps -p "$OLD_PID" -o command= | grep -q "christmas/server.mjs"; then
    echo "发现旧的圣诞树服务还开着，先把它关掉，换成最新版本……"
    kill "$OLD_PID"; sleep 1
  else
    echo "4175 端口被别的程序占用了：$(ps -p "$OLD_PID" -o command=)"
    echo "请先关掉它再双击我。"; pause; exit 1
  fi
fi
echo "正在启动奶蛙圣诞树……（这个窗口开着，网页才能访问；关掉它就会停止）"
( sleep 2; open "$URL" ) &
node $FLAGS christmas/server.mjs
echo "圣诞树服务已停止。"
pause
