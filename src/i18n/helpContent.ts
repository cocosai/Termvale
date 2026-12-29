import type { Locale } from "../types/api";

export interface HelpBlock {
  heading: string;
  body: string;
  bullets?: string[];
  code?: string;
}

export interface HelpSection {
  id: string;
  title: string;
  summary: string;
  blocks: HelpBlock[];
}

const HELP_ZH: HelpSection[] = [
  {
    id: "quickstart",
    title: "快速连接、代理与主机管理",
    summary: "支持表单填表、粘贴 SSH 命令识别、多格式配置文件导入、跳板机与代理连接。",
    blocks: [
      {
        heading: "1. 页签工作区 & 智能命令填表",
        body: "点击页签栏的「+」可以搜索已保存主机并新开会话，也可以选择「快速连接」填写地址或粘贴 SSH 命令。终端左侧的主机列表会优先切换到已有连接。最左侧页签显示上次访问的管理页面，例如「主机管理」或「监控」。侧栏可单独收起，重启后保留选择。中键关闭会话，Ctrl+Tab 切换页签。",
        code: `# 均支持直接粘贴自动识别回填：
ssh root@192.168.1.10
ssh -p 2222 -i ~/.ssh/prod_ed25519 ubuntu@10.0.0.5
ssh -l deploy -p2200 203.0.113.10
ssh://admin@server.example.com:2202
sshpass -p 'yourPass' ssh -p 2222 root@10.0.0.8`,
      },
      {
        heading: "2. 跳板机 (ProxyJump) 与 SOCKS5 / HTTP 代理",
        body: "在「新建/编辑主机 → 网络代理 / 跳板机」中，可直接为内网主机配置：",
        bullets: [
          "SSH 跳板机 (Jump Host)：选择已保存的任意堡垒机作为前置跳板（支持级联与循环检测），复用 Rust 原生 direct-tcpip 隧道直达内网目标。",
          "SOCKS5 / HTTP CONNECT 代理：支持填写真实代理主机、端口及可选认证账号密码（加密存储）。",
          "分步连接向导：若目标主机缺少密码/密钥、需要私钥口令、触发 2FA/OTP 二次验证或首次核对指纹，连接弹窗会自动引导完成每一步，而非直接报错中断。",
        ],
      },
      {
        heading: "3. 多格式主机配置导入与分组检索",
        body: "在「主机管理」右上角点击「导入配置」，支持直接选择或粘贴常见配置文件格式（OpenSSH config、.xsh、.json、.csv、.yaml、.ini、.reg、.mxtsessions、.nedb 等），先预览并勾选目标条目再批量入库。支持按云服务商/系统图标自动识别、分组过滤、搜索与分页浏览。",
      },
    ],
  },
  {
    id: "shortcuts",
    title: "终端生产力、分屏、隧道与快捷键",
    summary: "支持分屏对比、广播输入、端口转发隧道、命令片段、会话导出与智能快捷键。",
    blocks: [
      {
        heading: "1. 解决 Linux Ctrl+C 冲突与粘贴保护",
        body: "在 SSH 连接的 Linux/Unix 系统中，Ctrl+C 用于发送 SIGINT (^C) 中断进程。Termvale 同时支持 Bracketed Paste 粘贴保护（防误执行多行脚本）与三种顺手方案：",
        bullets: [
          "智能 Ctrl+C（默认开启）：鼠标选中文字时按 Ctrl+C 直接复制并清除选区；未选中文字时原样发送 ^C 中断信号。",
          "标准方案：Ctrl+Shift+C 复制 / Ctrl+Shift+V 粘贴；轻快 Alt 方案：Alt+C / Alt+V。",
          "右键智能操作：有选区时右键复制，无选区时右键立即粘贴。",
        ],
      },
      {
        heading: "2. 分屏、广播输入、端口转发与命令片段",
        body: "在活跃终端顶部工具栏中，可随时启用以下运维效率工具：",
        bullets: [
          "横/竖分屏对比：同时打开多个会话时，可一键并排或上下分屏对照操作，且切换分屏保留完整滚动历史。",
          "广播输入：在「广播」中勾选接收会话，核对顶部黄色提示中的名称。仅向选中的会话同步键入，切到未选会话、断开接收会话或重连时自动关闭。",
          "隧道：本地转发 (-L) 在本机监听，目标在服务器一侧。远程转发 (-R) 在服务器监听，目标在本机一侧。动态转发 (-D) 在本机提供 SOCKS5。隧道跟随所属会话，断开后需要重新启动。",
          "命令片段：「片段 → 内置命令」可按名称、命令和分类搜索，支持复制、仅填入或另存为个人片段。个人片段可选择自动回车，广播执行前需要确认。",
          "终端查找、导出与自动重连：支持大小写/正则查找与匹配计数、一键导出会话记录 (.log)，以及断线原地指数退避自动重连。",
        ],
      },
      {
        heading: "3. 常用默认快捷键（可在 设置 → 快捷键 自定义）",
        body: "支持一键切换 Standard / Alt / Meta 预设，或点击任意动作录制组合键（内置冲突检测）：",
        bullets: [
          "查找终端内容：Ctrl+Shift+F",
          "展开/收起 SFTP 侧边抽屉：Ctrl+Shift+E",
          "新建会话：Ctrl+Shift+T",
          "切换会话标签：Ctrl+Tab / Ctrl+Shift+Tab",
          "缩放终端字号：Ctrl+= / Ctrl+- / Ctrl+0",
        ],
      },
    ],
  },
  {
    id: "sftp",
    title: "SFTP 文件传输与实时监控",
    summary: "独立数据通道高速传输、文件夹递归上传/下载、在线编辑与 SSH 直连实时监控。",
    blocks: [
      {
        heading: "1. 可视化双栏 SFTP 与侧边抽屉",
        body: "Termvale 复用同一条 SSH 连接（无需二次认证），大文件传输自动开辟独立 SFTP 子通道，传输期间浏览远程目录依然顺滑不卡顿：",
        bullets: [
          "拖拽与批量传输：支持双栏互拖、从系统资源管理器直接拖入远程面板（精确区域命中检测），以及多选批量上传/下载/删除。",
          "完整文件夹支持：支持本地文件夹递归上传与远程文件夹递归下载，实时显示速率并可随时即时取消。",
          "权限矩阵与在线编辑：内置 3×3 可视化 chmod 权限编辑器；双击远程文本/配置文件（≤ 2MB）即可编辑并通过 Ctrl+S 原子保存。",
          "大目录流畅滚动：超过 100 项的远程/本地目录自动启用窗口化虚拟滚动，支持按名称、大小、权限排序。",
        ],
      },
      {
        heading: "2. SSH 直连实时监控、服务与 Docker 面板",
        body: "复用 SSH 通道每 2 秒采集 CPU、内存、网络 I/O、磁盘和进程，并识别服务、Docker 容器与镜像。地区归属默认使用内置 IP 库离线匹配。点击「地区归属」旁的「离线」或前往「设置 → 通用」可开启联网查询，服务器会通过 HTTPS 向 IPinfo 查询出口 IP、城市和运营商。共享出口或代理可能导致结果与实际机房不同。",
      },
    ],
  },
  {
    id: "security",
    title: "密钥库、已知主机与加密备份",
    summary: "纯 Rust 密码学、Windows DPAPI 本机保护、交互式指纹核验与跨设备加密备份。",
    blocks: [
      {
        heading: "1. 密钥生成、编辑与导入",
        body: "在「密钥库」中支持生成 Ed25519、ECDSA P-256 / P-384 / P-521 与 RSA 2048 / 4096 密钥对（可选私钥口令），支持随时编辑名称/注释、重生成或替换私钥 PEM，展示 SHA-256 指纹并一键复制公钥；删除密钥前会自动提示当前引用该密钥的主机数量。",
      },
      {
        heading: "2. 本机保险库与交互式 Known Hosts 核验",
        body: "所有保存的密码、私钥、口令与代理凭据均使用 AES-256-GCM 认证加密保存，主密钥在 Windows 上受系统 DPAPI 保护（Unix 上严格 0600 权限原子落盘）。连接未知主机时弹窗展示 SHA-256 指纹由用户确认信任（交互式 TOFU），若指纹突变将触发红色防中间人告警；所有已信任指纹均可在「设置 → 安全与备份」中随时检索或移除。",
      },
      {
        heading: "3. 跨设备加密备份与恢复 (.aether)",
        body: "前往「设置 → 安全与备份」，设置备份口令即可使用 Argon2id + AES-256-GCM 将全部主机、凭据、密钥与命令片段打包导出为加密 .aether 文件，在新设备上输入同一口令即可安全无损恢复。",
      },
    ],
  },
  {
    id: "diy",
    title: "外观 DIY、日志审计与多端适配",
    summary: "8 套配色 + 全 20 色 ANSI DIY、智能语法高亮、内置等宽字体库与实时日志流。",
    blocks: [
      {
        heading: "1. 外观与终端 DIY 工作室",
        body: "前往「设置 → 外观 DIY / 终端样式」，所有调整均在顶部实时预览卡片中即时反馈，且不会中断已打开的 SSH 会话：",
        bullets: [
          "液态玻璃与主题：深空暗夜 / 晨雾浅瓷一键切换，支持自定义强调色、本地背景图、透明度与毛玻璃模糊度。",
          "全 20 色终端配色与智能高亮：内置 8 套经典配色（含 Tokyo Night、Dracula、Catppuccin 等），支持自由定制前景、背景、光标、选区及全部 16 色 ANSI 调色板；默认开启智能终端语法高亮，无自带配色的命令行提示符、错误与路径也可自动呈现层次色彩。",
          "内置 8 款高颜值等宽字体：JetBrains Mono、Fira Code、IBM Plex Mono、Source Code Pro、Roboto Mono、Inconsolata、Ubuntu Mono、Space Mono 均已内置离线可用，并支持字号、字重、行高、字符间距与回滚行数（1,000–50,000）精细调节。",
          "按需 WebGL GPU 加速：仅当前可见终端持有 WebGL 上下文，同时打开数十个会话也不耗尽 GPU 上下文。",
        ],
      },
      {
        heading: "2. 实时日志流与移动端交互",
        body: "「日志」页通过后端事件流实时推送 SSH、SFTP、密钥与主机操作（单文件 4MB 自动轮转防膨胀），支持筛选与导出 JSON/文本。前端界面已针对窄屏与触控设备适配底部安全区导航及粘滞 CTRL/ALT 辅助键栏（当前预编译发行版为桌面端，Android/iOS 原生打包需初始化移动端 Tauri SDK）。",
      },
    ],
  },
];

const HELP_EN: HelpSection[] = [
  {
    id: "quickstart",
    title: "Quick Start, Proxies & Hosts",
    summary: "Form-first connections, SSH command auto-fill, multi-format imports, and JumpHost/proxy dialing.",
    blocks: [
      {
        heading: "1. Tabbed Workspace & Smart Form Auto-Fill",
        body: "Use + to open a new session with a saved host, or choose Quick Connect to enter an address or paste an SSH command. The terminal sidebar switches to an existing connection when one is available. The first tab returns to your last management view, such as Hosts or Monitor. The sidebar remembers its collapsed state. Middle-click a session to close it or use Ctrl+Tab to cycle tabs.",
        code: `# Paste any of these to auto-fill the form:
ssh root@192.168.1.10
ssh -p 2222 -i ~/.ssh/prod_ed25519 ubuntu@10.0.0.5
ssh -l deploy -p2200 203.0.113.10
ssh://admin@server.example.com:2202
sshpass -p 'yourPass' ssh -p 2222 root@10.0.0.8`,
      },
      {
        heading: "2. ProxyJump Bastions & SOCKS5 / HTTP Proxies",
        body: "Configure direct proxy routing in Add/Edit Host → Network Proxy / Jump Host:",
        bullets: [
          "SSH Jump Host (ProxyJump): chain through any saved bastion host (with cycle protection) over native direct-tcpip tunneling.",
          "SOCKS5 / HTTP CONNECT Proxy: dial targets through corporate or private proxies with optional encrypted authentication.",
          "Step-by-Step Connect Flow: missing credentials, encrypted key passphrases, 2FA/OTP challenges, and unknown host keys are handled interactively inside the modal without failing abruptly.",
        ],
      },
      {
        heading: "3. Multi-Format Config Import & Organization",
        body: "Click Import in Hosts to select or paste supported config file types (OpenSSH config, .xsh, .json, .csv, .yaml, .ini, .reg, .mxtsessions, .nedb, etc.), preview candidates, and selectively import them into groups with automatic provider/OS icon detection.",
      },
    ],
  },
  {
    id: "shortcuts",
    title: "Terminal, Split Pane, Tunnels & Shortcuts",
    summary: "Split panes, broadcast input, -L/-R/-D port forwarding, snippets, transcript export, and smart shortcuts.",
    blocks: [
      {
        heading: "1. Solving Ctrl+C & Bracketed Paste Safety",
        body: "Remote Linux/Unix shells rely on Ctrl+C for SIGINT (^C). Termvale supports Bracketed Paste mode (preventing accidental execution of multi-line pastes) alongside ergonomic copy/paste options:",
        bullets: [
          "Smart Ctrl+C (enabled by default): copies when text is selected; sends SIGINT (^C) when nothing is selected.",
          "Standard preset: Ctrl+Shift+C / Ctrl+Shift+V; Ergonomic Alt preset: Alt+C / Alt+V.",
          "Right-click smart action: copies active selection or pastes immediately.",
        ],
      },
      {
        heading: "2. Split Pane, Broadcast, Tunnels & Snippets",
        body: "Use the session toolbar inside any terminal tab to boost multi-server productivity:",
        bullets: [
          "Split Pane (Horizontal / Vertical): view two active sessions side-by-side or stacked without losing scrollback.",
          "Broadcast sends input to the sessions selected in the toolbar and listed in the amber banner. Leaving the group, losing a recipient or reconnecting stops broadcast.",
          "Tunnels: local (-L) listens locally and forwards to a target on the server side. Remote (-R) listens on the server and forwards to a local target. Dynamic (-D) provides local SOCKS5. Tunnels end on disconnect.",
          "Snippets: search built-in commands by name, category or text, copy or insert them, or save a personal version with optional Auto Enter. Running a snippet across multiple sessions requires confirmation.",
          "Regex/Case Search, Transcript Export & Auto-Reconnect: inspect match counts, export terminal logs (.log), and reconnect dropped sessions in place with exponential backoff.",
        ],
      },
      {
        heading: "3. Default Keybindings (Customizable in Settings → Shortcuts)",
        body: "Switch between Standard / Alt / Meta presets or click any action to record a custom combo with conflict detection:",
        bullets: [
          "Find in terminal: Ctrl+Shift+F",
          "Toggle SFTP side drawer: Ctrl+Shift+E",
          "New session: Ctrl+Shift+T",
          "Cycle tabs: Ctrl+Tab / Ctrl+Shift+Tab",
          "Font zoom: Ctrl+= / Ctrl+- / Ctrl+0",
        ],
      },
    ],
  },
  {
    id: "sftp",
    title: "Visual SFTP & Live Server Monitor",
    summary: "Dedicated transfer channels, recursive folder transfers, inline editor, and direct SSH monitoring.",
    blocks: [
      {
        heading: "1. Dual-Pane SFTP & Side Drawer",
        body: "SFTP multiplexes over your active SSH connection while file transfers open dedicated SFTP channels so directory browsing never stalls during heavy transfers:",
        bullets: [
          "Drag & Drop + Batch Ops: drag between Local and Remote panes, drop files from Explorer/Finder onto the remote pane, or multi-select for batch transfer and delete.",
          "Recursive Folder Transfers: supports uploading local folders and recursively downloading remote folders with live speed & instant cancellation.",
          "3×3 Chmod Matrix & Inline Editor: double-click remote text/config files (up to 2 MB) to edit and save atomically with Ctrl+S.",
          "Virtualized Large Directories: directories exceeding 100 entries automatically render via windowed scrolling with sortable columns.",
        ],
      },
      {
        heading: "2. Live SSH Monitor, Services & Docker",
        body: "Streams CPU, memory, network traffic, disks, processes, services and Docker inventory. Region uses an offline IP database by default. Select Offline next to Region or visit Settings → General to let monitored servers contact IPinfo over HTTPS for their outbound IP, city and ISP. An outbound IP may represent a shared gateway or proxy.",
      },
    ],
  },
  {
    id: "security",
    title: "Key Vault, Known Hosts & Encrypted Backup",
    summary: "Pure-Rust crypto, OS-level vault protection, interactive TOFU, and encrypted vault backup.",
    blocks: [
      {
        heading: "1. SSH Key Generation, Editing & Import",
        body: "Generate Ed25519, ECDSA P-256 / P-384 / P-521, or RSA 2048 / 4096 keys (with optional passphrase), edit key metadata or replace PEM material, inspect SHA-256 fingerprints, and copy public keys in one click.",
      },
      {
        heading: "2. Local Vault Protection & Interactive Known Hosts",
        body: "Saved passwords, private keys, and proxy credentials are encrypted at rest with AES-256-GCM; the local master key is protected via Windows DPAPI (or atomic 0600 permissions on Unix). First-time connections prompt for interactive SHA-256 fingerprint verification, and unexpected host key changes trigger a MITM warning. Manage or forget trusted fingerprints anytime under Settings → Security.",
      },
      {
        heading: "3. Portable Encrypted Backup (.aether)",
        body: "Under Settings → Security, export your entire hosts, credentials, keys, and snippets vault into a passphrase-protected Argon2id + AES-256-GCM `.aether` archive and restore it on another machine.",
      },
    ],
  },
  {
    id: "diy",
    title: "DIY Studio, Live Logs & Platform Notes",
    summary: "8 presets + full 20-color ANSI DIY, Smart Syntax Highlighting, bundled fonts, and live audit logs.",
    blocks: [
      {
        heading: "1. Live DIY Studio",
        body: "Customize Dark/Light themes, accent color, background image (opacity & glass blur), 8 curated terminal presets + full 20-color ANSI palette DIY, Smart Syntax Highlighting for plain-text shells, 8 bundled offline monospace fonts, font size/weight/line-height/letter-spacing, and scrollback (1,000–50,000 lines) with live preview. Active-only WebGL rendering keeps GPU memory bounded even with dozens of open tabs.",
      },
      {
        heading: "2. Live Log Streaming & Responsive Touch UI",
        body: "Logs stream in real time from the Rust backend with automatic 4 MB file rotation and JSON/Text export. The interface includes safe-area-aware responsive navigation and a sticky CTRL/ALT Touch Accessory Bar (current builds target desktop; native Android/iOS packaging requires Tauri mobile SDK initialization).",
      },
    ],
  },
];

export function getHelpSections(locale: Locale): HelpSection[] {
  return locale === "zh-CN" ? HELP_ZH : HELP_EN;
}
