<p align="center">
  <img src="./docs/images/logo.webp" width="128" alt="齐鲁够级 Logo，金边黑桃中的泰山与明湖">
</p>

<h1 align="center">齐鲁够级 (Qilu Gouji)</h1>

<p align="center">网页六人联机 · Windows、macOS 和 Android 离线单机 · 五种地方规则 · 四档 AI · 逐手复盘</p>

<p align="center">
  <a href="#rust-与-metal-单机版">Rust 单机版</a> · <a href="./apps/rust-mac/README.md">单机版构建与安装</a> · <a href="#网页版快速开始">网页版快速开始</a>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-amber.svg" alt="License: MIT"></a>
  <a href="./apps/rust-mac/"><img src="https://img.shields.io/badge/Rust-Metal-865332.svg" alt="Rust + Metal"></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.8-3178C6.svg" alt="TypeScript 5.8"></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-%3E%3D22-339933.svg" alt="Node.js ≥ 22"></a>
</p>

![Rust 单机版实机画面，明湖春晓牌桌上选中三张 Q 跟三张 J](./docs/images/metal-table.webp)

## Android 单机版

[下载 Android 1.0.0 安装包](https://github.com/wang29a/qilu-gouji/releases/download/android-v1.0.0/QiluGouji-1.0.0-arm64.apk)，适用于 Android 8.0 及以上的 ARM64 设备。支持横竖屏、触摸选牌和离线续局。早期测试版可保留，两版存档独立。详见[安装和签名说明](./apps/android/README.md)。

## Rust 与 Metal 单机版

[桌面版下载页](https://github.com/wang29a/qilu-gouji/releases/tag/desktop-v1.0.0) 提供 Windows x64 便携包和 macOS 通用包。Windows 版请完整解压后启动 `QiluGouji.exe`。Mac 版兼容 Apple 芯片和 Intel 处理器。详见[安装、存档与构建说明](./apps/rust-mac/README.md)。

在 Mac 上打开「齐鲁够级 Metal」，点「快速开局」就能和五位 AI 打牌。对局和存档都在本机完成，断网也能继续。想换个打法，结算后打开「逐手复盘」，点「我的决策」定位到出牌前，再选「从此重打」。退出练习后，原比分和下一局的进贡关系保持不变。

Rust 通过 winit 处理窗口和输入，通过 wgpu 在 Metal 上绘制牌桌。游戏规则、AI 和手牌交互与网页版共享，Mac 通过系统自带的 JavaScriptCore 在本地运行这些逻辑。Windows 通过 QuickJS 运行相同的逻辑，使用 DirectX 12 或 Vulkan 渲染。

在支持 Metal 的 macOS 13 及以上系统上，按[构建说明](./apps/rust-mac/README.md#如何构建)准备工具，在仓库根目录执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm --filter @gouji/rust-mac package
open "apps/rust-mac/dist/齐鲁够级 Metal.app"
```

构建脚本同时生成适用于当前 Mac 架构的 ZIP，使用本地临时签名。详见[操作与存档说明](./apps/rust-mac/README.md)和 [M5 性能对照](./apps/rust-mac/PERFORMANCE.md)。

## 网页版快速开始

![网页版牌桌，玩家选中三张 Q 跟上三张 J](./docs/images/table.webp)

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
