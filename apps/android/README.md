# 齐鲁够级 Android 客户端

从 [GitHub Releases](https://github.com/wang29a/qilu-gouji/releases/tag/android-v1.2.1) 下载 arm64 APK。最低系统版本为 Android 8.0，设备需支持 arm64-v8a 和兼容的 GPU。牌桌、AI、语音和存档都在手机上运行。1.1.0 版增加了 INTERNET 权限，用于[原生好友联机](../../README.md#原生好友联机)。单机模式仍可离线游玩。

正式版的包名为 `com.qilugouji.offline`，可以和早期测试版 `com.qilugouji.local` 并存。两个应用各自存档。请保留仍有未完成对局的旧版。正式版更新时直接安装新版 APK，卸载会删除本机存档。

1.2.1 修复了冷启动时跳过片头的问题。轻触可跳过片头，从后台回到游戏时不会重播。

轻触或划过手牌选牌。系统返回键可以取消选牌、打开暂停菜单或逐层关闭弹窗。横竖屏自动适配。牌下的箭头指向出牌人，头像上的「已出」会一直保留到有人接牌或这轮结束。金色高亮表示轮到谁行动。单机时切到后台会暂停对局。联机时请保持游戏在前台，长时间切到后台可能断线。在暂停页点「存档返回」，下次从首页点「继续比赛」。

## 实现与构建

`Main.java` 管理 SurfaceView、输入、音频、字体和应用私有目录中的原子存档。`src/lib.rs` 在独立线程中用 QuickJS 运行与 Mac 共用的 [TypeScript 入口](../rust-mac/menus.ts)，通过 [wgpu 绘制库](../../packages/table-render) 输出至 Android 原生窗口。浏览器仅在构建素材时使用。

发布机使用 macOS、Xcode、Rust、Node.js 22+、pnpm、Chrome 或 Playwright Chromium、JDK 17、Android SDK Platform 35、Build Tools 35.0.0 及 NDK r29。设置 `ANDROID_HOME`、`ANDROID_NDK_HOME` 和 `JAVA_HOME`。在仓库根目录执行以下命令。

```sh
pnpm install --frozen-lockfile
rustup target add aarch64-linux-android
pnpm android
```

版本来自 Cargo.toml。每次发版递增版本，次版本和补丁号各小于 100。脚本计算版本号、打包、对齐、签名并核对证书指纹、包名和架构，成功后在 `apps/android/dist/` 生成 APK 和 SHA-256 校验文件。运行 `bash apps/android/package.sh --rehearsal` 可在 build 目录生成版本号减一的升级演练包。只在独立测试环境中安装演练包，然后用 `adb install -r` 覆盖安装待发布版本，验证继续比赛和设置。

## 本地试玩与恢复验收

正式包构建后，从仓库根目录运行 `node apps/android/qa-intro.mjs apps/android/dist/QiluGouji-1.2.1-arm64.apk`，在临时 Android 15 模拟器中依次检查制作工具、游戏标志和首页。

选牌结束后单独暂存实体牌编号，出牌仍需本人确认。构建试玩包后，运行 `pnpm qa:android:cold` 测试前台强制停止、覆盖安装和重开后烧牌。可追加 `--against <旧试玩包.apk>` 使用本地同签名旧版做对照。运行 `pnpm qa:android:recovery` 复测后台进程回收、横竖屏、主档损坏和取消恢复。本机保留 1.1.0 安装包时也会用它生成旧存档，拷贝进试玩版并续局。所有操作只在临时模拟器内执行。

六副牌滑选有两组独立测试。用 `pnpm qa:android:touch` 安装当前试玩包和单独的测试程序，在 Android 15 临时模拟器上把合并移动、双指接触、取消滑选和长按看牌送入游戏窗口，再核对实际截图和切到后台后的选牌编号。测试程序仅使用本地试玩证书，单独编译，不进游戏包。用 `pnpm qa:android:swipe` 在模拟器的 QuickJS 上运行 APK 内的脚本，重放横划、原路折返、跨三行和横屏四组手势，输出每步的计时和数据量。

两条命令都可以追加 `--against <本地旧试玩包.apk>`，使用同一个本地签名的两个版本。运行 `node scripts/touch-review.mjs <手势验收目录> <滑选计时目录>` 合看。两组结果会按新旧 APK 的 SHA-256 配对。打开生成的 `touch.html` 可切换素笺和夜色，叠加测试输入轨迹或查看完整截图。报告内嵌原图，可以离线打开。

构建试玩包后，`pnpm qa:android:speech` 在独立的 Android 15 模拟器上恢复对九的牌局，等对手打出对十后立即提示并跟牌。脚本从 `dumpsys audio` 读取游戏进程的播放记录，确认原报牌播放器仍在运行、落牌声已更新，并验证暂停后所有播放器都已释放。设备扬声器和蓝牙耳机的实际延迟需另测。

在仓库根目录运行 `pnpm android:preview` 生成「齐鲁够级 · 棋逢对手」arm64 试玩包。它使用独立包名 `com.qilugouji.offline.preview`，可以和正式版并存，进度各自保存。第一次构建会在忽略提交的 `apps/android/build/preview.p12` 生成开发签名。后续覆盖安装试玩包需要保留这个文件。正式签名仍仅用于正式包和升级演练包。

试玩版会在切后台时记住已选手牌。退出复盘后，可以从「牌友生涯 → 最近牌谱 → 对照」找回这局最近一次打完且有分歧的重打。应用私有目录里保留当前的 `solo.json` 和上一份有效的 `solo.bak`。主存档损坏时可以取消、另开新局或恢复备份。卸载会删除这两份文件。

长按桌心回看，向左滑到本轮，向右滑看前页，松手回桌。首轮有人出牌就能查看。青底标出本轮桌上的牌，金底标出上一轮收牌人。

进贡按点数从大到小分配，还贡按选牌顺序分配。点桌心可以查看每张牌给谁，返回牌桌后可重新选牌，也可点「提示」恢复建议顺序。

在 Apple 芯片 Mac 安装 Android Emulator、platform-tools 和 `system-images;android-35;default;arm64-v8a` 后执行 `pnpm qa:android`。模拟器与编译工具分开安装时，用 `ANDROID_EMULATOR_SDK` 指定带有上述三个组件的 SDK 根目录。脚本创建临时模拟器和独立 adb 服务，只操作该模拟器，结束时清理。验收结果、日志和明暗对照页保留在 `artifacts/acceptance/android-*`。

执行 `pnpm qa:android:paper` 会构建独立的试玩 APK，依次检查明湖随景、泰山随景、泰山素笺和明湖夜色。每组实测回看、滑动、打开贡单、进还贡，再核对存档中的纸色、场景和实际交牌对象。输出的 `panels.html` 可以按背景对照亮暗。

已有本地试玩 APK 时，可用 `pnpm qa:android:peek` 单独检查首轮回看、翻到本轮和滑回前页。脚本在四组场景与纸色下检查当前牌位置及松手后的存档。

用 `pnpm qa:android:marks` 单独检查关键手。脚本在四组场景与纸色下从战报打开逐手复盘，触屏翻页跳到第 176 手。重开列表，点第 169 手右侧的「重打」，再点「返回列表」。第 176 手应保留青底，回车应打开刚才选择的第 169 手。点「改第167手」后，检查底部手牌区从空桌变回出牌前的手牌。点「返回复盘」仍应停在第 169 手。每次重开列表都检查选中行，最后核对原局存档。可以打开验收目录的 `key-hands.html` 对照亮暗两套画面。

用 `pnpm qa:android:ranks` 检查重打对照。临时模拟器逐个点击两栏中的六个名次，核对进度条、当前选中的人和原局存档。第 107 幅同时确定二落和大落，两次点按要停在同一幅，标记分别落到我和鲁班名下。还要从教练推演跳到第 5 幅开点，在重打里核对第 13 幅的开点和第 58 幅的弃点。验收目录按场景和纸色保存截图，`result.json` 记录各入口实际核对过的位置。

用 `pnpm qa:android:tributes` 单独检查进还贡。脚本在明湖与泰山月夜的两套纸色下分别打开贡单，返回牌桌并交牌，按收牌人核对存档里的每一张牌。

用 `pnpm qa:master:android 48 91872264 --against /tmp/old.mjs --identical` 单测大师决策。该命令用 NDK 编译 Rust 的 `measure` 示例，在同样的临时模拟器中调用 QuickJS，无需安装 APK。与 Mac 合并查看时，两端用同一份旧引擎和相同的种子，详见[保存快照和两端对照](../../docs/road-to-2.0.md#大师决策耗时)。安装、存档与界面仍由 `pnpm qa:android` 验收。

如本地保留 `apps/android/dist/QiluGouji-1.1.0-arm64.apk`，脚本会同时安装旧版，用旧版实际生成的存档副本验证续局，检查旧版原文件未变化。没有旧包时结果中 `legacy` 为 `false`。覆盖安装检查针对同一开发签名的试玩包，正式渠道升级仍需单独演练。

## 签名维护

正式签名使用仓库外的 PKCS#12 文件 `~/.local/share/qilu-gouji/android/qilu-release.p12`，别名为 `qilu`。密码保存在 macOS 钥匙串的 `com.qilugouji.offline.release` 项，账户为 `qilu`。构建脚本经标准输入向 apksigner 传递密码。仓库只保存[证书 SHA-256 指纹](release-cert.sha256)。

同机副本位于 `~/Library/Application Support/QiluGoujiAndroid/backup/qilu-release.p12`。请另做离线备份并分开保管密码。迁移发布机时恢复原文件和钥匙串项，文件权限设为 600。不要把密钥或密码放入仓库、构建日志或 Release。已有签名记录时，`init-signing.sh` 会拒绝再次初始化。独立派生版本应先改用自己的应用 ID、密钥位置、钥匙串项和证书指纹。

在下载目录运行 `shasum -a 256 QiluGouji-1.2.1-arm64.apk`，将结果与发布页的 `SHA256SUMS.txt` 核对，用 Android Build Tools 的 `apksigner verify --verbose --print-certs QiluGouji-1.2.1-arm64.apk` 核对签名。详见 [Android 应用签名文档](https://developer.android.com/studio/publish/app-signing)。

### 与 Mac 试玩包联机

开局后短暂断线，保持应用运行，恢复网络后点「回到牌桌」。同一房间的座位会保留，AI 代打的牌不会撤销。应用被系统关闭后无法回座。请确保全桌都已升级到 1.2.0 或 1.2.1。

在同一份代码下先构建 Mac 和 Android 试玩包，运行 `pnpm qa:lan --android`。测试使用临时 Android 15 模拟器和本机 Mac 游戏进程，使用独立的设备桥接服务。房间转发只在本机测试。模拟器按系统手势区设置调整触控位置，检查断线前后手牌和头像、本轮过牌与让牌、托管、战报准备、跨局座位和单机存档。战报截图前还会核对两方分栏、玩家头像和准备状态，以免截到尚未结束的走科动画。测试只用模拟器，实体设备仍需单独验收。
