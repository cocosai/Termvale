export type Locale = "en-US" | "zh-CN";
export type ThemeMode = "dark" | "light";
export const DESKTOP_ICON_STYLES = ["classic", "prism", "pixel", "layers", "mono"] as const;
export type DesktopIconStyle = (typeof DESKTOP_ICON_STYLES)[number];
export type DesktopIconMode = ThemeMode | "auto";
export type AuthType = "password" | "key" | "localSsh";
export type ProxyType = "none" | "jumpHost" | "socks5" | "http";
export type KeyAlgorithm =
  | "ed25519"
  | "ecdsaP256"
  | "ecdsaP384"
  | "ecdsaP521"
  | "rsa2048"
  | "rsa4096"
  | "other";
export type CursorStyle = "block" | "bar" | "underline";
export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogCategory = "ssh" | "sftp" | "keys" | "hosts" | "system";
export type TransferDirection = "upload" | "download";
export type TransferStatus =
  | "pending"
  | "running"
  | "completed"
  | "cancelled"
  | "failed";
export type TunnelDirection = "local" | "remote" | "dynamic";

export interface ProxyConfigView {
  proxyType: ProxyType;
  jumpHostId: string | null;
  host: string | null;
  port: number | null;
  username: string | null;
  hasPassword: boolean;
}

export interface ProxyConfigInput {
  proxyType: ProxyType;
  jumpHostId?: string | null;
  host?: string | null;
  port?: number | null;
  username?: string | null;
  password?: string | null;
  clearPassword?: boolean;
}

export interface HostProfile {
  id: string;
  name: string;
  hostname: string;
  port: number;
  username: string;
  authType: AuthType;
  hasPassword: boolean;
  keyId: string | null;
  identityFile?: string | null;
  proxy?: ProxyConfigView;
  group: string;
  tags: string[];
  color: string;
  keepaliveSecs: number;
  notes: string;
  detectedOs: string | null;
  lastConnectedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HostUpsertRequest {
  id?: string | null;
  name: string;
  hostname: string;
  port: number;
  username: string;
  authType: AuthType;
  password?: string | null;
  clearPassword?: boolean;
  keyId?: string | null;
  identityFile?: string | null;
  proxy?: ProxyConfigInput | null;
  group: string;
  tags: string[];
  color: string;
  keepaliveSecs: number;
  notes: string;
}

export interface KnownHostEntry {
  id: string;
  host: string;
  algorithm: string;
  fingerprint: string;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface ImportHostCandidate {
  name: string;
  hostname: string;
  port: number;
  username: string;
  authType: AuthType;
  password?: string | null;
  hasPassword?: boolean;
  identityFile?: string | null;
  group: string;
  tags: string[];
  notes: string;
  source: string;
  alreadyExists: boolean;
}

export interface ImportPreviewResult {
  batchId: string;
  sourceId: string;
  candidates: ImportHostCandidate[];
  warnings: string[];
}

export interface SshKeyMeta {
  id: string;
  name: string;
  algorithm: KeyAlgorithm;
  publicKey: string;
  fingerprint: string;
  comment: string;
  hasPassphrase: boolean;
  createdAt: string;
}

export interface KeyGenerateRequest {
  name: string;
  algorithm: KeyAlgorithm;
  passphrase?: string | null;
  comment?: string | null;
}

export interface KeyImportRequest {
  name: string;
  privateKeyPem: string;
  passphrase?: string | null;
}

export type KeyUpdateMode = "metadataOnly" | "regenerate" | "replacePem";

export interface KeyUpdateRequest {
  id: string;
  name: string;
  comment?: string | null;
  mode: KeyUpdateMode;
  algorithm?: KeyAlgorithm | null;
  privateKeyPem?: string | null;
  filePath?: string | null;
  passphrase?: string | null;
  updatePassphrase?: boolean;
}

export interface LocalKeyCandidate {
  name: string;
  path: string;
  algorithm: string;
  encrypted: boolean;
  hasPubFile: boolean;
}

export interface Snippet {
  id: string;
  name: string;
  command: string;
  category: string;
  description: string;
  autoEnter: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SnippetUpsertRequest {
  id?: string | null;
  name: string;
  command: string;
  category?: string;
  description?: string;
  autoEnter?: boolean;
}

export interface TunnelCreateRequest {
  sessionId: string;
  direction: TunnelDirection;
  bindHost?: string;
  bindPort: number;
  targetHost?: string;
  targetPort?: number;
  label?: string;
}

export interface TunnelInfo {
  id: string;
  sessionId: string;
  label: string;
  direction: TunnelDirection;
  bindHost: string;
  bindPort: number;
  targetHost: string;
  targetPort: number;
  activeConnections: number;
  bytesForwarded: number;
  createdAt: string;
}

export interface BackupRestoreSummary {
  hostsImported: number;
  keysImported: number;
  snippetsImported: number;
}

export interface ConnectRequest {
  hostId?: string | null;
  hostname?: string | null;
  port?: number | null;
  username?: string | null;
  authType?: AuthType | null;
  password?: string | null;
  keyId?: string | null;
  identityFile?: string | null;
  keyPassphrase?: string | null;
  proxy?: ProxyConfigInput | null;
  trustHostKey?: string | null;
  replaceHostKey?: boolean;
  otpCode?: string | null;
  keepaliveSecs?: number | null;
  cols: number;
  rows: number;
}

export interface SessionInfo {
  sessionId: string;
  hostId: string | null;
  label: string;
  hostname: string;
  port: number;
  username: string;
  connectedAt: string;
}

export type SessionStreamEvent =
  | { event: "data"; data: string | number[] }
  | { event: "closed"; data: { reason: string } }
  | { event: "error"; data: { message: string } };

export interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  isSymlink: boolean;
  size: number;
  modifiedAt: number | null;
  permissions: number | null;
  permissionsDisplay: string;
}

export interface DirListing {
  path: string;
  parent: string | null;
  entries: FileEntry[];
}

export interface TransferProgressEvent {
  transferId: string;
  sessionId: string;
  direction: TransferDirection;
  fileName: string;
  localPath: string;
  remotePath: string;
  transferredBytes: number;
  totalBytes: number;
  speedBytesPerSec: number;
  status: TransferStatus;
  error: string | null;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  category: LogCategory;
  sessionId: string | null;
  message: string;
  details: string | null;
}

export interface DiskUsage {
  filesystem: string;
  mountPoint: string;
  usedKb: number;
  totalKb: number;
  usedPercent: number;
}

export interface ProcessInfo {
  pid: number;
  user: string;
  cpuPercent: number;
  memPercent: number;
  rssKb: number;
  state: string;
  command: string;
}

export type ServiceCategory =
  | "proxy"
  | "web"
  | "container"
  | "database"
  | "system";
export type ServiceState = "running" | "stopped" | "failed";

export interface ServiceStatus {
  name: string;
  displayName: string;
  category: ServiceCategory;
  status: ServiceState;
  ports: number[];
  memoryKb: number;
  pids: number;
}

export interface DockerContainerInfo {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  ports: string;
}

export interface DockerImageInfo {
  repository: string;
  tag: string;
  id: string;
  size: string;
}

export interface ServerTelemetry {
  timestampMs: number;
  hostname: string;
  osName: string;
  kernelVersion: string;
  arch: string;
  cpuModel: string;
  virtType: string;
  publicIp: string;
  privateIp: string;
  geoStatus: "offline" | "pending" | "online" | "missingTool" | "failed";
  geoLocal: boolean;
  geoCountry: string;
  geoCountryCode: string;
  geoRegion: string;
  geoCity: string;
  geoIsp: string;
  nicName: string;
  linkSpeedMbps: number | null;
  netRxTotalBytes: number;
  netTxTotalBytes: number;
  diskTotalKb: number;
  diskUsedKb: number;
  uptimeSecs: number;
  cpuCores: number;
  cpuPercent: number;
  loadAvg: [number, number, number];
  memUsedKb: number;
  memTotalKb: number;
  memPercent: number;
  swapUsedKb: number;
  swapTotalKb: number;
  netRxBytesPerSec: number;
  netTxBytesPerSec: number;
  disks: DiskUsage[];
  processes: ProcessInfo[];
  services: ServiceStatus[];
  dockerInstalled: boolean;
  dockerContainers: DockerContainerInfo[];
  dockerImages: DockerImageInfo[];
}

export type ShortcutAction =
  | "copy"
  | "paste"
  | "find"
  | "newTab"
  | "closeTab"
  | "nextTab"
  | "prevTab"
  | "toggleSftp"
  | "clearTerminal"
  | "zoomIn"
  | "zoomOut"
  | "zoomReset";

export type ShortcutMap = Record<ShortcutAction, string>;

export type BackgroundMode = "cover" | "contain" | "tile" | "stretch" | "center";

export interface AppearanceSettings {
  theme: ThemeMode;
  desktopIconStyle: DesktopIconStyle;
  desktopIconMode: DesktopIconMode;
  accentColor: string;
  backgroundImagePath: string | null;
  backgroundMode: BackgroundMode;
  backgroundOffsetX: number;
  backgroundOffsetY: number;
  backgroundZoom: number;
  backgroundOpacity: number;
  backgroundBlur: number;
  surfaceOpacity: number;
  customCanvasBg: string | null;
}

export interface TerminalAnsiPalette {
  selectionBackground: string;
  black: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  white: string;
  brightBlack: string;
  brightRed: string;
  brightGreen: string;
  brightYellow: string;
  brightBlue: string;
  brightMagenta: string;
  brightCyan: string;
  brightWhite: string;
}

export interface TerminalSettings {
  presetId: string;
  useCustomColors: boolean;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  foregroundColor: string;
  backgroundColor: string;
  cursorColor: string;
  customPalette?: TerminalAnsiPalette;
  cursorStyle: CursorStyle;
  cursorBlink: boolean;
  webglRenderer: boolean;
  scrollback: number;
  rightClickSmartAction: boolean;
  syntaxHighlight?: boolean;
}

export interface ShortcutSettings {
  preset: "standard" | "alt" | "meta" | "custom";
  smartCtrlC: boolean;
  bindings: ShortcutMap;
}

export interface AppSettings {
  locale: Locale;
  defaultPort: number;
  defaultKeepaliveSecs: number;
  autoReconnect: boolean;
  allowRemoteGeoLookup: boolean;
  alwaysShowMobileBar: boolean;
  appearance: AppearanceSettings;
  terminal: TerminalSettings;
  shortcuts: ShortcutSettings;
}
