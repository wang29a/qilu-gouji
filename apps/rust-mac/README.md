# 齐鲁够级 · Windows 与 macOS 单机版

在 [桌面版下载页](https://github.com/wang29a/qilu-gouji/releases/tag/desktop-v1.0.0) 选择对应平台的 ZIP。两端使用同一套 Rust、wgpu、winit 和 TypeScript 游戏代码。Windows 使用 QuickJS 和 DirectX 12 或 Vulkan，Mac 使用 JavaScriptCore 和 Metal。安装后无需联网。

在 Windows 10/11 x64 上完整解压，打开 QiluGouji 文件夹里的 `QiluGouji.exe`。旁边的 `assets` 文件夹需要一起保留。存档在 `%LOCALAPPDATA%\QiluGouji\solo.json`。Windows 版未做 Authenticode 签名。

在支持 Metal 的 macOS 13 或更新系统上，解压后将「齐鲁够级 Metal」移到「应用程序」。通用包支持 Apple 芯片和 Intel。Mac 版采用本地临时签名，未经 Apple 公证。独立存档位于 `~/Library/Application Support/QiluGoujiMetal/solo.json`。首次启动不会自动导入旧版存档。

主菜单支持鼠标和方向键，回车确认，Esc 或鼠标右键逐层返回。有未完成的比赛时，首选项是「继续比赛」。想换规则时，选择「对局设置」或「另开新局」，点击当前玩法可比较五种地方规则。配置新局不会覆盖当前比赛，只有确认重开才会替换旧存档。

点击或划过手牌选牌，按 H 提示、G 选够级牌、Z 撤销、回车出牌，没选牌时按 P 过牌。Esc 先清空可撤销的选牌，再按一次暂停。暂停页可继续对局、看牌局记录、重播当前手牌的发牌动画，或存档返回。结算时按回车进入下一局，Esc 返回主菜单。

从主菜单或暂停页进入「设置」。「游戏」提供智能跟牌、出牌二次确认、发牌和牌桌动画。动画速度只影响演出，出牌速度调节电脑牌友的等待时间。「画面」可以切换场景、桌面、缩放比例、窗口尺寸、全屏、帧率上限和垂直同步。窗口尺寸使用 macOS 逻辑点，全屏跟随当前显示器。关闭垂直同步时优先选用系统支持的非同步显示模式，实际帧率受显示器和系统调度影响。

「声音」可拖动音乐、语音和音效的独立滑块，并单独开关报读等声音。「操作」中点击键位，再按字母、数字或回车即可改键，Esc 取消。恢复默认会重置四页偏好，保留规则、头像和比赛进度。

## 在 Windows 上构建

使用 x64 Windows、Visual Studio 2022 的 C++ 桌面工具和 Windows SDK、Rust MSVC、Node.js 22+、pnpm 11、PowerShell 7.4+ 和 Chrome。仓库根目录运行以下命令。

```powershell
pnpm install --frozen-lockfile
pwsh -File apps/rust-mac/windows/package.ps1
```

脚本将 EXE 和素材放进 `dist/` 下的 ZIP，再解压到含中文的路径，用临时存档运行自动对局、复盘、重打和续局。截图放在 dist 中，供发布前检查。

## 如何构建

需要支持 Metal 的 macOS 13 或更新系统、Rust 和 Cargo、Xcode 命令行工具（含 Swift）、Node.js 22+、pnpm 10+，以及 Chrome 或 Playwright Chromium。可用 `QA_CHROME` 指定浏览器可执行文件。浏览器只在构建和验收时使用。在仓库根目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm --filter @gouji/rust-mac package
open "apps/rust-mac/dist/齐鲁够级 Metal.app"
```

在 Apple 芯片 Mac 上准备通用版时，先用 `rustup target add x86_64-apple-darwin` 安装另一个架构的标准库，再从仓库根目录执行 `bash apps/rust-mac/package.sh --universal`。Intel Mac 对应的目标是 `aarch64-apple-darwin`。

默认构建脚本会在 `apps/rust-mac/dist/` 生成应用和 `Qilu-Metal-<架构>.zip`，按当前 Mac 架构编译，使用本地临时签名，未经公证。构建时从网页素材生成纹理、字体图片和音频，将对局逻辑打包为 `game.js`，另在 `build/` 保存测试用的六副牌存档。只改 Rust 或 Swift 时，可以在本目录执行 `bash package.sh --frozen-assets` 复用上次的素材和脚本。

## 代码分工

`src/main.rs` 处理 winit 窗口、输入、缩放、焦点和定时器。游戏计时和动画计时分离，鼠标移动不会重置 AI 出牌时间。`src/host.rs` 处理事件、返回的绘制指令和原子存档替换。`src/gpu.rs` 管理 Metal 设备与窗口表面。[独立绘制库](../../packages/table-render/src/lib.rs) 和 [着色器](../../packages/table-render/src/table.wgsl) 按原有图层顺序绘制纹理、文字和圆角矩形，复用已上传的图片与字形图片。牌面和牌背按需写入同一张纹理数组，每张牌使用独立图层。相邻的牌和阴影可以一次提交，不会改变遮挡关系。

`menus.ts` 通过单机版 Table 的可选绘制回调定制暂停、声音与对局设置。规则、AI、跟牌、交互、动画、复盘仍由同一套 TypeScript 代码处理。`Mac.swift` 只提供平台服务，包括 JavaScriptCore、原生字体与图片解码、AVFoundation 音频以及测试截图。[TurnMixer.swift](TurnMixer.swift) 将单回合的语音和落牌音效混为一段 PCM 音频。当前版本在事件线程执行 TS 和存档，长时间 AI 运算或磁盘写入仍可能影响响应。

## 与 Web 共同开发

在仓库根目录执行 `pnpm qa:table` 可重新构建网页和 Metal 应用，并用相同牌例对照。测试在本机打开 Chrome 的 PixiJS 预览，把浏览器选牌坐标传给真实 Metal 程序的离屏入口，再比较两端出牌后剩余的每张牌。此测试使用临时存档。运行环境需要上文列出的 Mac 构建工具。

Web 和单机端的逐张发牌、出牌时间、弧线、接触、光晕和回弹统一在 [motion.ts](../../packages/table/src/motion.ts) 中调整。列表排版、滑选与提示也由同一个 [牌桌包](../../packages/table/src/) 提供。Web 继续通过 PixiJS 绘制，Rust 负责 Metal 端。焕新版和 Metal 版都将次要工具收进菜单。网页单人桌由服务器确认暂停，联机桌打开菜单时对局继续。

## 如何复测

完成打包后，可在仓库根目录运行 `pnpm --filter @gouji/rust-mac verify`。这一步需要 Python 3。脚本重新解压 ZIP，验证签名、三个窗口尺寸的菜单、完整托管、复盘重打和存档恢复，并在相同事件下对比 Metal 与 AppKit 两套绘制指令的数量。AppKit 仅用作测试对照，不打入应用。

如需测量性能，在使用 2× 缩放的 Mac 上从本目录运行以下命令，测试约需一分钟。测试自动打开并关闭两个版本的窗口，请保持屏幕点亮且窗口可见。输出位于新建的 `build/ab-*`，各次调用使用专用存档。

```sh
python3 bench/run.py
node ../web/qa/bench-table.mjs
```

若保留了改动前的应用副本，可用 `--before 路径.app` 指定旧版本。用 `--control 路径.app` 指定加载当前素材的旧渲染器，单独比较同画面离屏开销。加上 `--offline-only --cycles 4` 可跳过开窗并轮换顺序做八批回放。Web 脚本使用已构建的网页，记录前一秒 Pixi 的渲染次数及浏览器实际画布像素。

测试先确认安装包和对照端使用相同的 game.js 与素材。Swift 对照端由 `bench/AppKit.swift` 和 `bench/Reference.swift` 编译，使用临时存档和本次素材。两端以反向顺序分别运行两批，固定窗口 1100 × 650 点、2200 × 1300 像素，明湖场景，六副牌，关闭声音。

窗口测试先预热一轮，再对每端每批测五轮重发牌。记录触发后一秒内的动画绘制次数与间隔。AppKit 在 draw 返回时记录，Metal 在 present 调用后记录，均不代表屏幕实际显示时间。内存为每轮约 500 ms 时当前进程的 macOS 物理占用，包含系统向该进程记账的资源，不能当作全部 GPU 显存。剔除被遮挡窗口的轮次并报告数量。

离屏测试回放完全相同的输入和时间戳，逐帧校验指令数量。AppKit 在 2× 位图上下文中绘制并 flush，Metal 绘制到同尺寸纹理并等待 GPU 完成。每批测两次发牌共 120 帧、24 次点选共 72 帧、4 次滑选共 56 帧。点选包括按下、抬起和动画更新，滑选包括按下、拖动和抬起。combinedMs 包含 TS 处理、宿主解析与绘制完成，排除窗口合成与屏幕刷新。renderMs 单独报告绘制耗时。两端都不在计时循环里压缩图片。

本次 [M5 性能报告](PERFORMANCE.md) 提供实测结果。运行打包时使用的 Rust 依赖以 Cargo.lock 为准。当前工具链报告间接依赖 block 0.1.6 存在未来版本兼容警告，现有构建和 Clippy 可通过。
