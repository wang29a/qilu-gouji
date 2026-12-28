# 齐鲁够级单机版

打开应用就能与五位 AI 同桌。点「对局设置」选择地方规则、四副或六副牌、难度和赛制，点「快速开局」发牌。可以点击、横向滑选或用提示选牌。点右上角的山水图标切换五套场景，点速度切换 AI 的等待时间。轮到自己时没有倒计时。其他玩家旁的小标签显示上一手的动作，隐藏剩牌数。

手机横竖屏均按整块屏幕铺满山水，头像、按钮和手牌避开摄像头与底部手势区。安卓默认隐藏系统栏，从屏幕边缘滑动可临时呼出。发牌中点一下即可直接操作，选牌、出牌、收牌、走科和贡牌交接使用独立的绘制时钟。恢复存档不会重播发牌。在「对局设置」中可以关闭动画，保留静态画面。

跟牌时，能直接压过上手的牌会略微抬起。点一下可以按需选出同点的多张牌，手动滑选也能自行组牌。点「选够级牌」快速组牌，点「撤回」撤销一次选择，点「清空」取消当前选择。桌面版可用 H 提示、G 选够级牌、Z 撤回、Enter 出牌、未选牌时按 P 过牌、M 查看记录。Esc 可清空选择、暂停或返回。点「重发牌」可以重看发牌动画，牌序和进度不变。

在「对局设置」中打开「声音设置」，可分别调整出牌报读、过牌报读、牌友台词、桌面音效和背景音乐，选择 A 读「尖」或「帽」。牌桌上的喇叭用于快速静音。

每次有效操作后自动保存一个本地牌局，下一次启动在大厅点「继续比赛」。点「另开新局」并确认会覆盖原比赛。修改玩法和头像在新比赛生效。本次更新（安卓 1.2）后新发的牌局结算后可以「逐手复盘」，用「我的决策」定位到自己出牌前，再点「从此重打」。退出重打后会回到原战报，原积分和下一局的进贡关系保持不变。旧存档能接着玩，缺少完整牌谱的那一局只能查看记录。继续下一局会替换本局的复盘。单机版只在设备上保存进度，未接入联网房间、账号同步或在线排名。

## 安装

从 GitHub 获取源码后，请先按下方的[构建说明](#从源码构建)生成目标平台的程序。构建结果放在本目录的 `dist` 下。

Mac 解压 `Qilu-macOS.zip` 后运行「齐鲁够级.app」，支持 macOS 13 及以上的 Apple Silicon 与 Intel。Windows x64 直接运行 `windows/QiluGouji.exe`，已包含 .NET 运行时。Mac 使用本地临时签名，未公证，Windows 文件未签名。

安卓 8 及以上可用 `Qilu-Android.apk` 测试。测试签名密钥保存在构建机的 `build/local-test.jks`，再次打包时沿用这个文件才能覆盖安装并保留存档。请勿公开密钥或用它发布商店版。

iPhone 解压 `Qilu-iPhone-Xcode.zip` 后，在 Mac 上用 Xcode 打开 `iOS/QiluGouji.xcodeproj`，在 Signing & Capabilities 里选择自己的 Team。如包标识已被占用，改用唯一的 Bundle Identifier。选中连接的 iPhone 并运行。最低系统为 iOS 16。压缩包内已包含素材和引擎，工程需要签名才能在真机运行。

## 从源码构建

在仓库根目录使用 Node.js 22+ 与 pnpm 10+ 准备资源。生成纹理时调用本机 Chrome 或 Playwright Chromium，必要时通过 `QA_CHROME` 指定可执行文件路径。导出过程直接读取仓库里原有的牌面、头像、录音、场景和字体。改动游戏代码或素材后需重新执行准备命令。

```sh
pnpm install --frozen-lockfile
pnpm --filter @gouji/native prepare-assets
```

按目标平台选择相应命令。Apple 构建使用 Xcode 和 Swift，生成 iOS 工程另需 XcodeGen。Windows 需要 .NET 11 SDK。安卓脚本使用 Bash、JDK 17 或更高版本、Android SDK 35、Build Tools 35.0.0、curl、shasum、zip 和 unzip。可设置 `ANDROID_HOME`，或分别指定 `ANDROID_JAR` 和 `BUILD_TOOLS`。首次构建会从 Maven Central 获取固定版本的 QuickJS 并校验摘要。

```sh
pnpm --filter @gouji/native mac
pnpm --filter @gouji/native windows
pnpm --filter @gouji/native android
pnpm --filter @gouji/native ios
```

## 运行与验证

四端共享仓库的规则引擎、AI、跟牌判断、手牌布局和触控逻辑。Apple 用 JavaScriptCore 执行本地逻辑，AppKit 或 UIKit 负责窗口和绘制。Windows 采用 Jint 和 WinForms，安卓使用 QuickJS 和 Canvas。游戏运行时无需浏览器、WebView、Node 或本地端口。苹果设备的存档位于应用支持目录内的 `QiluGouji/solo.json`，Windows 使用 `%LOCALAPPDATA%\QiluGouji\solo.json`，安卓使用应用私有目录下的 `files/solo.json`。

仓库根目录执行 `pnpm qa` 可检查规则、交互和网页端回归。该命令包括单机逻辑测试，平台安装包须独立验证。已生成 Mac 应用后，可在本目录运行下列检查。Apple 检查用临时存档，包含重启恢复、两局加速托管、复盘重打、单回合混音和离屏重绘采样。固定牌例来自网页焕新版的同一副牌，`same-*.png` 及 `picked-*.png` 可与网页验收目录下相应的 `exp-*.png` 对照。Jint 检查只运行 Windows 所用的游戏逻辑。两项检查都不能代替目标设备上的图形和输入延迟测试。

```sh
node tests/fixtures.mjs
swiftc -swift-version 5 -O -parse-as-library apple/Game.swift tests/apple.swift -o build/qa
build/qa build/qa-out "$PWD/dist/齐鲁够级.app/Contents/Resources/assets" "$PWD/build/browser-fixtures"
dotnet run --project tests/managed -c Release -- "$PWD/build/assets/game.js"
```
