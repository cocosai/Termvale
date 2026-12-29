# Termvale

**English** | [简体中文](README.zh-CN.md)

Cross-platform SSH terminal, dual-pane SFTP manager, and live server monitor built with Rust, Tauri v2, React 19, and xterm.js v6 for **Windows x64** and **Android (`arm64`)**.

![Termvale system monitor](docs/images/desktop-monitor.png)

## Download

- [Windows x64 installer](https://github.com/cocosai/Termvale/releases/latest/download/Termvale-Windows-x64-Setup.exe)
- [Windows x64 portable](https://github.com/cocosai/Termvale/releases/latest/download/Termvale-Windows-x64.zip)
- [Android arm64 APK](https://github.com/cocosai/Termvale/releases/latest/download/Termvale-Android-arm64-release.apk)
- [Release notes](https://github.com/cocosai/Termvale/releases/latest)

## Features

- **Hosts & Config Portability**: Multi-cloud grid/list inventory, quick SSH command parsing, `ProxyJump` / `SOCKS5` / `HTTP CONNECT`, OpenSSH / Xshell / MobaXterm / JSON / CSV / YAML import, and sanitized config export.
- **Terminal Workspace**: Draggable tabs, split panes, session broadcast, scrollback search, auto-reconnect, customizable shortcuts, 10 dark/light presets, 8 bundled monospace fonts, context-aware syntax highlighting, snippets drawer, and `-L` / `-R` / `-D` port tunnels.
- **SFTP File Manager**: Dual-pane browsing, desktop marquee selection, Windows Explorer paste-to-upload, directory transfers with progress/cancellation, built-in remote editor, `chmod`, and Android SAF storage integration.
- **Live Server Monitor**: Direct SSH telemetry (CPU, memory, disk, network, services, processes, Docker containers) without remote installation, paired with offline MaxMind country Geo-IP (`server-country.mmdb`) and optional `ipinfo.io` lookup.
- **Vault & Security**: SSH key generation/import (`Ed25519`, `ECDSA`, `RSA`), TOFU host-key verification, **AES-256-GCM** credential storage (DPAPI-protected key seed on Windows), and **Argon2id + AES-256-GCM** `.aether` encrypted backups.
- **UI & Mobile Adaptation**: Dark/Light polarity sync, 5 theme-reactive desktop/taskbar icon styles, 1:1 scaled custom wallpapers, launch choreography, Android edge-to-edge safe-area insets, and mobile extra-keys bar.

## Screenshots

### Desktop (`Windows x64`)

#### Terminal & Syntax Highlighting

![Termvale terminal workspace](docs/images/desktop-terminal.png)

#### Dual-Pane SFTP

![Termvale SFTP workspace](docs/images/desktop-sftp.png)

#### Porcelain Light Theme

![Termvale light hosts inventory](docs/images/desktop-hosts-light.png)

#### Terminal Palettes & Fonts

![Termvale terminal styling](docs/images/desktop-terminal-syntax.png)

#### Appearance & Theme Sync

![Termvale appearance settings](docs/images/desktop-appearance-icons.png)

### Mobile & Android (`arm64`)

#### Terminal

<img src="docs/images/mobile-terminal.png" alt="Termvale mobile terminal" width="320">

#### SFTP

<img src="docs/images/mobile-sftp.png" alt="Termvale mobile SFTP" width="320">

#### Live System Monitor

<img src="docs/images/mobile-monitor.png" alt="Termvale mobile monitor" width="320">

#### Android App

<img src="docs/images/mobile-android-apk.png" alt="Termvale Android app" width="320">

## Build & Artifacts

**Requirements**: Windows 10/11 (x64), Node.js 20+, pnpm, Rust stable (MSVC), C++ Build Tools, WebView2 Runtime; Android SDK/NDK + Java 21 + `aarch64-linux-android` for APK builds.

```powershell
pnpm install
pnpm tauri:dev                  # Desktop dev mode
pnpm dev                        # Browser UI preview (http://127.0.0.1:1420/)
pnpm tauri:build                # Windows release executable + NSIS installer
powershell -ExecutionPolicy Bypass -File scripts/package-windows.ps1  # Package output/
pnpm tauri android init         # First Android build
pnpm tauri android build --apk --target aarch64
```

The Windows packaging script writes the installer and portable ZIP to `output/`. Android APKs are generated under `src-tauri/gen/android/app/build/outputs/apk/`; configure release signing before distributing a build.

## Security & Licenses

- Local state (`dev.aetherterm.app`) encrypts secrets with **AES-256-GCM** (DPAPI-sealed on Windows); `.aether` backups use **Argon2id + AES-256-GCM**.
- The bundled offline Geo-IP database comes from [sapics/ip-location-db](https://github.com/sapics/ip-location-db) and is licensed under [PDDL 1.0](https://opendatacommons.org/licenses/pddl/1-0/).
- Source code is licensed under the [MIT License](LICENSE).
