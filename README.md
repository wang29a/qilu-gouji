<p align="center">
  <img src="./docs/images/logo.webp" width="104" alt="齐鲁够级">
</p>

<h1 align="center">齐鲁够级</h1>

<p align="center">山东六人扑克游戏。三人一联邦，隔座是队友，正对面是对头。</p>

<p align="center">
  <strong>下载单机版</strong>　<a href="https://github.com/wang29a/qilu-gouji/releases/download/desktop-v1.0.0/QiluGouji-1.0.0-Windows-x64.zip">Windows 1.0.0</a>　·　<a href="https://github.com/wang29a/qilu-gouji/releases/download/desktop-v1.0.0/QiluGouji-1.0.0-macOS-Universal.zip">macOS 1.0.0</a>　·　<a href="https://github.com/wang29a/qilu-gouji/releases/download/android-v1.0.1/QiluGouji-1.0.1-arm64.apk">Android 1.0.1</a>
</p>

<p align="center">
  <a href="#下载安装">安装说明</a>　·　<a href="#网页版联机">网页版联机</a>　·　<a href="https://github.com/wang29a/qilu-gouji/releases">全部版本</a>
</p>

![明湖春晓牌桌上，对头打出三张 J，玩家选中了三张 Q](./docs/images/metal-table.webp)

## 开一局

打开单机版，点「快速开局」，五位电脑牌友就坐齐了。对局自动保存在这台设备上，中途离桌可以选「存档返回」，下次点「继续比赛」接着打。

想按家乡的规矩玩，先到「对局设置」选打法。山东竞技有「单 3 单 4」和「去 4 留 3」两种，还可以选青岛传统、济南特色或极速休闲。四副牌、六副牌都能打，电脑难度从新手到大师共四档。

**对头出了三张 J，手里的三张 Q 要不要接？** 打完这局，打开「逐手复盘」，点「我的决策」回到这手牌，看看另外五家当时还剩什么。选「从此重打」就能试试另一种走法，不会改动原来的比分和进贡关系。

![逐手复盘，可以对照六家余牌和右侧的出牌记录](./docs/images/replay.webp)

## 下载安装

**Windows 10 / 11（x64）**　完整解压 ZIP，打开文件夹里的 `QiluGouji.exe`。请把 `assets` 文件夹和程序放在一起。

**macOS 13 及以上**　解压后把「齐鲁够级 Metal」拖进「应用程序」。Apple 芯片和 Intel Mac 共用一个安装包。

**Android 8.0 及以上（ARM64）**　下载 APK 后在手机上安装。横竖屏都能玩，手指划过手牌就能连续选牌。

单机版无需联网，存档保存在本机。首次安装前可查看[电脑端系统要求与签名说明](https://github.com/wang29a/qilu-gouji/releases/tag/desktop-v1.0.0)或[安卓端安装与更新说明](https://github.com/wang29a/qilu-gouji/releases/tag/android-v1.0.1)。

## 网页版联机

和朋友一起玩，大家进入同一个网页版大厅。房主建桌后，复制邀请链接发给朋友，或让他们输入房号。开局前可以换座，想和朋友组联邦就坐 1、3、5 号位或 2、4、6 号位。凑不齐六人，房主可以点「AI 补位」。

<p align="center">
  <a href="./docs/images/minghu.webp"><img src="./docs/images/minghu.webp" width="49%" alt="网页版登录页，明湖春晓"></a>
  <a href="./docs/images/taishan.webp"><img src="./docs/images/taishan.webp" width="49%" alt="网页版登录页，泰山月夜"></a>
</p>

<details>
<summary>在本机运行网页版</summary>

准备 Node.js 22 或更高版本和 pnpm 11，在仓库根目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

在本机浏览器打开 [http://localhost:5173](http://localhost:5173)。跨设备联机时，所有人都需要能访问同一台服务器。

</details>

## 开发与素材

网页版和单机版共用 TypeScript 规则引擎与 AI。单机版使用 Rust 和 wgpu 绘制牌桌。查看[桌面版构建说明](https://github.com/wang29a/qilu-gouji/blob/desktop-v1.0.0/apps/rust-mac/README.md)、[安卓版构建说明](https://github.com/wang29a/qilu-gouji/blob/android-v1.0.1/apps/android/README.md)、[系统架构](./docs/ARCHITECTURE.md)、[AI 策略与评测](./docs/ai-strategy.md)或[贡献指南](./CONTRIBUTING.md)。

[齐鲁风物牌面](./docs/images/deck.webp) · [齐鲁名人图鉴](./docs/court.md) · [场景插画](./docs/minghu-background.md) · [头像](./apps/web/src/assets/avatars.md) · [配乐与语音](./apps/web/src/assets/audio/README.md)

代码采用 [MIT 许可](./LICENSE)。Ma Shan Zheng 和 Latin Modern Roman 字体分别遵循 [SIL OFL 1.1](./apps/web/public/MaShanZheng-OFL.txt) 和 [GUST 字体许可](./apps/web/public/GUST-FONT-LICENSE.txt)。
