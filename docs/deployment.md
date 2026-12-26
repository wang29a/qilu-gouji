# 齐鲁够级服务器发布

当前生产环境由 Nginx 提供静态资源并转发 API 与 WebSocket，systemd 的 gouji 服务运行 Node 24。前后端都由发布机本地打包。GitHub 的 CI 负责代码检查，推送 GitHub 不会更新服务器。

在已配置的发布机进入项目根目录。执行 `pnpm release:check` 可只读检查当前版本、文件清单、进程、公开房间和后端连接数。获得上线授权后执行 `pnpm release:prod`。它发布当前工作区，包括未提交的新源码，因此应先核对 `git status --short`。命令运行期间请不要继续修改代码或并发构建。

发布机需要项目依赖、Chrome 或 Chromium、Python 3、OpenSSH、curl、tar 和 shasum。本机 `.env.gouji-ssh` 是独立的 OpenSSH 配置，别名为 gouji-prod。迁移发布机时需重新配置 HostName、User、IdentityFile、UserKnownHostsFile 与 HostKeyAlias，核实服务器主机密钥，使用严格校验和 BatchMode。该文件已由 .gitignore 排除。生产主机需要现有的 /opt/gouji 目录结构、/var/lib/gouji/data/gouji.db 和发布账户的管理权限。

发布命令检查线上状态，执行完整验收，使用生产版 web/dist 和 esbuild 打包的 server.mjs，校验源码指纹及上传包。远端在独立版本目录保留旧页面需要的资源，验证文件摘要，把线上 SQLite 一致性备份保留在 /opt/gouji/backups，随后用隔离的备份副本启动候选版本。切换前重新检查当前版本、公开房间及 3001 端口连接数。发现活动连接就停止，不主动踢人。在线检查是瞬时采样，无法保证检查和重启之间没有新连接，也无法识别所有已离线但仍在留座的私人桌。

`/opt/gouji/current` 通过符号链接原子切换，随后重启 gouji。切换期间的服务、源站资源、鉴权或数据库检查失败会尝试回切旧代码，不会用旧数据库覆盖新数据。若未来引入不兼容的数据迁移，应先单独设计迁移和恢复方案。终端出现 PUBLISHED 后还会从发布机检查公网首页、规则页、主脚本、样式和健康接口。公网检查失败不会自动回切，应先执行 `pnpm release:check` 核实实际版本。成功时最后一行会显示「已验证」、网址和版本目录。旧版本和备份均保留，后续维护时留意磁盘空间。
