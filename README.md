# Termvale

**English** | [简体中文](README.zh-CN.md)

Cross-platform SSH terminal, dual-pane SFTP manager, and live server monitor built with Rust, Tauri v2, React 19, and xterm.js v6 for **Windows x64** and **Android (`arm64`)**.

![Termvale system monitor](docs/images/desktop-monitor.png)

Promotional videos and packaged binaries are kept in the local `output/` directory. That directory is ignored by `.gitignore`, while the repository keeps product screenshots that render directly on GitHub.

---

## Features

- **Hosts & Config Portability**: Multi-cloud grid/list inventory, quick SSH command parsing, `ProxyJump` / `SOCKS5` / `HTTP CONNECT`, OpenSSH / Xshell / MobaXterm / JSON / CSV / YAML import, and sanitized config export.
- **Terminal Workspace**: Draggable tabs, split panes, session broadcast, scrollback search, auto-reconnect, customizable shortcuts, 10 dark/light presets, 8 bundled monospace fonts, context-aware syntax highlighting, snippets drawer, and `-L` / `-R` / `-D` port tunnels.
- **SFTP File Manager**: Dual-pane browsing, desktop marquee selection, Windows Explorer paste-to-upload, directory transfers with progress/cancellation, built-in remote editor, `chmod`, and Android SAF storage integration.
- **Live Server Monitor**: Direct SSH telemetry (CPU, memory, disk, network, services, processes, Docker containers) without remote installation, paired with offline MaxMind country Geo-IP (`server-country.mmdb`) and optional `ipinfo.io` lookup.
- **Vault & Security**: SSH key generation/import (`Ed25519`, `ECDSA`, `RSA`), TOFU host-key verification, **AES-256-GCM** credential storage (DPAPI-protected key seed on Windows), and **Argon2id + AES-256-GCM** `.aether` encrypted backups.
- **UI & Mobile Adaptation**: Dark/Light polarity sync, 5 theme-reactive desktop/taskbar icon styles, 1:1 scaled custom wallpapers, launch choreography, Android edge-to-edge safe-area insets, and mobile extra-keys bar.

---

## Screenshots

### Desktop (`Windows x64`)

| Terminal & Syntax Highlighting | Dual-Pane SFTP |
| --- | --- |
| ![Termvale terminal workspace](docs/images/desktop-terminal.png) | ![Termvale SFTP workspace](docs/images/desktop-sftp.png) |

| Live System Monitor | Porcelain Light Hosts |
| --- | --- |
| ![Termvale system monitor](docs/images/desktop-monitor.png) | ![Termvale light hosts inventory](docs/images/desktop-hosts-light.png) |

| Terminal Palettes & Fonts | Appearance & Theme Sync |
| --- | --- |
| ![Termvale terminal styling](docs/images/desktop-terminal-syntax.png) | ![Termvale appearance settings](docs/images/desktop-appearance-icons.png) |

### Mobile & Android (`arm64`)

| Mobile Terminal | Mobile SFTP | Mobile Monitor | Android APK |
| --- | --- | --- | --- |
| ![Termvale mobile terminal](docs/images/mobile-terminal.png) | ![Termvale mobile SFTP](docs/images/mobile-sftp.png) | ![Termvale mobile monitor](docs/images/mobile-monitor.png) | ![Termvale Android APK](docs/images/mobile-android-apk.png) |

---

## Build & Artifacts

**Requirements**: Windows 10/11 (x64), Node.js 20+, pnpm, Rust stable (MSVC), C++ Build Tools, WebView2 Runtime; Android SDK/NDK + Java 21 + `aarch64-linux-android` for APK builds.

```powershell
pnpm install
pnpm tauri:dev                  # Desktop dev mode
pnpm dev                        # Browser UI preview (http://127.0.0.1:1420/)
pnpm tauri:build                # Windows release executable + NSIS installer
powershell -ExecutionPolicy Bypass -File scripts/package-windows.ps1  # Package output/
pnpm tauri android init         # First Android build or after removing src-tauri/gen
pnpm tauri android build --apk --target aarch64
pnpm test
pnpm build
cargo test -p aether-core
```

Generated installers, portable binaries, and release-signed Android builds are placed under `output/` (`Termvale-Windows-x64-Setup.exe`, `Termvale-Windows-x64.zip`, `Termvale-Windows-x64/Termvale.exe`, `Termvale-Android-arm64-release.apk`).

---

## Public Repository & Security

- Create the first GitHub repository as an **empty repository**. Do not auto-create a README, `.gitignore`, or license because this project already contains them.
- `output/`, `dist/`, `target/`, `node_modules/`, and `.playwright-cli/` are local development or packaging directories and are ignored.
- `.env*`, SSH private keys, certificates, `.aether` encrypted backups, local databases, and logs are excluded. Use `.env.example` for a template without real values.
- The Android release build is signed with a dedicated release keystore. Keep the keystore and passwords outside Git; losing the keystore prevents future updates to the same Android application.
- Upload Windows installers, portable builds, and Android APKs as GitHub Release assets instead of committing them to Git history.

---

## Security & Licenses

- Local state (`dev.aetherterm.app`) encrypts secrets with **AES-256-GCM** (DPAPI-sealed on Windows); `.aether` backups use **Argon2id + AES-256-GCM**.
- Bundled offline Geo-IP database `crates/aether-core/src/monitor/server-country.mmdb` (`SHA-256: 1de258eb91ef9a80f702a3aebde49aa6a0c91722847c06b55ecd46964785c279`) is licensed under [PDDL 1.0](https://opendatacommons.org/licenses/pddl/1-0/) from [sapics/ip-location-db](https://github.com/sapics/ip-location-db).
- Source code is licensed under the [MIT License](LICENSE).
