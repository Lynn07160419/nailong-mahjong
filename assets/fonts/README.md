# 内置中文字体

来源：[Google Fonts / Noto Sans SC](https://github.com/google/fonts/tree/main/ofl/notosanssc)，可变字重 100–900，SIL OFL 1.1；许可证随目录保留。

`noto-sans-sc-ui-v1.woff2` 包含 GB2312 常用一级汉字、项目界面用字及基本标点；`noto-sans-sc-extra-v1.woff2` 包含其余汉字，供玩家昵称等按需加载。通过 `game/fonts.css` 的 Unicode 范围选择，页面不再取用手机系统中文字体。

重建：准备官方 `NotoSansSC[wght].ttf`，安装 fonttools、brotli，再运行 `python3 scripts/build-fonts.py /path/to/NotoSansSC[wght].ttf`。字体文件长期缓存，正式发布后若修改内容应提升文件名版本并同步 CSS。
