# 报牌录音

语音文件随网站一起部署，浏览器直接播放，不使用文字转语音，不变调、不加速。音乐与操作音效仍由原来的 WebAudio 模块播放。

## 中文报牌

吃、碰、杠、胡、自摸来自 [Vodka0629 / Mahjong-2020](https://github.com/vodka0629/Mahjong-2020/tree/06bfdfda094617033ed7e6ebabae7fd5e9ded8b9/resource/sound)。下载了仓库内现成的 MP3，保留原始音频内容；原文件分别为 `chow.mp3`、`pong.mp3`、`kong.mp3`、`girl_hu.mp3`、`girl_self_hu.mp3`。

上游仓库以 MIT 许可发布，版权声明见 `voice-v1/LICENSE-Mahjong-2020.txt`。

## 日语报牌

日本立直使用 **ユーフルカ / YouFulca** 的[游戏用语音素材](https://youfulca.com/2022/08/07/game_narration/)。六段原始 WAV 对应吃、碰、杠、立直、荣和、自摸，转为 MP3 后以原速原调播放。牌桌上的提示仍用汉字，不添加罗马字。

[作者使用条款](https://youfulca.com/kiyaku_jp/)允许在游戏作品中使用和加工素材；版权归作者，不得把素材当作原创作品，也不得另行打包为音效库分发。本项目只将其用作游戏运行资源。

日麻自动使用日语，川麻和国标自动使用普通话。切换玩法会停止旧语音并清空队列，不会继续播上一种语言。

原始下载地址、文件哈希和时长分别见 `voice-v1/sources.json`、`voice-ja-v1/sources.json`。
