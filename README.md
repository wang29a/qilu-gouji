<p align="center">
  <img src="./docs/images/logo.webp" width="128" alt="齐鲁够级 Logo，金边黑桃中的泰山与明湖">
</p>

<h1 align="center">齐鲁够级 (Qilu Gouji)</h1>

<p align="center">六人联机 · 离线单机 · 五种地方规则 · 四档 AI · 逐手复盘</p>

<p align="center">
  <a href="#独立单机版">单机版预览</a> · <a href="./apps/native/README.md">单机版构建与安装</a> · <a href="#网页版快速开始">网页版快速开始</a>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-amber.svg" alt="License: MIT"></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.8-3178C6.svg" alt="TypeScript 5.8"></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-%3E%3D22-339933.svg" alt="Node.js ≥ 22"></a>
</p>

![齐鲁风物牌桌试玩，玩家选中三张 Q 跟上三张 J](./docs/images/table.webp)

## 独立单机版

在 Mac、Windows、安卓手机或 iPhone 上，点「快速开局」就能和五位 AI 打牌。单机版无需联网，进度自动保存在当前设备。打到一半退出，下次打开点「继续比赛」就能接着打。

想试试上一局换个打法会怎样？结算后打开「逐手复盘」，用「我的决策」找到当时的手牌，点「从此重打」。退出重打后会回到原战报，比分和下一局的进贡关系都不变。

<p align="center">
  <a href="./docs/images/native-portrait.webp"><img src="./docs/images/native-portrait.webp" width="21%" alt="单机版竖屏夜景，牌桌中央是三张 J"></a>
  <a href="./docs/images/native-review.webp"><img src="./docs/images/native-review.webp" width="73%" alt="单机版横屏复盘，定位到第 12 手后可从此重打"></a>
</p>

仓库提供[四个平台的源码和构建说明](./apps/native/README.md#从源码构建)。构建后可在 `apps/native/dist/` 找到 macOS 应用压缩包、Windows 可执行文件、安卓测试 APK 或需要自行签名的 iPhone 工程。

## 网页版快速开始

需要 Node.js 22+ 和 pnpm 10+。在项目根目录运行以下命令。

```bash
pnpm install
pnpm dev
```

打开 [本地游戏](http://localhost:5173)，输入昵称、选择头像后进入大厅。建房时可选山东竞技、青岛传统、济南特色等打法，使用四副或六副牌。

和朋友玩可以换座组联邦。单人练牌可在大厅选择难度、出牌时间和赛制，点击「快速开局」。需要自定义规则时，在建房页选「单人开局」。单人桌可暂停或存档退出，用同一访客身份在大厅继续比赛。走科后支持 1×、2×、4× 观战和直接结算。

可选无限连局、三局两胜、五局三胜或六局积分赛。比赛中累计双方胜局、积分、连胜和净贡。详见[赛制、存档与后续更新计划](./docs/roadmap.md)。

## 牌谱复盘

在大厅打开「复盘」，逐手查看六家余牌，或直接跳到开点、烧牌、被闷等关键回合。

![复盘第 23 步，李清照打出四张 A，左侧展示六家余牌，右侧列出出牌记录](./docs/images/replay.webp)

## 明湖春晓与泰山月夜

<p align="center">
  <a href="./docs/images/minghu.webp"><img src="./docs/images/minghu.webp" width="49%" alt="明湖春晓日景"></a>
  <a href="./docs/images/taishan.webp"><img src="./docs/images/taishan.webp" width="49%" alt="泰山月夜主题"></a>
</p>

## 文档与许可

[系统架构](./docs/ARCHITECTURE.md) · [AI 策略与评测](./docs/ai-strategy.md) · [场景插画](./docs/minghu-background.md) · [齐鲁风物牌面](./docs/images/deck.webp) · [齐鲁名人图鉴](./docs/court.md) · [头像](./apps/web/src/assets/avatars.md) · [配乐与语音](./apps/web/src/assets/audio/README.md) · [贡献指南](./CONTRIBUTING.md)

代码采用 [MIT 许可](./LICENSE)。字体 Ma Shan Zheng 和 Latin Modern Roman 分别遵循 [SIL OFL 1.1](./apps/web/public/MaShanZheng-OFL.txt) 和 [GUST 字体许可](./apps/web/public/GUST-FONT-LICENSE.txt)。
