# 齐鲁够级 Android 客户端

从 [GitHub Releases](https://github.com/wang29a/qilu-gouji/releases/tag/v1.1.0) 下载 arm64 APK。最低系统版本为 Android 8.0，设备需支持 arm64-v8a 和兼容的 GPU。牌桌、AI、语音和存档都在手机上运行。1.1.0 版增加了 INTERNET 权限，用于[原生好友联机](../../README.md#原生好友联机)。单机模式仍可离线游玩。

正式版的包名为 `com.qilugouji.offline`，可以和早期测试版 `com.qilugouji.local` 并存。两个应用各自存档。请保留仍有未完成对局的旧版。正式版更新时直接安装新版 APK，卸载会删除本机存档。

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

## 签名维护

正式签名使用仓库外的 PKCS#12 文件 `~/.local/share/qilu-gouji/android/qilu-release.p12`，别名为 `qilu`。密码保存在 macOS 钥匙串的 `com.qilugouji.offline.release` 项，账户为 `qilu`。构建脚本经标准输入向 apksigner 传递密码。仓库只保存[证书 SHA-256 指纹](release-cert.sha256)。

同机副本位于 `~/Library/Application Support/QiluGoujiAndroid/backup/qilu-release.p12`。请另做离线备份并分开保管密码。迁移发布机时恢复原文件和钥匙串项，文件权限设为 600。不要把密钥或密码放入仓库、构建日志或 Release。已有签名记录时，`init-signing.sh` 会拒绝再次初始化。独立派生版本应先改用自己的应用 ID、密钥位置、钥匙串项和证书指纹。

在下载目录运行 `shasum -a 256 -c QiluGouji-1.1.0-arm64.apk.sha256` 核对文件，用 Android Build Tools 的 `apksigner verify --verbose --print-certs QiluGouji-1.1.0-arm64.apk` 核对签名。详见 [Android 应用签名文档](https://developer.android.com/studio/publish/app-signing)。
