# ECS 部署

正式入口 `http://39.96.206.228:8444/`，使用独立 HTTP 端口，公开网址不带路径后缀。项目服务 `nailong-mahjong`，独立 Linux 用户同名，内部仅监听 `127.0.0.1:8803`。

- 当前发布目录：`/var/www/nailong-mahjong/releases/20261118-v3.4.2`（川麻局末亮牌和胡牌分结算，隐藏他人的响应倒计时）
- 上一版目录：`/var/www/nailong-mahjong/releases/20261118-v3.4.1`
- 当前版本链接：`/var/www/nailong-mahjong/current`
- 持久数据：`/var/lib/nailong-mahjong/rooms.json`
- systemd：`/etc/systemd/system/nailong-mahjong.service`
- Nginx：`/etc/nginx/conf.d/nailong-mahjong-port-8444.conf`，将根路径转发到 `http://127.0.0.1:8803/mahjong/`，保留带端口的 `Host` 和 WebSocket 升级头。
- 安全组：`sg-2zehp6dzhu0301ay6pu5` 允许 IPv4 `0.0.0.0/0` 访问 TCP `8444/8444`，优先级 1。
- 兼容旧入口：443 站点仍 include `/etc/nginx/snippets/nailong-mahjong.conf`，已有 `/mahjong/` 标签页可继续使用。内部 `BASE_PATH=/mahjong` 保持原配置。
- 首次配置备份：`/var/backups/nailong-mahjong-initial-20261116-v2`
- v2.1 更新备份：`/var/backups/nailong-mahjong-update-20261117-v2.1`，含停机时房间数据快照、unit 和其他服务状态。回滚代码时保留最新房间数据。

`install-server.sh` 只用于首次部署，检测到同名 unit、snippet 或 current 链接即停止。再次发布应使用新 release 目录、保留当前数据，并备份 unit/配置后切换 current 链接，只重启此服务。不要运行首次安装脚本覆盖现有数据。

## 回滚

v2.5 新增国标存档，**不能直接退回 v2.4**，旧版会把未知模式当作川麻。已有国标数据时使用支持该规则版本的修复 release 向前恢复；可以设置 `MCR_CREATE_ENABLED=false` 仅停止新国标房间，保留已有对局。发布脚本只在数据中尚无国标或隔离房间时允许退回旧版，始终保留最新数据。首次部署若需撤下：备份当前 `/var/lib/nailong-mahjong` 后停止 `nailong-mahjong`，仅从 HTTPS 站点删除这一行 `include /etc/nginx/snippets/nailong-mahjong.conf;`，执行 `nginx -t` 后 reload。保留项目数据和发布目录，其他服务不重启。若同期其他任务修改过 HTTPS 配置，不能直接拿旧整文件覆盖。

本次更新与验收见 [UPDATE-v3.4.2.md](UPDATE-v3.4.2.md)。发布脚本为 `update-server-v3.4.2.sh`，备份位置为 `/var/backups/nailong-mahjong-update-20261118-v3.4.2`。只切换麻将代码，沿用线上房间存档和 Nginx 配置。

## 首次发布包

`/tmp/nailong-mahjong-20261116-v2.tgz` 只包含源码、测试、定稿牌面、依赖清单和部署文件；不包含本地 `.data/`、Mac node_modules、SSH 密钥或环境文件。每个文件的 SHA-256 见 `release-manifest.json`。服务器使用 `npm ci --omit=dev` 安装 Linux 依赖。

公网验收需包含：四连接 WebSocket 的创建/加入/准备/摸打/结算/退出，以及页面、脚本和牌面资源的真实路径。通过接口正常退出测试房间，不删除生产存档。最新独立端口验收见 `PORT-8444.md`；首次部署记录见 `VERIFICATION.md`。

本次更新脚本：`update-server-v2.4.sh`。备份 `/var/backups/nailong-mahjong-update-20261117-v2.4`，回滚只切换代码目录，保留最新房间数据。验收见 `UPDATE-v2.4.md`。本次发布包 `/tmp/nailong-mahjong-20261117-v2.4.tgz` 为相对 v2.3 的文件增量，复用上一版 Linux 依赖，完整文件哈希记录在 `release-manifest.json`。

独立端口配置与竖屏提示文字更新在 v2.3 release 内完成，未重启麻将服务。首次启用端口用 `enable-port-8444.sh`；已执行的 HTTP 切换记录为 `update-port-8444-http.sh`，均有防覆盖检查，不能重复执行。更新与回滚位置见 `PORT-8444.md`。
