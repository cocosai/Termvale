# Termvale

[English](README.md) | **简体中文**

基于 Rust、Tauri v2、React 19 与 xterm.js v6 构建的跨平台 SSH 终端、双栏 SFTP 与服务器实时监控工作台，支持 **Windows x64** 与 **Android（`arm64`）**。

![Termvale 系统监控界面](docs/images/desktop-monitor.png)

宣传视频和安装包保存在本地 `output/` 目录，该目录被 `.gitignore` 忽略，不会进入 GitHub 仓库。仓库内保留可直接在线查看的产品截图。

---

## 核心功能

- **主机管理与配置迁移**：多云宫格/列表双视图、快速粘贴 `ssh` 命令解析、`ProxyJump` / `SOCKS5` / `HTTP CONNECT` 代理、OpenSSH / Xshell / MobaXterm / JSON / CSV / YAML 批量导入与脱敏导出。
- **多页签终端工作区**：拖拽排序、水平/垂直分屏、多会话广播、历史检索、断线自动重连、自定义快捷键、10 套明暗配色、8 款离线等宽字体、不与提示符撞色的语义高亮、命令片段与 `-L` / `-R` / `-D` 端口转发。
- **SFTP 双向文件管理**：本地/远端双栏浏览、桌面框选与资源管理器粘贴上传、目录递归传输进度与取消、在线文本编辑、`chmod` 权限修改，以及 Android SAF 存储授权读写。
- **服务器实时监控**：免装服务端插件，直连 SSH 采集 CPU、内存、磁盘、网络、系统服务、进程列表与 Docker 容器，内置离线 MaxMind 出口国家库（可选开启 `ipinfo.io` 城市与运营商查询）。
- **密钥库与加密备份**：生成/导入 SSH 密钥（`Ed25519`、`ECDSA`、`RSA`）、TOFU 主机指纹信任校验、本地凭据 **AES-256-GCM**（Windows DPAPI 保护）加密存储，以及 **Argon2id + AES-256-GCM** 全量 `.aether` 加密备份。
- **外观定制与移动端适配**：深浅主题极性联动、5 套随强调色变化的桌面/任务栏图标、按比例 1:1 预览的自定义壁纸、启动过渡动画、Android 状态栏安全区内边距与触控扩展按键条。

---

## 界面预览

### 桌面端（`Windows x64`）

| 终端与语义语法高亮 | SFTP 双栏传输 |
| --- | --- |
| ![Termvale 终端工作区](docs/images/desktop-terminal.png) | ![Termvale SFTP 文件管理](docs/images/desktop-sftp.png) |

| 服务器实时监控 | 晨雾浅瓷浅色主题 |
| --- | --- |
| ![Termvale 系统监控](docs/images/desktop-monitor.png) | ![Termvale 浅色主题主机页](docs/images/desktop-hosts-light.png) |

| 终端配色与字体预览 | 外观主题与强调色 |
| --- | --- |
| ![Termvale 终端样式设置](docs/images/desktop-terminal-syntax.png) | ![Termvale 外观设置](docs/images/desktop-appearance-icons.png) |

### 移动端与 Android（`arm64`）

| 移动端终端 | 移动端 SFTP | 移动端监控 | Android 真机 APK |
| --- | --- | --- | --- |
| ![Termvale 移动端终端](docs/images/mobile-terminal.png) | ![Termvale 移动端 SFTP](docs/images/mobile-sftp.png) | ![Termvale 移动端监控](docs/images/mobile-monitor.png) | ![Termvale Android APK](docs/images/mobile-android-apk.png) |

---

## 构建与运行

**环境要求**：Windows 10/11（x64）、Node.js 20+、pnpm、Rust stable（MSVC）、C++ Build Tools、WebView2 Runtime；构建 Android APK 另需 Android SDK/NDK、Java 21 与 `aarch64-linux-android`。

```powershell
pnpm install
pnpm tauri:dev                  # 桌面端开发调试
pnpm dev                        # 浏览器 UI 预览（http://127.0.0.1:1420/）
pnpm tauri:build                # 编译 Windows 发布版与 NSIS 安装包
powershell -ExecutionPolicy Bypass -File scripts/package-windows.ps1  # 打包至 output/
pnpm tauri android init         # 首次 Android 构建或清理 src-tauri/gen 后执行
pnpm tauri android build --apk --target aarch64
pnpm test
pnpm build
cargo test -p aether-core
```

打包产物输出至 `output/`（`Termvale-Windows-x64-Setup.exe`、`Termvale-Windows-x64.zip`、`Termvale-Windows-x64/Termvale.exe`、`Termvale-Android-arm64-release.apk`）。

---

## 公开仓库与安全说明

- 首次创建 GitHub 仓库时请选择 **空仓库**，不要自动添加 README、`.gitignore` 或 License；本项目已经包含这些文件。
- `output/`、`dist/`、`target/`、`node_modules/`、`.playwright-cli/` 等目录只用于本机开发或打包，已加入忽略规则。
- `.env*`、SSH 私钥、证书、`.aether` 加密备份、本地数据库和日志不会提交；如需提供配置模板，请使用 `.env.example`，不要放入真实值。
- Android 发布包使用项目专用的 release keystore 签名；keystore、密码和 `src-tauri/gen/` 下的本地签名配置不会提交到 GitHub。请备份自己的 keystore，丢失后无法为同一应用更新签名。
- Windows 安装包、便携版和 Android APK 建议作为 GitHub Release 附件上传，不要直接提交到 Git 历史。

---

## 安全与许可

- 本地数据目录（`dev.aetherterm.app`）中的密码与私钥均以 **AES-256-GCM**（Windows 下经 DPAPI 保护）加密存储；`.aether` 备份使用 **Argon2id + AES-256-GCM** 加密。
- 内置离线国家库 `crates/aether-core/src/monitor/server-country.mmdb`（`SHA-256: 1de258eb91ef9a80f702a3aebde49aa6a0c91722847c06b55ecd46964785c279`）源自 [sapics/ip-location-db](https://github.com/sapics/ip-location-db)，遵循 [PDDL 1.0](https://opendatacommons.org/licenses/pddl/1-0/) 协议。
- 项目源码基于 [MIT License](LICENSE) 开源。
