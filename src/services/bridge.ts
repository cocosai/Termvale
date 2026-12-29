import { Channel, convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import type {
  AppSettings,
  DesktopIconStyle,
  BackupRestoreSummary,
  ConnectRequest,
  DirListing,
  HostProfile,
  HostUpsertRequest,
  ImportHostCandidate,
  ImportPreviewResult,
  KeyGenerateRequest,
  KeyImportRequest,
  KeyUpdateRequest,
  KnownHostEntry,
  LocalKeyCandidate,
  LogCategory,
  LogEntry,
  LogLevel,
  ServerTelemetry,
  SessionInfo,
  SessionStreamEvent,
  Snippet,
  SnippetUpsertRequest,
  SshKeyMeta,
  ThemeMode,
  TransferProgressEvent,
  TunnelCreateRequest,
  TunnelInfo,
} from "../types/api";

export class AetherIpcError extends Error {
  public readonly code: string;
  public readonly meta?: Record<string, unknown>;

  constructor(message: string, code = "UNKNOWN_ERROR", meta?: Record<string, unknown>) {
    super(message);
    this.name = "AetherIpcError";
    this.code = code;
    this.meta = meta;
  }

  override toString(): string {
    return this.message;
  }
}

export function normalizeIpcError(err: unknown): AetherIpcError {
  if (err instanceof AetherIpcError) return err;
  if (err && typeof err === "object") {
    const obj = err as Record<string, unknown>;
    if (typeof obj.message === "string") {
      return new AetherIpcError(
        obj.message,
        typeof obj.code === "string" ? obj.code : "UNKNOWN_ERROR",
        obj.meta && typeof obj.meta === "object"
          ? (obj.meta as Record<string, unknown>)
          : undefined,
      );
    }
  }
  const msg = String(err).replace(/^Error:\s*/i, "").trim();
  return new AetherIpcError(msg || "Unexpected error", "UNKNOWN_ERROR");
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in window &&
    typeof (window as unknown as { __TAURI_INTERNALS__?: { invoke?: unknown } })
      .__TAURI_INTERNALS__?.invoke === "function"
  );
}

export function isMobilePlatform(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }

  // Tauri's Android WebView can expose a desktop-like UA depending on the
  // WebView/OS build. Keep the UA check, but also account for the touch
  // surface and the compact viewport used by phones/tablets.
  const userAgent = navigator.userAgent ?? "";
  const mobileUserAgent = /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
  const primaryCoarse =
    window.matchMedia?.("(pointer: coarse)").matches === true;
  const noHover = window.matchMedia?.("(hover: none)").matches === true;
  const touchPrimary = primaryCoarse || noHover;
  const touchAny =
    navigator.maxTouchPoints > 0 ||
    touchPrimary ||
    window.matchMedia?.("(any-pointer: coarse)").matches === true;
  const compactViewport = window.innerWidth <= 960;

  if (mobileUserAgent) {
    return true;
  }

  // Some Android WebViews report a desktop-like Linux UA while remaining touch-primary
  // (`pointer: coarse` or `hover: none`). Desktop touchscreen laptops still report fine pointer + hover.
  if (
    isTauriRuntime() &&
    !/Windows|Macintosh/i.test(userAgent) &&
    touchPrimary
  ) {
    return true;
  }

  return touchAny && compactViewport;
}

export function isDesktopRuntime(): boolean {
  return isTauriRuntime() && !isMobilePlatform();
}

export function isWindowsDesktop(): boolean {
  return isTauriRuntime() && /Windows/i.test(navigator.userAgent);
}

interface TermvaleAndroidHost {
  syncTheme?: (light: boolean) => void;
  hasStoragePermission?: () => boolean;
  requestStoragePermission?: () => void;
  hasDocumentBridge?: () => boolean;
  saveDocument?: (
    requestId: string,
    defaultName: string,
    mimeType: string,
    content: string,
  ) => void;
  openDocument?: (requestId: string, mimeType: string) => void;
  hasClipboardBridge?: () => boolean;
  readClipboard?: (requestId: string) => void;
  writeClipboard?: (requestId: string, text: string) => void;
  hasIconBridge?: () => boolean;
  setLauncherIcon?: (style: string, tone: string) => boolean;
  getLauncherIcon?: () => string;
}

interface AndroidClipboardEventDetail {
  requestId?: string;
  ok?: boolean;
  text?: string;
  error?: string;
}

interface AndroidDocEventDetail {
  requestId?: string;
  ok?: boolean;
  cancelled?: boolean;
  error?: string;
  name?: string;
  content?: string;
}

function androidHost(): TermvaleAndroidHost | null {
  if (typeof window === "undefined") return null;
  return (
    (window as unknown as { TermvaleAndroid?: TermvaleAndroidHost })
      .TermvaleAndroid ?? null
  );
}

export function syncAndroidSystemBars(theme: ThemeMode): void {
  try {
    androidHost()?.syncTheme?.(theme === "light");
  } catch {
    // Ignore when native Android host bridge is unavailable.
  }
}

export function hasAndroidStorageBridge(): boolean {
  return typeof androidHost()?.hasStoragePermission === "function";
}

export function hasAndroidStoragePermission(): boolean {
  const host = androidHost();
  if (!host || typeof host.hasStoragePermission !== "function") {
    return true;
  }
  try {
    return Boolean(host.hasStoragePermission());
  } catch {
    return true;
  }
}

export function requestAndroidStoragePermission(): void {
  try {
    androidHost()?.requestStoragePermission?.();
  } catch {
    // Ignore when native Android host bridge is unavailable.
  }
}

export function hasAndroidIconBridge(): boolean {
  const host = androidHost();
  return (
    Boolean(host?.hasIconBridge?.()) &&
    typeof host?.setLauncherIcon === "function"
  );
}

export function setAndroidLauncherIcon(style: DesktopIconStyle, tone: ThemeMode): boolean {
  const host = androidHost();
  if (!host || typeof host.setLauncherIcon !== "function") return false;
  try {
    return Boolean(host.setLauncherIcon(style, tone));
  } catch {
    return false;
  }
}

export function hasAndroidDocumentBridge(): boolean {
  const host = androidHost();
  return (
    Boolean(host?.hasDocumentBridge?.()) &&
    typeof host?.saveDocument === "function" &&
    typeof host?.openDocument === "function"
  );
}

function invokeAndroidDocAction(
  launch: (requestId: string) => void,
): Promise<AndroidDocEventDetail> {
  return new Promise((resolve, reject) => {
    const requestId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    let settled = false;
    const cleanup = () => {
      window.removeEventListener("termvale-android-doc-result", onResult);
      clearTimeout(timer);
    };
    const onResult = (ev: Event) => {
      const detail = (ev as CustomEvent<AndroidDocEventDetail>).detail;
      if (!detail || detail.requestId !== requestId || settled) return;
      settled = true;
      cleanup();
      resolve(detail);
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Android document picker timed out"));
    }, 180000);

    window.addEventListener("termvale-android-doc-result", onResult);
    try {
      launch(requestId);
    } catch (err) {
      if (!settled) {
        settled = true;
        cleanup();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    }
  });
}

function invokeAndroidClipboardAction(
  launch: (requestId: string) => void,
): Promise<AndroidClipboardEventDetail> {
  return new Promise((resolve, reject) => {
    const requestId = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    let settled = false;
    const cleanup = () => {
      window.removeEventListener("termvale-android-clipboard-result", onResult);
      clearTimeout(timer);
    };
    const onResult = (ev: Event) => {
      const detail = (ev as CustomEvent<AndroidClipboardEventDetail>).detail;
      if (!detail || detail.requestId !== requestId || settled) return;
      settled = true;
      cleanup();
      resolve(detail);
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Android clipboard request timed out"));
    }, 5000);

    window.addEventListener("termvale-android-clipboard-result", onResult);
    try {
      launch(requestId);
    } catch (err) {
      if (!settled) {
        settled = true;
        cleanup();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    }
  });
}

/**
 * Unified clipboard helper that reads the latest system clipboard item natively on Android
 * (via ClipboardManager) and falls back to the Web Clipboard API on desktop/browser.
 */
export const clipboardBridge = {
  async readText(): Promise<string> {
    const host = androidHost();
    if (host?.hasClipboardBridge?.() && typeof host.readClipboard === "function") {
      const res = await invokeAndroidClipboardAction((id) => host.readClipboard!(id));
      if (res.ok) {
        return typeof res.text === "string" ? res.text : "";
      }
      if (!navigator.clipboard?.readText) {
        throw new Error(res.error || "Unable to read clipboard");
      }
    }
    if (typeof navigator !== "undefined" && navigator.clipboard?.readText) {
      return await navigator.clipboard.readText();
    }
    throw new Error("Clipboard read API unavailable");
  },

  async writeText(text: string): Promise<void> {
    const host = androidHost();
    if (host?.hasClipboardBridge?.() && typeof host.writeClipboard === "function") {
      const res = await invokeAndroidClipboardAction((id) =>
        host.writeClipboard!(id, text),
      );
      if (res.ok) return;
      if (!navigator.clipboard?.writeText) {
        throw new Error(res.error || "Unable to write clipboard");
      }
    }
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    throw new Error("Clipboard write API unavailable");
  },
};

function desktopRuntimeRequiredError(): AetherIpcError {
  const isZh =
    typeof document !== "undefined"
      ? document.documentElement.lang.toLowerCase().startsWith("zh")
      : true;
  return new AetherIpcError(
    isZh
      ? "当前为纯浏览器前端预览，无法调用 Rust SSH/SFTP 与本地加密存储引擎。请打开 Termvale 桌面客户端或运行 pnpm tauri dev。"
      : "Browser preview cannot access the Rust SSH/SFTP & encrypted vault backend. Please launch the Termvale desktop app or run pnpm tauri dev.",
    "DESKTOP_RUNTIME_REQUIRED",
  );
}

async function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime()) {
    throw desktopRuntimeRequiredError();
  }
  try {
    return await invoke<T>(cmd, args);
  } catch (err) {
    throw normalizeIpcError(err);
  }
}

export function resolveAssetUrl(filePath: string | null): string | null {
  if (!filePath) return null;
  if (
    filePath.startsWith("http://") ||
    filePath.startsWith("https://") ||
    filePath.startsWith("data:") ||
    filePath.startsWith("blob:")
  ) {
    return filePath;
  }
  return isTauriRuntime() ? convertFileSrc(filePath) : filePath;
}

/* =========================== Window Controls (PC) =========================== */

export type ResizeDirection =
  | "East"
  | "North"
  | "NorthEast"
  | "NorthWest"
  | "South"
  | "SouthEast"
  | "SouthWest"
  | "West";

export interface FileDropPayload {
  type: "enter" | "over" | "drop" | "leave";
  paths: string[];
  position?: { x: number; y: number };
}

export const windowBridge = {
  async minimize(): Promise<void> {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().minimize();
  },
  async toggleMaximize(): Promise<boolean> {
    if (!isTauriRuntime()) return false;
    const win = getCurrentWindow();
    await win.toggleMaximize();
    return win.isMaximized();
  },
  async isMaximized(): Promise<boolean> {
    if (!isTauriRuntime()) return false;
    return getCurrentWindow().isMaximized();
  },
  async close(): Promise<void> {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().close();
  },
  async startResizeDragging(direction: ResizeDirection): Promise<void> {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().startResizeDragging(direction);
  },
  async onResized(cb: () => void): Promise<() => void> {
    if (!isTauriRuntime()) return () => {};
    return getCurrentWindow().onResized(cb);
  },
  async onFileDrop(cb: (payload: FileDropPayload) => void): Promise<() => void> {
    if (!isTauriRuntime()) return () => {};
    return getCurrentWindow().onDragDropEvent((event) => {
      const p = event.payload;
      if (p.type === "enter") {
        cb({ type: "enter", paths: p.paths, position: p.position });
      } else if (p.type === "over") {
        cb({ type: "over", paths: [], position: p.position });
      } else if (p.type === "drop") {
        cb({ type: "drop", paths: p.paths, position: p.position });
      } else {
        cb({ type: "leave", paths: [] });
      }
    });
  },
};

export const eventsBridge = {
  async onLogEntry(cb: (entry: LogEntry) => void): Promise<() => void> {
    if (!isTauriRuntime()) return () => {};
    return listen<LogEntry>("aether-log", (ev) => cb(ev.payload));
  },
};

/* =========================== Native Dialog Helpers =========================== */

export const dialogBridge = {
  async pickBackgroundImage(): Promise<string | null> {
    // Web preview and Android both read the selected image inside the WebView and
    // store a bounded data URL so backgrounds preview cleanly without OS file scopes.
    if (isMobilePlatform() || !isTauriRuntime()) {
      if (typeof document === "undefined") return null;
      return new Promise<string | null>((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = "image/png,image/jpeg,image/webp,image/avif,image/gif";
        input.onchange = () => {
          const file = input.files?.[0];
          if (!file || file.size > 12 * 1024 * 1024) {
            resolve(null);
            return;
          }
          const reader = new FileReader();
          reader.onload = () => {
            const sourceUrl = typeof reader.result === "string" ? reader.result : null;
            if (!sourceUrl) {
              resolve(null);
              return;
            }

            // Keep large phone photos from becoming multi-megabyte settings
            // payloads and from forcing the Android WebView to decode a huge
            // texture every time the window repaints.
            const image = new Image();
            image.onload = () => {
              const maxEdge = 2560;
              const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
              if (scale === 1) {
                resolve(sourceUrl);
                return;
              }
              const canvas = document.createElement("canvas");
              canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
              canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
              const context = canvas.getContext("2d");
              if (!context) {
                resolve(sourceUrl);
                return;
              }
              context.drawImage(image, 0, 0, canvas.width, canvas.height);
              resolve(canvas.toDataURL("image/jpeg", 0.86));
            };
            image.onerror = () => resolve(sourceUrl);
            image.src = sourceUrl;
          };
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(file);
        };
        input.oncancel = () => resolve(null);
        input.click();
      });
    }
    const result = await openDialog({
      multiple: false,
      directory: false,
      filters: [
        {
          name: "Images",
          extensions: ["png", "jpg", "jpeg", "webp", "avif", "gif"],
        },
      ],
    });
    return typeof result === "string" ? result : null;
  },

  async pickKeyFile(): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    const result = await openDialog({
      multiple: false,
      directory: false,
    });
    return typeof result === "string" ? result : null;
  },

  async pickLocalFiles(): Promise<string[]> {
    if (!isTauriRuntime()) return [];
    const result = await openDialog({
      multiple: true,
      directory: false,
    });
    if (Array.isArray(result)) return result;
    return typeof result === "string" ? [result] : [];
  },

  async pickImportFiles(extensions?: string[]): Promise<string[]> {
    if (!isTauriRuntime()) return [];
    const result = await openDialog({
      multiple: true,
      directory: false,
      filters:
        extensions && extensions.length > 0
          ? [
              { name: "Supported Config Files", extensions },
              { name: "All Files", extensions: ["*"] },
            ]
          : undefined,
    });
    if (Array.isArray(result)) return result;
    return typeof result === "string" ? [result] : [];
  },

  async pickBackupFile(): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    const result = await openDialog({
      multiple: false,
      directory: false,
      filters: [
        { name: "Termvale Backup", extensions: ["aether", "json"] },
        { name: "All Files", extensions: ["*"] },
      ],
    });
    return typeof result === "string" ? result : null;
  },

  async pickDirectory(): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    const result = await openDialog({
      multiple: false,
      directory: true,
    });
    return typeof result === "string" ? result : null;
  },

  async pickSavePath(defaultName: string, extension?: string): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    const result = await saveDialog({
      defaultPath: defaultName,
      filters: extension
        ? [{ name: extension.toUpperCase(), extensions: [extension] }]
        : undefined,
    });
    return typeof result === "string" ? result : null;
  },

  async saveTextDocument(
    defaultName: string,
    content: string,
    opts?: { extension?: string; mimeType?: string },
  ): Promise<"saved" | "cancelled"> {
    const mime = opts?.mimeType || "text/plain";
    if (hasAndroidDocumentBridge()) {
      const res = await invokeAndroidDocAction((requestId) =>
        androidHost()?.saveDocument?.(requestId, defaultName, mime, content),
      );
      if (res.cancelled) return "cancelled";
      if (!res.ok) throw new Error(res.error || "Save failed");
      return "saved";
    }
    if (isTauriRuntime()) {
      const target = await this.pickSavePath(defaultName, opts?.extension);
      if (!target) return "cancelled";
      await apiBridge.saveTextFile(target, content);
      return "saved";
    }
    if (typeof document !== "undefined") {
      const blob = new Blob([content], { type: `${mime};charset=utf-8` });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = defaultName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return "saved";
    }
    return "cancelled";
  },

  async openTextDocument(opts?: {
    accept?: string;
    mimeType?: string;
  }): Promise<{ name: string; content: string } | null> {
    if (hasAndroidDocumentBridge()) {
      const res = await invokeAndroidDocAction((requestId) =>
        androidHost()?.openDocument?.(requestId, opts?.mimeType || "*/*"),
      );
      if (res.cancelled || !res.ok || typeof res.content !== "string") {
        if (!res.cancelled && res.error) throw new Error(res.error);
        return null;
      }
      return { name: res.name || "document", content: res.content };
    }
    if (!isTauriRuntime() && typeof document !== "undefined") {
      return new Promise((resolve, reject) => {
        const input = document.createElement("input");
        input.type = "file";
        if (opts?.accept) input.accept = opts.accept;
        input.onchange = () => {
          const file = input.files?.[0];
          if (!file) {
            resolve(null);
            return;
          }
          if (file.size > 20 * 1024 * 1024) {
            reject(new Error("Selected file exceeds 20 MB limit"));
            return;
          }
          const reader = new FileReader();
          reader.onload = () => {
            resolve({
              name: file.name,
              content: typeof reader.result === "string" ? reader.result : "",
            });
          };
          reader.onerror = () => reject(new Error("Failed to read file"));
          reader.readAsText(file);
        };
        input.oncancel = () => resolve(null);
        input.click();
      });
    }
    return null;
  },
};

/* =========================== Core IPC API Bridge =========================== */

export const apiBridge = {
  // Hosts & Known Hosts
  listHosts(): Promise<HostProfile[]> {
    return invokeTauri("hosts_list");
  },
  upsertHost(req: HostUpsertRequest): Promise<HostProfile> {
    return invokeTauri("hosts_upsert", { req });
  },
  deleteHost(hostId: string): Promise<void> {
    return invokeTauri("hosts_delete", { hostId });
  },
  importSshConfig(): Promise<HostProfile[]> {
    return invokeTauri("hosts_import_ssh_config");
  },
  previewImportPaths(sourceId: string, paths: string[]): Promise<ImportPreviewResult> {
    return invokeTauri("hosts_preview_import_paths", { sourceId, paths });
  },
  previewImportText(sourceId: string, content: string): Promise<ImportPreviewResult> {
    return invokeTauri("hosts_preview_import_text", { sourceId, content });
  },
  commitImportHosts(
    candidates: ImportHostCandidate[],
    overrideGroup?: string | null,
    batchId?: string | null,
    selectedIndices?: number[] | null,
  ): Promise<HostProfile[]> {
    return invokeTauri("hosts_commit_import", {
      candidates,
      overrideGroup: overrideGroup ?? null,
      batchId: batchId ?? null,
      selectedIndices: selectedIndices ?? null,
    });
  },
  listKnownHosts(): Promise<KnownHostEntry[]> {
    return invokeTauri("known_hosts_list");
  },
  forgetKnownHost(id: string): Promise<boolean> {
    return invokeTauri("known_hosts_forget", { id });
  },

  // SSH Keys
  listKeys(): Promise<SshKeyMeta[]> {
    return invokeTauri("keys_list");
  },
  discoverLocalKeys(): Promise<LocalKeyCandidate[]> {
    return invokeTauri("keys_discover_local");
  },
  generateKey(req: KeyGenerateRequest): Promise<SshKeyMeta> {
    return invokeTauri("keys_generate", { req });
  },
  importKey(req: KeyImportRequest): Promise<SshKeyMeta> {
    return invokeTauri("keys_import", { req });
  },
  importKeyFromFile(
    name: string,
    filePath: string,
    passphrase?: string | null,
  ): Promise<SshKeyMeta> {
    return invokeTauri("keys_import_file", {
      name,
      filePath,
      passphrase: passphrase ?? null,
    });
  },
  updateKey(req: KeyUpdateRequest): Promise<SshKeyMeta> {
    return invokeTauri("keys_update", { req });
  },
  deleteKey(keyId: string): Promise<void> {
    return invokeTauri("keys_delete", { keyId });
  },

  // Snippets
  listSnippets(): Promise<Snippet[]> {
    return invokeTauri("snippets_list");
  },
  upsertSnippet(req: SnippetUpsertRequest): Promise<Snippet> {
    return invokeTauri("snippets_upsert", { req });
  },
  deleteSnippet(id: string): Promise<boolean> {
    return invokeTauri("snippets_delete", { id });
  },

  // SSH Sessions & Tunnels
  connectSsh(
    req: ConnectRequest,
    onEvent: (event: SessionStreamEvent) => void,
  ): Promise<SessionInfo> {
    if (!isTauriRuntime()) {
      return Promise.reject(desktopRuntimeRequiredError());
    }
    const channel = new Channel<SessionStreamEvent>();
    channel.onmessage = onEvent;
    return invokeTauri("ssh_connect", { req, onEvent: channel });
  },
  writeSshBytes(sessionId: string, bytes: Uint8Array): Promise<void> {
    return invokeTauri("ssh_write", {
      sessionId,
      dataB64: bytesToBase64(bytes),
    });
  },
  writeSsh(sessionId: string, data: number[]): Promise<void> {
    return invokeTauri("ssh_write", {
      sessionId,
      dataB64: bytesToBase64(new Uint8Array(data)),
    });
  },
  resizeSsh(sessionId: string, cols: number, rows: number): Promise<void> {
    return invokeTauri("ssh_resize", { sessionId, cols, rows });
  },
  disconnectSsh(sessionId: string): Promise<void> {
    return invokeTauri("ssh_disconnect", { sessionId });
  },
  listSessions(): Promise<SessionInfo[]> {
    return invokeTauri("ssh_list_sessions");
  },
  startTunnel(req: TunnelCreateRequest): Promise<TunnelInfo> {
    return invokeTauri("tunnels_start", { req });
  },
  listTunnels(sessionId?: string | null): Promise<TunnelInfo[]> {
    return invokeTauri("tunnels_list", { sessionId: sessionId ?? null });
  },
  stopTunnel(tunnelId: string): Promise<boolean> {
    return invokeTauri("tunnels_stop", { tunnelId });
  },

  // Local FS & SFTP
  clipboardFiles(): Promise<string[]> {
    return invokeTauri("clipboard_files");
  },
  listLocalDir(path?: string | null): Promise<DirListing> {
    return invokeTauri("local_list_dir", { path: path ?? null });
  },
  listRemoteDir(sessionId: string, path?: string | null): Promise<DirListing> {
    return invokeTauri("sftp_list_dir", { sessionId, path: path ?? null });
  },
  sftpMkdir(sessionId: string, path: string): Promise<void> {
    return invokeTauri("sftp_mkdir", { sessionId, path });
  },
  sftpRename(sessionId: string, oldPath: string, newPath: string): Promise<void> {
    return invokeTauri("sftp_rename", { sessionId, oldPath, newPath });
  },
  sftpDelete(sessionId: string, path: string, isDir: boolean): Promise<void> {
    return invokeTauri("sftp_delete", { sessionId, path, isDir });
  },
  sftpChmod(sessionId: string, path: string, modeOctal: number): Promise<void> {
    return invokeTauri("sftp_chmod", { sessionId, path, modeOctal });
  },
  sftpReadText(sessionId: string, path: string): Promise<string> {
    return invokeTauri("sftp_read_text", { sessionId, path });
  },
  sftpWriteText(sessionId: string, path: string, content: string): Promise<void> {
    return invokeTauri("sftp_write_text", { sessionId, path, content });
  },
  sftpUpload(
    sessionId: string,
    localPath: string,
    remotePath: string,
    onProgress: (ev: TransferProgressEvent) => void,
    transferId?: string | null,
  ): Promise<string> {
    if (!isTauriRuntime()) {
      return Promise.reject(desktopRuntimeRequiredError());
    }
    const channel = new Channel<TransferProgressEvent>();
    channel.onmessage = onProgress;
    return invokeTauri("sftp_upload", {
      sessionId,
      localPath,
      remotePath,
      transferId: transferId ?? null,
      onProgress: channel,
    });
  },
  sftpDownload(
    sessionId: string,
    remotePath: string,
    localPath: string,
    onProgress: (ev: TransferProgressEvent) => void,
    transferId?: string | null,
  ): Promise<string> {
    if (!isTauriRuntime()) {
      return Promise.reject(desktopRuntimeRequiredError());
    }
    const channel = new Channel<TransferProgressEvent>();
    channel.onmessage = onProgress;
    return invokeTauri("sftp_download", {
      sessionId,
      remotePath,
      localPath,
      transferId: transferId ?? null,
      onProgress: channel,
    });
  },
  sftpCancelTransfer(transferId: string): Promise<void> {
    return invokeTauri("sftp_cancel_transfer", { transferId });
  },

  // Settings, Vault Backup & File Export
  applyDesktopShortcut(
    style: DesktopIconStyle,
    light: boolean,
    accentColor?: string,
  ): Promise<void> {
    return invokeTauri("apply_desktop_shortcut", {
      style,
      light,
      accentColor: accentColor ?? null,
    });
  },
  getSettings(): Promise<AppSettings> {
    return invokeTauri("settings_get");
  },
  saveSettings(settings: AppSettings): Promise<AppSettings> {
    return invokeTauri("settings_save", { settings });
  },
  resetSettings(): Promise<AppSettings> {
    return invokeTauri("settings_reset");
  },
  exportEncryptedBackup(filePath: string, passphrase: string): Promise<void> {
    return invokeTauri("vault_export_backup", { filePath, passphrase });
  },
  exportEncryptedBackupBlob(passphrase: string): Promise<string> {
    return invokeTauri("vault_export_backup_blob", { passphrase });
  },
  importEncryptedBackup(
    filePath: string,
    passphrase: string,
  ): Promise<BackupRestoreSummary> {
    return invokeTauri("vault_import_backup", { filePath, passphrase });
  },
  importEncryptedBackupBlob(
    passphrase: string,
    blob: string,
  ): Promise<BackupRestoreSummary> {
    return invokeTauri("vault_import_backup_blob", { passphrase, blob });
  },
  saveTextFile(filePath: string, content: string): Promise<number> {
    return invokeTauri("save_text_file", { filePath, content });
  },

  // Monitor & Processes
  getMonitorSnapshot(sessionId: string): Promise<ServerTelemetry> {
    return invokeTauri("monitor_snapshot", { sessionId });
  },
  detectHostOs(sessionId: string): Promise<string | null> {
    return invokeTauri("monitor_detect_host_os", { sessionId });
  },
  killRemoteProcess(sessionId: string, pid: number, force: boolean): Promise<void> {
    return invokeTauri("monitor_kill_process", { sessionId, pid, force });
  },

  // Logs
  listLogs(
    level?: LogLevel | null,
    category?: LogCategory | null,
    query?: string | null,
  ): Promise<LogEntry[]> {
    return invokeTauri("logs_list", {
      level: level ?? null,
      category: category ?? null,
      query: query ?? null,
    });
  },
  clearLogs(): Promise<void> {
    return invokeTauri("logs_clear");
  },
  exportLogs(filePath: string, format: "json" | "text"): Promise<number> {
    return invokeTauri("logs_export", { filePath, format });
  },
};
