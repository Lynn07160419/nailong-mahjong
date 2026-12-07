# 奶蛙的圣诞树

每个人有自己的立体圣诞树，分享给朋友留言，也能从留言回访对方的树。直接复用本仓库的角色素材。独立于麻将页面和服务；使用本地 Three.js 0.187.0，无外部 CDN，无需构建。运行环境为Node.js 24或更新版本。

```sh
npm install
npm run christmas
```

打开 http://127.0.0.1:4175/ 。手机与电脑连同一 Wi-Fi，使用页面「邀请朋友」生成的地址。

## 体验

- 账号和密码创建个人树；同一账号在不同设备登录回同一棵树。账号名不自动公开，树名由主人修改。
- 邀请链接只带公开的 `?tree=...`。好友免登录写祝福；作者有自己的树时，详情显示回访入口。支持把链接发到微信，未接入微信授权登录或微信JS-SDK卡片。
- 登录时把当前访客在各棵树已写的挂件、爱心及本机草稿归入账号。退出或其他标签切换身份会收起旧账号草稿，不把内容带给新账号。
- 手机以大树和底部「装饰 / 写祝福 / 留言」为主，装饰台和留言按需展开；桌面保留开放的三栏布局。
- 点挂件自动找空位，也可拖到树上；留言自动存草稿，署名选填，网络重试不会重复挂上。
- 点挂件读祝福、送爱心，再点收回。自己的挂件可编辑；树主人能调整或取下访客挂件，不能改写访客的留言和署名。取下后可撤回。
- 「我的挂件」包含没有留言的装饰；实时同步保持正在阅读的位置。
- 松绿、莓粉、冬蓝、日间和夜间；飘雪、彩灯和可开关的八音盒音乐。
- 动效共用140/240/360ms节奏，可打断。减少动态效果、后台、屏外和静止时停止无谓渲染。WebGL不可用时回到可操作的插画。

## 数据与运行

账号、个人树、留言、爱心与会话默认存入 `.data/christmas/christmas.sqlite`，使用SQLite事务及WAL，不提交Git。SSE按树隔离；密码使用scrypt，会话使用随机HttpOnly Cookie。账号重新登录可以恢复管理身份；未注册访客依靠浏览器Cookie保留自己的挂件编辑权。

旧版 `tree.json` 首次启动时一次性迁入 `shared` 公共树，原文件和 `tree.json.v1-backup` 保留原文；迁移后不再同步写JSON。旧内容可通过 `?tree=shared` 访问，旧访客Cookie仍能管理原挂件。

草稿、昵称与撤回记录按树ID和身份分别保存在本机。日夜、音乐、雪花等观看偏好只影响当前访客；树名和配色由主人保存并共享。找回码只在注册或成功找回时返回，不进入公开链接或事件流；尚未复制的找回码在当前标签临时保留15分钟，复制、退出或切换账号会清除临时存储。

每人在每棵树最多30个活跃挂件，每棵树最多160个。取下的挂件保留24小时供撤回，写入时清理过期项。欢迎挂件是客户端场景内容，不计入这160个。

| 环境变量 | 默认 / 用途 |
| --- | --- |
| CHRISTMAS_HOST | 0.0.0.0 |
| CHRISTMAS_PORT | 4175 |
| CHRISTMAS_DATA_DIR | .data/christmas |
| CHRISTMAS_PUBLIC_ORIGIN | 生产公开地址；未设置时自动选择当前地址或LAN地址 |
| CHRISTMAS_SECURE_COOKIE | HTTPS反代部署设为1 |
| CHRISTMAS_TRUST_PROXY | 默认不信任；现有Nginx部署设为1，仅信任loopback对端覆盖的合法X-Real-IP |

## 检查

```sh
npm run test:christmas
```

测试覆盖多账号与多设备、跨树权限、匿名认领、退出/过期/找回、身份切换前写入校验、每树去重与容量、SSE隔离、旧JSON迁移、并发密码计算与可信反代、分享地址和原有装饰操作。投影回归包含旋转、窄屏、CSS缩放、层级接缝、随机落点与连续拖动。

`.tree-canvas.dataset.renderStats` 记录真实3D渲染的滚动窗口帧间隔、主线程提交时间与 draw calls；`.snow-canvas.dataset.renderStats` 单独记录轻量雪花层。静止的树按需渲染，飘雪不再驱动整个3D场景重画。减少动态效果时雪花变为静态雪点，关闭、后台与屏外停止循环。这些主线程数据不代表GPU完整耗时。验收记录见 [VERIFICATION.md](VERIFICATION.md)。

## 发布

生产独立服务使用 `deploy/` 中的 systemd 与 Nginx 配置：公网入口为 https://39.96.206.228:8449/ ，打开根地址即进入奶蛙圣诞树。上游仅监听127.0.0.1:8809，数据单独保存于 `/var/lib/christmas-tree`。发布目录为 `/var/www/christmas-tree/releases/<version>`，通过 `current` 软链接切换版本。复用服务器已有证书和续期机制。

```sh
node christmas/release.mjs /tmp/naiwa-christmas-release
```

生成只含本项目运行文件、原有角色素材、锁定的Three.js依赖与SHA256清单的发布包。上传后先验证清单，再 `npm ci --omit=dev --ignore-scripts`。首次发布创建专用用户 `christmas-tree` 及其数据目录，安装unit及独立的 `christmas-tree-port-8449.conf`；`nginx -t`通过后才reload。阿里云北京安全组 `sg-2zehp6dzhu0301ay6pu5` 对公网放行TCP8449这一端口。

旧的 https://39.96.206.228:8448/christmas/ 保留 `christmas-tree.conf` 兼容入口，与新入口使用同一个服务和数据库，已发出的邀请链接继续有效。新生成的分享链接统一指向8449。旧入口不强制跳转，以保留原浏览器中的未提交草稿；已保存的树、留言和账号在两处一致。同一IP的登录Cookie不区分端口，已有登录可延续；浏览器本地草稿按来源隔离。

由JSON版升级时，先停旧christmas-tree服务，再备份完整数据目录，记录旧JSON哈希、revision与挂件数；切换current及unit后启动新版本进行一次性迁移。验收 `PRAGMA integrity_check`、`foreign_key_check`、shared内容数与原JSON哈希。其他站点不需要重启。

SQLite开始接受写入后，回退只允许切换到兼容SQLite数据结构的版本；不能直接退回旧JSON版，否则会读取停更的旧存档。首次迁移尚未接受新写入前，才能恢复完整旧快照。后续数据库备份应在干净停服后复制整个数据目录，或使用SQLite在线备份接口，不能只复制正在写入的主数据库文件。

GitHub调研与设计记录见 [DESIGN.md](DESIGN.md)。本项目未复制调研项目的源码和图片。Three.js为MIT许可，依赖包内含LICENSE；八音盒实时合成公有领域《Jingle Bells》旋律。
