# 齐鲁够级配音审听

在项目根目录运行 `node scripts/voice-review/serve.mjs`，本机浏览器打开 http://127.0.0.1:41783/ 。页面只读取构建好的审听文件，反馈保存在本机。预览页和返工单不会进入 Web 游戏或 Mac 安装包。关闭服务用 Ctrl+C。

点击任一条即播放。选择「对比」先听上版，再听新版。按 A 听新版，B 听上版。连续试听按当前筛选结果播放。右上角的「演示原声」是之前确认的三手牌，使用游戏的 Mac 混音。审听列表播放单条干声，不含落牌音效。

默认打开「本次」只复听上轮提出问题的片段。只需标记有问题的配音，其他片段听完即可跳过。点「需返工」、点任意问题或填入备注均会标记返工。点「取消返工」可清除该条标记。右上角返工单可回听、复制或导出。服务版按配音版本写入 `apps/rust-mac/build/voice-tuning/studio/review-<版本>.json`。只处理状态为 `redo` 的条目，用 `bank` 和 `key` 对应音频时间表。过牌的键末尾含从零开始的录音序号。

直接打开 `apps/rust-mac/dist/配音审听.html` 可离线使用，不需要安装依赖。离线标记只在当前浏览器保存，返工前请导出 JSON。换浏览器或清除浏览数据前也请导出。

## 本地复建

`node scripts/voice-review/build.mjs` 使用当前的 Web 语音、同一台 Mac 上的上一版归档和美术素材生成自带音频的 HTML。上一版的三套 MP3 和时间表位于 `apps/rust-mac/build/voice-tuning/studio/before`。该目录的同级 `out/changes.json` 记录处理方式，`assets/` 提供打包后的桌面牌面。演示音频为 `apps/rust-mac/build/voice-tuning/demo.wav`。这些是本地构建文件，清理构建目录前应保留归档、审听页和反馈文件。

复听版以 `studio/fixes/original-tickets.json` 中的返工条目为本次列表，比较基准取自 `studio/fixes/before/`。保留原反馈文件，新的反馈单独保存。

`node scripts/voice-review/check.mjs` 用单独的临时目录和端口 41784 检查桌面、窄屏、音频解码、播放切换与标记恢复。它还逐样本比对两版的 304 段音频，确认只改动本次返工的 5 段。它不会修改实际返工单。
