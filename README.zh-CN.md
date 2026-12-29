# Termvale

[English](README.md) | **简体中文**

基于 Rust、Tauri v2、React 19 与 xterm.js v6 构建的跨平台 SSH 终端、双栏 SFTP 与服务器实时监控工作台，支持 **Windows x64** 与 **Android（`arm64`）**。

![Termvale 系统监控界面](docs/images/desktop-monitor.png)

## 下载

- [Windows x64 安装版](https://github.com/cocosai/Termvale/releases/latest/download/Termvale-Windows-x64-Setup.exe)
- [Windows x64 便携版](https://github.com/cocosai/Termvale/releases/latest/download/Termvale-Windows-x64.zip)
- [Android arm64 APK](https://github.com/cocosai/Termvale/releases/latest/download/Termvale-Android-arm64-release.apk)
- [版本说明](https://github.com/cocosai/Termvale/releases/latest)

## 核心功能

- **主机管理与配置迁移**：多云宫格/列表双视图、快速粘贴 `ssh` 命令解析、`ProxyJump` / `SOCKS5` / `HTTP CONNECT` 代理、OpenSSH / Xshell / MobaXterm / JSON / CSV / YAML 批量导入与脱敏导出。
- **多页签终端工作区**：拖拽排序、水平/垂直分屏、多会话广播、历史检索、断线自动重连、自定义快捷键、10 套明暗配色、8 款离线等宽字体、不与提示符撞色的语义高亮、命令片段与 `-L` / `-R` / `-D` 端口转发。
- **SFTP 双向文件管理**：本地/远端双栏浏览、桌面框选与资源管理器粘贴上传、目录递归传输进度与取消、在线文本编辑、`chmod` 权限修改，以及 Android SAF 存储授权读写。
- **服务器实时监控**：免装服务端插件，直连 SSH 采集 CPU、内存、磁盘、网络、系统服务、进程列表与 Docker 容器，内置离线 MaxMind 出口国家库（可选开启 `ipinfo.io` 城市与运营商查询）。
- **密钥库与加密备份**：生成/导入 SSH 密钥（`Ed25519`、`ECDSA`、`RSA`）、TOFU 主机指纹信任校验、本地凭据 **AES-256-GCM**（Windows DPAPI 保护）加密存储，以及 **Argon2id + AES-256-GCM** 全量 `.aether` 加密备份。
- **外观定制与移动端适配**：深浅主题极性联动、5 套随强调色变化的桌面/任务栏图标、按比例 1:1 预览的自定义壁纸、启动过渡动画、Android 状态栏安全区内边距与触控扩展按键条。

## 界面预览

### 桌面端（`Windows x64`）

#### 终端与语义语法高亮

![Termvale 终端工作区](docs/images/desktop-terminal.png)

#### SFTP 双栏传输

![Termvale SFTP 文件管理](docs/images/desktop-sftp.png)

#### 晨雾浅瓷浅色主题

![Termvale 浅色主题主机页](docs/images/desktop-hosts-light.png)

#### 终端配色与字体预览

![Termvale 终端样式设置](docs/images/desktop-terminal-syntax.png)

#### 外观主题与强调色

![Termvale 外观设置](docs/images/desktop-appearance-icons.png)

### 移动端与 Android（`arm64`）

#### 终端

<img src="docs/images/mobile-terminal.png" alt="Termvale 移动端终端" width="320">

#### SFTP 文件管理

<img src="docs/images/mobile-sftp.png" alt="Termvale 移动端 SFTP" width="320">

#### 服务器实时监控

<img src="docs/images/mobile-monitor.png" alt="Termvale 移动端监控" width="320">

#### Android 应用

<img src="docs/images/mobile-android-apk.png" alt="Termvale Android 应用" width="320">

## 构建与运行

**环境要求**：Windows 10/11（x64）、Node.js 20+、pnpm、Rust stable（MSVC）、C++ Build Tools、WebView2 Runtime；构建 Android APK 另需 Android SDK/NDK、Java 21 与 `aarch64-linux-android`。

```powershell
pnpm install
pnpm tauri:dev                  # 桌面端开发调试
pnpm dev                        # 浏览器 UI 预览（http://127.0.0.1:1420/）
pnpm tauri:build                # 编译 Windows 发布版与 NSIS 安装包
powershell -ExecutionPolicy Bypass -File scripts/package-windows.ps1  # 打包至 output/
pnpm tauri android init         # 首次 Android 构建
pnpm tauri android build --apk --target aarch64
```

Windows 打包脚本将安装包和便携版 ZIP 输出至 `output/`。Android APK 生成在 `src-tauri/gen/android/app/build/outputs/apk/`，分发前需配置正式签名。

## 安全与许可

- 本地数据目录（`dev.aetherterm.app`）中的密码与私钥均以 **AES-256-GCM**（Windows 下经 DPAPI 保护）加密存储；`.aether` 备份使用 **Argon2id + AES-256-GCM** 加密。
- 内置离线国家库源自 [sapics/ip-location-db](https://github.com/sapics/ip-location-db)，遵循 [PDDL 1.0](https://opendatacommons.org/licenses/pddl/1-0/) 协议。
- 项目源码基于 [MIT License](LICENSE) 开源。
