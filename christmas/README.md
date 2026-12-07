# 奶蛙的圣诞树

朋友一起装饰、互相留话的立体圣诞树，直接复用本仓库的角色素材。独立于麻将页面和服务；使用本地 Three.js 0.187.0，无外部 CDN，无需构建。

```sh
npm install
npm run christmas
```

打开 http://127.0.0.1:4175/ 。手机与电脑连同一 Wi-Fi，使用页面「邀请朋友」生成的地址。

## 体验

- 手机以大树和底部「装饰 / 写祝福 / 留言」为主，装饰台和留言按需展开；桌面保留开放的三栏布局。
- 点挂件自动找空位，也可拖到树上；留言自动存草稿，署名选填，网络重试不会重复挂上。
- 点挂件读祝福、送爱心，再点收回。自己的挂件可编辑、拖动、调大小和角度、取下及撤回。
- 「我的挂件」包含没有留言的装饰；实时同步保持正在阅读的位置。
- 松绿、莓粉、冬蓝、日间和夜间；飘雪、彩灯和可开关的八音盒音乐。
- 动效共用140/240/360ms节奏，可打断。减少动态效果、后台、屏外和静止时停止无谓渲染。WebGL不可用时回到可操作的插画。

## 数据与运行

共享数据默认保存于 `.data/christmas/tree.json`，不提交 Git。串行写入与原子替换保证并发及重启恢复；SSE同步访客。HttpOnly Cookie识别作者，清除后会失去原挂件的编辑身份。草稿、昵称、观看偏好和撤回记录在本机保存。

每人最多30个活跃挂件，全树最多160个。取下的挂件保留24小时供撤回，写入时清理过期项。欢迎挂件是客户端场景内容，不计入这160个。

| 环境变量 | 默认 / 用途 |
| --- | --- |
| CHRISTMAS_HOST | 0.0.0.0 |
| CHRISTMAS_PORT | 4175 |
| CHRISTMAS_DATA_DIR | .data/christmas |
| CHRISTMAS_PUBLIC_ORIGIN | 生产公开地址；未设置时自动选择当前地址或LAN地址 |
| CHRISTMAS_SECURE_COOKIE | HTTPS反代部署设为1 |

## 检查

```sh
npm run test:christmas
```

测试覆盖所有权、点赞、并发去重、撤回、重启、容量、SSE、UTF-8、静态白名单、分享地址、Secure Cookie和响应丢失后内容恢复。投影回归包含旋转、窄屏、CSS缩放、层级接缝、随机落点与连续拖动。

`canvas.dataset.renderStats` 记录真实渲染的滚动窗口帧间隔、主线程提交时间与 draw calls。它不代表GPU完整耗时。验收记录见 [VERIFICATION.md](VERIFICATION.md)。

## 发布

生产独立服务使用 `deploy/` 中的 systemd 与 Nginx 配置：公网入口为 https://39.96.206.228:8448/christmas/ ，上游仅监听127.0.0.1:8809，数据单独保存于 `/var/lib/christmas-tree`。发布目录为 `/var/www/christmas-tree/releases/<version>`，通过 `current` 软链接切换版本。复用服务器已有证书和续期机制。

```sh
node christmas/release.mjs /tmp/naiwa-christmas-release
```

生成只含本项目运行文件、原有角色素材、锁定的Three.js依赖与SHA256清单的发布包。上传后先验证清单，再 `npm ci --omit=dev --ignore-scripts`。首次发布创建专用用户 `christmas-tree` 及其数据目录，安装 unit，并在现有HTTPS8448 server中include独立的christmas-tree.conf位置片段（仅匹配/christmas/）；`nginx -t`通过后才reload。更新或回滚仅切换本服务的current并重启本服务，保留数据目录。

GitHub调研与设计记录见 [DESIGN.md](DESIGN.md)。本项目未复制调研项目的源码和图片。Three.js为MIT许可，依赖包内含LICENSE；八音盒实时合成公有领域《Jingle Bells》旋律。
