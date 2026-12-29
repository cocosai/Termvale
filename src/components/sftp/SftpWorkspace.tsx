import React, { useCallback, useEffect, useRef, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { formatMessage, getDictionary } from "../../i18n";
import {
  apiBridge,
  dialogBridge,
  hasAndroidStorageBridge,
  hasAndroidStoragePermission,
  isWindowsDesktop,
  normalizeIpcError,
  requestAndroidStoragePermission,
  windowBridge,
} from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import { useSessionStore } from "../../store/useSessionStore";
import { useSftpStore } from "../../store/useSftpStore";
import type { FileEntry } from "../../types/api";
import { GlassSelect } from "../common/GlassControls";
import { requestConfirm } from "../common/ConfirmDialog";
import { hasActiveOverlay } from "../../utils/overlayStack";
import {
  formatHostDisplayAddress,
  isHostIpRevealed,
  resolveHostIpKey,
} from "../../utils/hostDisplay";
import { SessionLauncherCard } from "../common/SessionLauncherCard";
import { FilePane } from "./FilePane";
import { FilePreviewModal } from "./FilePreviewModal";
import { ChmodModal, NewFolderModal, RenameModal } from "./SftpModals";
import { TransferQueue } from "./TransferQueue";

function joinRemote(dir: string, name: string): string {
  if (dir === "/") return `/${name}`;
  return dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
}

function joinLocal(dir: string, name: string): string {
  const sep = dir.includes("\\") ? "\\" : "/";
  return dir.endsWith(sep) ? `${dir}${name}` : `${dir}${sep}${name}`;
}

function isPointInElement(
  el: HTMLElement | null,
  pos?: { x: number; y: number },
): boolean {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  if (!pos) return true;
  const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  const x = pos.x / dpr;
  const y = pos.y / dpr;
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

interface SftpWorkspaceProps {
  /** When true, renders compact remote-only side drawer inside TerminalView */
  drawerMode?: boolean;
  forcedSessionId?: string | null;
}

export const SftpWorkspace: React.FC<SftpWorkspaceProps> = ({
  drawerMode = false,
  forcedSessionId = null,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const activeTab = useAppStore((s) => s.activeTab);
  const hostIpsVisible = useAppStore((s) => s.hostIpsVisible);
  const hostIpOverrides = useAppStore((s) => s.hostIpOverrides);
  const pushToast = useAppStore((s) => s.pushToast);

  const sessions = useSessionStore((s) => s.sessions);

  const targetSessionId = useSftpStore((s) => s.targetSessionId);
  const localDir = useSftpStore((s) => s.localDir);
  const loadingLocal = useSftpStore((s) => s.loadingLocal);
  const loadingRemote = useSftpStore((s) => s.loadingRemote);
  const showHidden = useSftpStore((s) => s.showHidden);
  const setTargetSession = useSftpStore((s) => s.setTargetSession);
  const setShowHidden = useSftpStore((s) => s.setShowHidden);
  const loadLocalDir = useSftpStore((s) => s.loadLocalDir);
  const loadRemoteDir = useSftpStore((s) => s.loadRemoteDir);
  const uploadFile = useSftpStore((s) => s.uploadFile);
  const downloadFile = useSftpStore((s) => s.downloadFile);

  const effectiveSessionId =
    forcedSessionId ??
    (sessions.some((s) => s.id === targetSessionId) ? targetSessionId : null) ??
    (activeTab !== "vault" ? activeTab : null) ??
    sessions[0]?.id ??
    null;

  // Narrow selector: only re-render when THIS session's remote listing changes
  const remoteDir = useSftpStore((s) =>
    effectiveSessionId ? s.remoteDirsBySession[effectiveSessionId] ?? null : null,
  );

  const t = getDictionary(locale);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [mkdirOpen, setMkdirOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<FileEntry | null>(null);
  const [chmodTarget, setChmodTarget] = useState<FileEntry | null>(null);
  const [osDragOver, setOsDragOver] = useState(false);
  const androidBridgeAvailable = hasAndroidStorageBridge();
  const [storageGranted, setStorageGranted] = useState<boolean>(() =>
    hasAndroidStoragePermission(),
  );

  useEffect(() => {
    if (!androidBridgeAvailable) return;
    const refreshPermission = () => {
      const granted = hasAndroidStoragePermission();
      setStorageGranted((prev) => {
        if (!prev && granted) {
          void loadLocalDir().catch((err) => pushToast("error", String(err)));
        }
        return granted;
      });
    };
    window.addEventListener("termvale-android-resume", refreshPermission);
    window.addEventListener("focus", refreshPermission);
    return () => {
      window.removeEventListener("termvale-android-resume", refreshPermission);
      window.removeEventListener("focus", refreshPermission);
    };
  }, [androidBridgeAvailable, loadLocalDir, pushToast]);

  const remotePaneRef = useRef<HTMLDivElement | null>(null);
  const pastePending = useRef(false);

  useEffect(() => {
    if (!drawerMode && !useSftpStore.getState().localDir) {
      void loadLocalDir().catch((err) => pushToast("error", String(err)));
    }
  }, [drawerMode, loadLocalDir, pushToast]);

  useEffect(() => {
    if (!effectiveSessionId) return;
    const existing = useSftpStore.getState().remoteDirsBySession[effectiveSessionId];
    if (!existing) {
      void loadRemoteDir(effectiveSessionId, ".").catch((err) =>
        pushToast("error", `${t.sftp.openSftpFailed}: ${String(err)}`),
      );
    } else if (useSftpStore.getState().targetSessionId !== effectiveSessionId) {
      setTargetSession(effectiveSessionId);
    }
  }, [
    effectiveSessionId,
    loadRemoteDir,
    setTargetSession,
    pushToast,
    t.sftp.openSftpFailed,
  ]);

  const uploadLocalPaths = useCallback(
    async (paths: string[]) => {
      if (!effectiveSessionId || paths.length === 0) return;
      const curRemote =
        useSftpStore.getState().remoteDirsBySession[effectiveSessionId];
      if (!curRemote) return;
      let completed = 0;
      for (const localPath of paths) {
        const clean = localPath.replace(/[\\/]+$/, "");
        // Guard against accidentally uploading an entire Windows drive root (e.g. `C:\` -> `C:`) or `/`
        if (!clean || /^[A-Za-z]:$/.test(clean)) {
          pushToast(
            "warning",
            locale === "zh-CN"
              ? "不支持直接上传整个磁盘根目录，请进入具体文件夹后选择。"
              : "Uploading an entire drive root is not allowed; open a subfolder first.",
          );
          continue;
        }
        const name = clean.split(/[\\/]/).pop() ?? "file";
        const remotePath = joinRemote(curRemote.path, name);
        try {
          await uploadFile(effectiveSessionId, clean, remotePath);
          completed++;
          if (paths.length === 1) {
            pushToast("success", formatMessage(t.sftp.transferComplete, { name }));
          }
        } catch (err) {
          if (normalizeIpcError(err).code === "CANCELLED") continue;
          pushToast(
            "error",
            formatMessage(t.sftp.transferFailed, { error: String(err) }),
          );
        }
      }
      if (completed > 0 && paths.length > 1) {
        pushToast("success", formatMessage(t.sftp.batchUploaded, { count: completed }));
      }
      // Refresh once per batch and don't navigate back if the user changed folders.
      const current = useSftpStore.getState();
      if (completed && current.remoteDirsBySession[effectiveSessionId]?.path === curRemote.path) {
        await current.loadRemoteDir(effectiveSessionId, curRemote.path, { force: true, background: true });
      }
    },
    [
      effectiveSessionId,
      locale,
      uploadFile,
      pushToast,
      t.sftp.transferComplete,
      t.sftp.batchUploaded,
      t.sftp.transferFailed,
    ],
  );

  const handlePasteFiles = useCallback(async () => {
    const pane = remotePaneRef.current;
    const session = sessions.find((s) => s.id === effectiveSessionId);
    if (!pane || !session || !remoteDir || loadingRemote || pastePending.current || hasActiveOverlay()) return;
    const stillHere = () =>
      pane === remotePaneRef.current && pane.getClientRects().length > 0 &&
      pane.dataset.session === session.id &&
      useSessionStore.getState().sessions.some((s) => s.id === session.id && s.status === "connected") &&
      useSftpStore.getState().remoteDirsBySession[session.id]?.path === remoteDir.path;
    pastePending.current = true;
    try {
      const paths = [...new Set(await apiBridge.clipboardFiles())];
      if (!stillHere() || hasActiveOverlay()) return;
      if (!paths.length) return pushToast("info", t.sftp.noClipboardFiles);
      const names = paths.map((path) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop()!);
      if (new Set(names).size !== names.length) return pushToast("warning", t.sftp.pasteDuplicate);
      const existing = new Set(remoteDir.entries.map((entry) => entry.name));
      const conflicts = names.filter((name) => existing.has(name)).length;
      const lines = names.slice(0, 5);
      if (names.length > lines.length) lines.push(`+${names.length - lines.length}`);
      if (conflicts) lines.push(formatMessage(t.sftp.pasteConflict, { count: conflicts }));
      const ok = await requestConfirm({
        title: formatMessage(t.sftp.pasteConfirm, { count: paths.length }),
        highlightTarget: `${formatHostDisplayAddress({
          username: session.username,
          hostname: session.hostname,
          port: session.port,
          showIp: isHostIpRevealed(
            resolveHostIpKey(session),
            hostIpsVisible,
            hostIpOverrides,
          ),
          omitDefaultPort: true,
        })}:${remoteDir.path}`,
        message: lines.join("\n"),
        confirmLabel: t.sftp.upload,
        danger: conflicts > 0,
      });
      if (!stillHere()) {
        if (ok) pushToast("warning", t.sftp.pasteChanged);
        return;
      }
      pane.querySelector<HTMLElement>("[data-file-list]")?.focus({ preventScroll: true });
      if (!ok) return;
      await uploadLocalPaths(paths);
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      pastePending.current = false;
    }
  }, [sessions, effectiveSessionId, remoteDir, loadingRemote, pushToast, t.sftp, uploadLocalPaths, hostIpsVisible, hostIpOverrides]);

  // Native OS drag-and-drop with true hit-testing against remotePaneRef bounds
  useEffect(() => {
    if (!effectiveSessionId) return;
    let unlisten = () => {};
    let active = true;

    void windowBridge
      .onFileDrop((payload) => {
        if (!active) return;
        if (payload.type === "enter" || payload.type === "over") {
          setOsDragOver(isPointInElement(remotePaneRef.current, payload.position));
        } else if (payload.type === "leave") {
          setOsDragOver(false);
        } else if (payload.type === "drop") {
          const hit = isPointInElement(remotePaneRef.current, payload.position);
          setOsDragOver(false);
          if (hit && payload.paths.length > 0) {
            void uploadLocalPaths(payload.paths);
          }
        }
      })
      .then((fn) => {
        if (active) {
          unlisten = fn;
        } else {
          fn();
        }
      });

    return () => {
      active = false;
      setOsDragOver(false);
      unlisten();
    };
  }, [effectiveSessionId, uploadLocalPaths]);

  const handleToggleHidden = useCallback(() => {
    setShowHidden(!useSftpStore.getState().showHidden);
  }, [setShowHidden]);

  const handleNavigateLocal = useCallback(
    (path: string) => {
      void loadLocalDir(path).catch((err) => pushToast("error", String(err)));
    },
    [loadLocalDir, pushToast],
  );

  const handleRefreshLocal = useCallback(() => {
    const cur = useSftpStore.getState().localDir?.path;
    void loadLocalDir(cur, { force: true }).catch((err) =>
      pushToast("error", String(err)),
    );
  }, [loadLocalDir, pushToast]);

  const handleNavigateRemote = useCallback(
    (path: string) => {
      if (!effectiveSessionId) return;
      void loadRemoteDir(effectiveSessionId, path).catch((err) =>
        pushToast("error", String(err)),
      );
    },
    [effectiveSessionId, loadRemoteDir, pushToast],
  );

  const handleRefreshRemote = useCallback(() => {
    if (!effectiveSessionId) return;
    const cur =
      useSftpStore.getState().remoteDirsBySession[effectiveSessionId]?.path ?? ".";
    void loadRemoteDir(effectiveSessionId, cur, { force: true }).catch((err) =>
      pushToast("error", String(err)),
    );
  }, [effectiveSessionId, loadRemoteDir, pushToast]);

  const handleUploadLocalEntry = useCallback(
    async (entry: FileEntry) => {
      await uploadLocalPaths([entry.path]);
    },
    [uploadLocalPaths],
  );

  const handleBatchUploadLocal = useCallback(
    async (entries: FileEntry[]) => {
      await uploadLocalPaths(entries.map((e) => e.path));
    },
    [uploadLocalPaths],
  );

  const handleUploadPickedFiles = useCallback(async () => {
    if (!effectiveSessionId) return;
    const files = await dialogBridge.pickLocalFiles();
    if (files.length > 0) {
      await uploadLocalPaths(files);
    }
  }, [effectiveSessionId, uploadLocalPaths]);

  const handleDownloadRemoteEntry = useCallback(
    async (entry: FileEntry) => {
      if (!effectiveSessionId) return;
      const curLocal = useSftpStore.getState().localDir;
      let dest: string | null = null;
      if (!drawerMode && curLocal && curLocal.path !== "__roots__") {
        dest = joinLocal(curLocal.path, entry.name);
      } else if (entry.isDir) {
        const pickedDir = await dialogBridge.pickDirectory();
        if (pickedDir) dest = joinLocal(pickedDir, entry.name);
      } else {
        dest = await dialogBridge.pickSavePath(entry.name);
      }
      if (!dest) return;

      try {
        await downloadFile(effectiveSessionId, entry.path, dest);
        pushToast(
          "success",
          formatMessage(t.sftp.transferComplete, { name: entry.name }),
        );
      } catch (err) {
        if (normalizeIpcError(err).code === "CANCELLED") return;
        pushToast(
          "error",
          formatMessage(t.sftp.transferFailed, { error: String(err) }),
        );
      }
    },
    [
      drawerMode,
      effectiveSessionId,
      downloadFile,
      pushToast,
      t.sftp.transferComplete,
      t.sftp.transferFailed,
    ],
  );

  const handleBatchDownloadRemote = useCallback(
    async (entries: FileEntry[]) => {
      if (!effectiveSessionId || entries.length === 0) return;
      const curLocal = useSftpStore.getState().localDir;
      let baseDir: string | null = null;
      if (!drawerMode && curLocal && curLocal.path !== "__roots__") {
        baseDir = curLocal.path;
      } else {
        baseDir = await dialogBridge.pickDirectory();
      }
      if (!baseDir) return;

      for (const entry of entries) {
        const dest = joinLocal(baseDir, entry.name);
        try {
          await downloadFile(effectiveSessionId, entry.path, dest);
          pushToast(
            "success",
            formatMessage(t.sftp.transferComplete, { name: entry.name }),
          );
        } catch (err) {
          if (normalizeIpcError(err).code === "CANCELLED") continue;
          pushToast(
            "error",
            formatMessage(t.sftp.transferFailed, { error: String(err) }),
          );
        }
      }
    },
    [
      drawerMode,
      effectiveSessionId,
      downloadFile,
      pushToast,
      t.sftp.transferComplete,
      t.sftp.transferFailed,
    ],
  );

  const handleDropOnLocal = useCallback(
    ({ source, entry }: { source: "local" | "remote"; entry: FileEntry }) => {
      if (source === "remote") void handleDownloadRemoteEntry(entry);
    },
    [handleDownloadRemoteEntry],
  );

  const handleDropOnRemote = useCallback(
    ({ source, entry }: { source: "local" | "remote"; entry: FileEntry }) => {
      if (source === "local") void handleUploadLocalEntry(entry);
    },
    [handleUploadLocalEntry],
  );

  const handleOpenMkdir = useCallback(() => {
    setMkdirOpen(true);
  }, []);

  const handleCreateFolder = useCallback(
    async (folderName: string) => {
      if (!effectiveSessionId) return;
      const curRemote =
        useSftpStore.getState().remoteDirsBySession[effectiveSessionId];
      if (!curRemote) return;
      try {
        await apiBridge.sftpMkdir(
          effectiveSessionId,
          joinRemote(curRemote.path, folderName),
        );
        await loadRemoteDir(effectiveSessionId, curRemote.path, { force: true, background: true });
      } catch (err) {
        pushToast("error", String(err));
        throw err;
      }
    },
    [effectiveSessionId, loadRemoteDir, pushToast],
  );

  const handleOpenRename = useCallback((entry: FileEntry) => {
    setRenameTarget(entry);
  }, []);

  const handleApplyRename = useCallback(
    async (entry: FileEntry, newName: string) => {
      if (!effectiveSessionId) return;
      const curRemote =
        useSftpStore.getState().remoteDirsBySession[effectiveSessionId];
      if (!curRemote) return;
      try {
        await apiBridge.sftpRename(
          effectiveSessionId,
          entry.path,
          joinRemote(curRemote.path, newName),
        );
        await loadRemoteDir(effectiveSessionId, curRemote.path, { force: true, background: true });
      } catch (err) {
        pushToast("error", String(err));
        throw err;
      }
    },
    [effectiveSessionId, loadRemoteDir, pushToast],
  );

  const handleOpenChmod = useCallback((entry: FileEntry) => {
    setChmodTarget(entry);
  }, []);

  const handleApplyChmod = useCallback(
    async (entry: FileEntry, modeOctal: number) => {
      if (!effectiveSessionId) return;
      const curRemote =
        useSftpStore.getState().remoteDirsBySession[effectiveSessionId];
      if (!curRemote) return;
      try {
        await apiBridge.sftpChmod(effectiveSessionId, entry.path, modeOctal);
        await loadRemoteDir(effectiveSessionId, curRemote.path, { force: true, background: true });
      } catch (err) {
        pushToast("error", String(err));
        throw err;
      }
    },
    [effectiveSessionId, loadRemoteDir, pushToast],
  );

  const handleDelete = useCallback(
    async (entry: FileEntry) => {
      if (!effectiveSessionId) return;
      const curRemote =
        useSftpStore.getState().remoteDirsBySession[effectiveSessionId];
      if (!curRemote) return;
      try {
        await apiBridge.sftpDelete(effectiveSessionId, entry.path, entry.isDir);
        await loadRemoteDir(effectiveSessionId, curRemote.path, { force: true, background: true });
      } catch (err) {
        pushToast("error", String(err));
      }
    },
    [effectiveSessionId, loadRemoteDir, pushToast],
  );

  const handleBatchDeleteRemote = useCallback(
    async (entries: FileEntry[]) => {
      if (!effectiveSessionId || entries.length === 0) return;
      const curRemote =
        useSftpStore.getState().remoteDirsBySession[effectiveSessionId];
      if (!curRemote) return;
      for (const entry of entries) {
        try {
          await apiBridge.sftpDelete(effectiveSessionId, entry.path, entry.isDir);
        } catch (err) {
          pushToast("error", String(err));
        }
      }
      await loadRemoteDir(effectiveSessionId, curRemote.path, { force: true, background: true }).catch(
        () => {},
      );
    },
    [effectiveSessionId, loadRemoteDir, pushToast],
  );

  const handlePreview = useCallback((entry: FileEntry) => {
    setPreviewPath(entry.path);
  }, []);

  const handleClosePreview = useCallback(() => {
    setPreviewPath(null);
  }, []);

  if (!effectiveSessionId) {
    return (
      <SessionLauncherCard
        purpose="sftp"
        onConnected={(sid) => {
          // Setting targetSessionId triggers the existing useEffect to load "." exactly once.
          setTargetSession(sid);
        }}
      />
    );
  }

  return (
    <div
      className={`h-full flex flex-col overflow-hidden ${drawerMode ? "" : "pb-14 md:pb-0"}`}
    >
      {!drawerMode && (
        <div className="px-4 @md:px-6 pt-4 pb-3 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <h1 className="text-[18px] @md:text-[20px] font-semibold tracking-tight">
            {t.sftp.title}
          </h1>

          <div className="flex items-center gap-2 min-w-0">
            <span
              className="text-[12px] hidden @sm:inline shrink-0"
              style={{ color: "var(--text-muted)" }}
            >
              {t.sftp.selectSession}:
            </span>
            <GlassSelect
              size="sm"
              className="w-48 @md:w-60"
              value={effectiveSessionId}
              onChange={setTargetSession}
              ariaLabel={t.sftp.selectSession}
              options={sessions.map((s) => ({
                value: s.id,
                label: s.label,
                description: formatHostDisplayAddress({
                  username: s.username,
                  hostname: s.hostname,
                  port: s.port,
                  showIp: isHostIpRevealed(
                    resolveHostIpKey(s),
                    hostIpsVisible,
                    hostIpOverrides,
                  ),
                  omitDefaultPort: true,
                }),
              }))}
            />
          </div>
        </div>
      )}

      {!drawerMode && androidBridgeAvailable && !storageGranted && (
        <div
          className="mx-4 @md:mx-6 mb-3 px-3 py-2 rounded-lg flex flex-wrap items-center justify-between gap-2 text-[12px]"
          style={{
            background: "var(--status-warning-soft)",
            border: "1px solid var(--status-warning)",
            color: "var(--text-primary)",
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert size={15} style={{ color: "var(--status-warning)" }} className="shrink-0" />
            <span className="truncate">
              {locale === "zh-CN"
                ? "尚未授予本机存储读写权限，SFTP 本地浏览与传输将受限。"
                : "Storage read/write permission is required for SFTP local browsing and transfers."}
            </span>
          </div>
          <button
            type="button"
            onClick={() => requestAndroidStoragePermission()}
            className="px-2.5 py-1 rounded-md text-[11.5px] font-medium cursor-pointer shrink-0"
            style={{
              background: "var(--accent)",
              color: "var(--text-inverse)",
            }}
          >
            {locale === "zh-CN" ? "去授权" : "Grant access"}
          </button>
        </div>
      )}

      {/* Dual-Pane (Container-Responsive) or Single Remote Pane (Drawer) */}
      <div
        className={`mobile-dock-safe flex-1 min-h-0 grid gap-3 overflow-y-auto ${
          drawerMode
            ? "grid-cols-1 p-2"
            : "grid-cols-1 auto-rows-[minmax(280px,1fr)] @min-[560px]:grid-cols-2 @min-[560px]:auto-rows-fr px-4 @md:px-6 pb-3"
        }`}
      >
        {!drawerMode && (
          <FilePane
            kind="local"
            sessionKey="local"
            title={t.sftp.localPane}
            listing={localDir}
            loading={loadingLocal}
            showHidden={showHidden}
            onToggleHidden={handleToggleHidden}
            onNavigate={handleNavigateLocal}
            onRefresh={handleRefreshLocal}
            onTransferAction={handleUploadLocalEntry}
            onBatchTransfer={handleBatchUploadLocal}
            onDropEntry={handleDropOnLocal}
          />
        )}

        <FilePane
          kind="remote"
          sessionKey={effectiveSessionId}
          paneRef={remotePaneRef}
          title={t.sftp.remotePane}
          listing={remoteDir}
          loading={loadingRemote}
          showHidden={showHidden}
          compact={drawerMode}
          externalDragOver={osDragOver}
          onToggleHidden={handleToggleHidden}
          onNavigate={handleNavigateRemote}
          onRefresh={handleRefreshRemote}
          onTransferAction={handleDownloadRemoteEntry}
          onBatchTransfer={handleBatchDownloadRemote}
          onBatchDelete={handleBatchDeleteRemote}
          onUploadPickedFiles={handleUploadPickedFiles}
          onPasteFiles={isWindowsDesktop() ? handlePasteFiles : undefined}
          onMkdir={handleOpenMkdir}
          onRename={handleOpenRename}
          onChmod={handleOpenChmod}
          onDelete={handleDelete}
          onPreview={handlePreview}
          onDropEntry={handleDropOnRemote}
        />
      </div>

      {/* Rich Liquid Glass Transfer Progress Queue */}
      <TransferQueue />

      {/* Bespoke Liquid Glass SFTP Modals (ZERO native browser prompt/confirm!) */}
      <NewFolderModal
        open={mkdirOpen}
        parentPath={remoteDir?.path ?? "/"}
        onClose={() => setMkdirOpen(false)}
        onCreate={handleCreateFolder}
      />

      <RenameModal
        entry={renameTarget}
        onClose={() => setRenameTarget(null)}
        onRename={handleApplyRename}
      />

      <ChmodModal
        entry={chmodTarget}
        onClose={() => setChmodTarget(null)}
        onApply={handleApplyChmod}
      />

      {/* Inline Remote Text Preview / Editor */}
      <FilePreviewModal
        open={previewPath !== null}
        sessionId={effectiveSessionId}
        filePath={previewPath}
        onSaved={handleRefreshRemote}
        onClose={handleClosePreview}
      />
    </div>
  );
};
