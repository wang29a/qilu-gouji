<p align="center">
  <img src="./docs/images/logo.webp" width="104" alt="齐鲁够级">
</p>

<h1 align="center">齐鲁够级</h1>

<p align="center">山东六人扑克游戏。三人一联邦，隔座是队友，正对面是对头。</p>

<p align="center">
  <strong>下载游戏</strong>　<a href="https://github.com/wang29a/qilu-gouji/releases/download/v1.2.0/QiluGouji-1.2.0-Windows-x64.zip">Windows 1.2.0</a>　·　<a href="https://github.com/wang29a/qilu-gouji/releases/download/v1.2.0/QiluGouji-1.2.0-macOS-Universal.zip">macOS 1.2.0</a>　·　<a href="https://github.com/wang29a/qilu-gouji/releases/download/android-v1.2.1/QiluGouji-1.2.1-arm64.apk">Android 1.2.1</a>
</p>

<p align="center">
  <a href="#下载安装">安装说明</a>　·　<a href="#原生好友联机">原生好友联机</a>　·　<a href="#网页版联机">网页版联机</a>　·　<a href="https://github.com/wang29a/qilu-gouji/releases">全部版本</a>
</p>

![明湖春晓牌桌上，对头打出三张 J，玩家选中了三张 Q](./docs/images/metal-table.webp)

## 开一局

打开游戏，点「快速开局」，五位电脑牌友就坐齐了。对局自动保存在这台设备上，中途离桌可以选「存档返回」，下次点「继续比赛」接着打。

想按家乡的规矩玩，先到「对局设置」选打法。山东竞技有「单 3 单 4」和「去 4 留 3」两种，还可以选青岛传统、济南特色或极速休闲。四副牌、六副牌都能打，电脑难度从新手到大师共四档。

**对头出了三张 J，手里的三张 Q 要不要接？** 打完这局，打开「逐手复盘」，点「我的决策」回到这手牌，看看另外五家当时还剩什么。选「从此重打」就能试试另一种走法，不会改动原来的比分和进贡关系。

![逐手复盘，可以对照六家余牌和右侧的出牌记录](./docs/images/replay.webp)

打到四户乱缠，桌面版会在牌桌上方显示题字。留意头像下的余牌，哪家只剩一两张，一眼就能看到。每局结束后，点「六家手牌」查看这一局大家拿到的牌。

## 闯江湖，打擂台

从主菜单进入「山东够级江湖」，或在网页大厅点「江湖」，从村头一路打进齐鲁名人堂。每站赢下整场，就能收集一件纪念物。结算时点「私人教练」，从自己打过的牌里挑最多三手，看换一种出法会怎样，再点「重练此手」回到当时的牌桌。两路各推演一次，重练不影响战绩。

大厅点「守擂」，单机主菜单点「齐鲁守擂」。无尽模式从三盏灯开始，每五擂遇到名家联邦。守过这一擂可以补灯、领护灯符或者点将。每日同牌挑战按北京时间零点换牌，所有人同一擂使用相同的初始牌序和阵容。上一局进还贡会影响本局手牌。三灯尽灭后打开「全程教练」，可以从整次挑战里挑出的关键手重新练习。

[守擂、赛程和教练说明](./docs/roadmap.md) · [高手、大师换边对照](./docs/ai-strategy.md)

## 下载安装

**Windows 10 / 11（x64）**　完整解压 ZIP，打开文件夹里的 `QiluGouji.exe`。请把 `assets` 文件夹和程序放在一起。

**macOS 13 及以上**　解压后把「齐鲁够级 Metal」拖进「应用程序」。Apple 芯片和 Intel Mac 共用一个安装包。

**Android 8.0 及以上（ARM64）**　下载 APK 后在手机上安装。横竖屏都能玩，手指划过手牌就能连续选牌。

单机模式可以离线玩，存档保存在本机。Android 用户直接覆盖安装即可，卸载会删除存档。详见[系统要求与签名说明](https://github.com/wang29a/qilu-gouji/releases/tag/v1.2.0)。

## 原生好友联机

电脑和安卓手机都可以加入同一桌，请大家使用同一版本。原生牌桌由房主设备运行，无需单独启动服务器，与网页版大厅相互独立。

房主先在「对局设置」选好规则、副数和 AI 难度，返回主菜单点「好友联机 → 创建牌桌」。把候场页的地址和六位房码告诉牌友。如果电脑有多张网卡，点「切换网卡」找到和朋友同一局域网的 IPv4 地址。朋友在「好友联机 → 加入牌桌」输入地址和房码。只填 IP 时默认使用端口 `37655`。如系统询问网络权限，请允许在当前局域网连接。连不上时先检查设备是否在同一网络、访客 Wi-Fi 是否隔离设备，以及房主防火墙是否允许游戏接收 TCP 连接。

候场页同列是队友，客人可以点空位换座。两到六人都能开局，房主点「开始对局」后空位由 AI 补齐。联机时菜单不会暂停牌局。请让房主设备保持唤醒，手机请保持前台运行。客人短暂离线时由 AI 代打。保持游戏运行，网络恢复后点「回到牌桌」即可回到原座位。AI 已出的牌会保留。房主退出即解散。联机对局不覆盖单机进度，也不计入单机生涯。

**跨网联机**时，房主可自行用组网工具，或将外部 TCP 端口转发到房主设备的 TCP `37655`。穿透客户端和游戏运行在同一台电脑时，目标可填 `127.0.0.1:37655`。朋友填写实际分配的外网地址和端口，例如 `play.example.com:23456`，再输入同一房码。支持 IPv4 和能解析到 IPv4 的域名，HTTP 代理和网页链接无法直接使用。游戏不会自动开通公网映射。联机协议采用明文 TCP，房码仅供入桌验证，建议使用带加密和访问控制的私有网络，仅与信任的朋友联机，用完关闭转发。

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

网页版和客户端共用 TypeScript 规则引擎与 AI。客户端使用 Rust 和 wgpu 绘制牌桌。查看[桌面版构建说明](./apps/rust-mac/README.md)、[安卓版构建说明](./apps/android/README.md)、[系统架构](./docs/ARCHITECTURE.md)、[AI 策略与评测](./docs/ai-strategy.md)或[贡献指南](./CONTRIBUTING.md)。

[齐鲁风物牌面](./docs/images/deck.webp) · [齐鲁名人图鉴](./docs/court.md) · [场景插画](./docs/minghu-background.md) · [头像](./apps/web/src/assets/avatars.md) · [配乐与语音](./apps/web/src/assets/audio/README.md)

代码采用 [MIT 许可](./LICENSE)。Ma Shan Zheng 和 Latin Modern Roman 字体分别遵循 [SIL OFL 1.1](./apps/web/public/MaShanZheng-OFL.txt) 和 [GUST 字体许可](./apps/web/public/GUST-FONT-LICENSE.txt)。
