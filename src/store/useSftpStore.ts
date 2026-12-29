import { create } from "zustand";
import { apiBridge, isTauriRuntime, normalizeIpcError } from "../services/bridge";
import type { DirListing, TransferProgressEvent } from "../types/api";
import { useAppStore } from "./useAppStore";

const MAX_REMOTE_CACHE_PER_SESSION = 64;
const MAX_LOCAL_CACHE = 32;
const LOADING_DELAY_MS = 180;
const PROGRESS_THROTTLE_MS = 85;

let localReqSeq = 0;
let localLoadingTimer: ReturnType<typeof setTimeout> | null = null;
interface RemoteRequest {
  background: boolean;
  loading: boolean;
  timer?: ReturnType<typeof setTimeout>;
}
const remoteRequests = new Map<string, RemoteRequest>();

const localDirCache = new Map<string, DirListing>();
const remoteDirCaches = new Map<string, Map<string, DirListing>>();
const lastProgressAt = new Map<string, number>();

function makeTransferId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `tx-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function getSessionCache(sessionId: string): Map<string, DirListing> {
  let map = remoteDirCaches.get(sessionId);
  if (!map) {
    map = new Map();
    remoteDirCaches.set(sessionId, map);
  }
  return map;
}

function invalidateRemoteRequest(sessionId: string): void {
  const request = remoteRequests.get(sessionId);
  if (request?.timer) clearTimeout(request.timer);
  remoteRequests.delete(sessionId);
}

function lruSet(
  cache: Map<string, DirListing>,
  key: string,
  value: DirListing,
  max: number,
) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  if (cache.size > max) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
}

function normalizeRemoteKey(path?: string | null): string | null {
  if (!path) return null;
  const trimmed = path.trim();
  if (!trimmed || trimmed === ".") return null;
  if (trimmed === "/") return "/";
  return trimmed.replace(/\/+$/, "");
}

function listingsEqual(a: DirListing | null | undefined, b: DirListing): boolean {
  if (!a || a.path !== b.path || a.parent !== b.parent) return false;
  if (a.entries.length !== b.entries.length) return false;
  for (let i = 0; i < a.entries.length; i++) {
    const ea = a.entries[i];
    const eb = b.entries[i];
    if (
      ea.name !== eb.name ||
      ea.path !== eb.path ||
      ea.isDir !== eb.isDir ||
      ea.isSymlink !== eb.isSymlink ||
      ea.size !== eb.size ||
      ea.modifiedAt !== eb.modifiedAt ||
      ea.permissions !== eb.permissions ||
      ea.permissionsDisplay !== eb.permissionsDisplay
    ) {
      return false;
    }
  }
  return true;
}

export interface LoadDirOptions {
  force?: boolean;
  /** When true, refreshes `remoteDirsBySession[sessionId]` silently without hijacking `targetSessionId`. */
  background?: boolean;
}

interface SftpState {
  targetSessionId: string | null;
  localDir: DirListing | null;
  remoteDir: DirListing | null;
  remoteDirsBySession: Record<string, DirListing>;
  loadingLocal: boolean;
  loadingRemote: boolean;
  showHidden: boolean;
  transfers: Record<string, TransferProgressEvent>;

  setTargetSession: (sessionId: string | null) => void;
  setShowHidden: (show: boolean) => void;
  remapSession: (oldId: string, newId: string) => void;
  clearSession: (sessionId: string) => void;
  loadLocalDir: (path?: string | null, opts?: LoadDirOptions) => Promise<void>;
  loadRemoteDir: (
    sessionId: string,
    path?: string | null,
    opts?: LoadDirOptions,
  ) => Promise<void>;
  uploadFile: (sessionId: string, localPath: string, remotePath: string) => Promise<void>;
  downloadFile: (sessionId: string, remotePath: string, localPath: string) => Promise<void>;
  cancelTransfer: (transferId: string) => Promise<void>;
  clearCompletedTransfers: () => void;
}

export const useSftpStore = create<SftpState>((set, get) => {
  const applyThrottledProgress = (ev: TransferProgressEvent) => {
    const isTerminal =
      ev.status === "completed" || ev.status === "cancelled" || ev.status === "failed";
    const now = performance.now();
    const last = lastProgressAt.get(ev.transferId) ?? 0;
    if (!isTerminal && now - last < PROGRESS_THROTTLE_MS) {
      return;
    }
    if (isTerminal) {
      lastProgressAt.delete(ev.transferId);
    } else {
      lastProgressAt.set(ev.transferId, now);
    }
    set((s) => ({
      transfers: { ...s.transfers, [ev.transferId]: ev },
    }));
  };

  return {
    targetSessionId: null,
    localDir: null,
    remoteDir: null,
    remoteDirsBySession: {},
    loadingLocal: false,
    loadingRemote: false,
    showHidden: false,
    transfers: {},

    setTargetSession: (sessionId) =>
      set((s) => ({
        targetSessionId: sessionId,
        remoteDir: sessionId ? s.remoteDirsBySession[sessionId] ?? null : null,
        loadingRemote: sessionId ? remoteRequests.get(sessionId)?.loading ?? false : false,
      })),

    setShowHidden: (showHidden) => set({ showHidden }),

    remapSession: (oldId, newId) => {
      invalidateRemoteRequest(oldId);
      const oldCache = remoteDirCaches.get(oldId);
      if (oldCache) {
        remoteDirCaches.delete(oldId);
        remoteDirCaches.set(newId, oldCache);
      }
      set((s) => {
        const copy = { ...s.remoteDirsBySession };
        if (copy[oldId]) {
          copy[newId] = copy[oldId];
          delete copy[oldId];
        }
        const remappedTarget = s.targetSessionId === oldId ? newId : s.targetSessionId;
        return {
          remoteDirsBySession: copy,
          targetSessionId: remappedTarget,
          remoteDir: remappedTarget ? copy[remappedTarget] ?? null : null,
          loadingRemote: s.targetSessionId === oldId ? false : s.loadingRemote,
        };
      });
    },

    clearSession: (sessionId) => {
      invalidateRemoteRequest(sessionId);
      remoteDirCaches.delete(sessionId);
      set((s) => {
        const copy = { ...s.remoteDirsBySession };
        delete copy[sessionId];
        const clearingCurrent = s.targetSessionId === sessionId;
        return {
          remoteDirsBySession: copy,
          targetSessionId: clearingCurrent ? null : s.targetSessionId,
          remoteDir: clearingCurrent ? null : s.remoteDir,
          loadingRemote: clearingCurrent ? false : s.loadingRemote,
        };
      });
    },

    loadLocalDir: async (path, opts) => {
      if (!isTauriRuntime()) return;
      const seq = ++localReqSeq;
      const key = path?.trim() || null;
      const cached = !opts?.force && key ? localDirCache.get(key) : undefined;

      if (localLoadingTimer) {
        clearTimeout(localLoadingTimer);
        localLoadingTimer = null;
      }

      if (cached) {
        if (get().localDir?.path !== cached.path) {
          set({ localDir: cached, loadingLocal: false });
        }
      } else {
        localLoadingTimer = setTimeout(() => {
          if (seq === localReqSeq) set({ loadingLocal: true });
        }, LOADING_DELAY_MS);
      }

      try {
        const listing = await apiBridge.listLocalDir(path);
        if (seq !== localReqSeq) return;
        lruSet(localDirCache, listing.path, listing, MAX_LOCAL_CACHE);
        if (key && key !== listing.path) {
          lruSet(localDirCache, key, listing, MAX_LOCAL_CACHE);
        }

        const cur = get().localDir;
        if (!listingsEqual(cur, listing) || get().loadingLocal) {
          set({ localDir: listing, loadingLocal: false });
        }
      } catch (err) {
        if (seq === localReqSeq && get().loadingLocal) {
          set({ loadingLocal: false });
        }
        if (cached) {
          useAppStore.getState().pushToast("warning", String(err));
        } else {
          throw err;
        }
      } finally {
        if (seq === localReqSeq && localLoadingTimer) {
          clearTimeout(localLoadingTimer);
          localLoadingTimer = null;
        }
      }
    },

    loadRemoteDir: async (sessionId, path, opts) => {
      if (!isTauriRuntime()) return;
      const isBg = Boolean(opts?.background);
      const normKey = normalizeRemoteKey(path);
      const pending = remoteRequests.get(sessionId);
      // A completed file operation may only refresh its original directory.
      if (isBg && ((pending && !pending.background) ||
        get().remoteDirsBySession[sessionId]?.path !== normKey)) return;
      invalidateRemoteRequest(sessionId);
      const request: RemoteRequest = { background: isBg, loading: false };
      remoteRequests.set(sessionId, request);
      const sessionCache = getSessionCache(sessionId);
      const cached = !opts?.force && normKey ? sessionCache.get(normKey) : undefined;

      if (!isBg) {
        if (cached) {
          set((s) => ({
            targetSessionId: sessionId,
            remoteDir: cached,
            remoteDirsBySession: { ...s.remoteDirsBySession, [sessionId]: cached },
            loadingRemote: false,
          }));
        } else {
          get().setTargetSession(sessionId);
          request.timer = setTimeout(() => {
            if (remoteRequests.get(sessionId) !== request) return;
            request.loading = true;
            if (get().targetSessionId === sessionId) set({ loadingRemote: true });
          }, LOADING_DELAY_MS);
        }
      }

      try {
        const listing = await apiBridge.listRemoteDir(sessionId, path);
        if (remoteRequests.get(sessionId) !== request) return;
        lruSet(sessionCache, listing.path, listing, MAX_REMOTE_CACHE_PER_SESSION);
        if (normKey && normKey !== listing.path) {
          lruSet(sessionCache, normKey, listing, MAX_REMOTE_CACHE_PER_SESSION);
        }

        const prevForSess = get().remoteDirsBySession[sessionId];
        const isCurrentTarget = get().targetSessionId === sessionId;
        const needsUpdate =
          !listingsEqual(prevForSess, listing) ||
          (isCurrentTarget && get().loadingRemote);

        if (needsUpdate) {
          set((s) => ({
            remoteDir: s.targetSessionId === sessionId ? listing : s.remoteDir,
            remoteDirsBySession: { ...s.remoteDirsBySession, [sessionId]: listing },
            loadingRemote: s.targetSessionId === sessionId ? false : s.loadingRemote,
          }));
        }
      } catch (err) {
        if (remoteRequests.get(sessionId) !== request || get().targetSessionId !== sessionId) return;
        if (get().loadingRemote) set({ loadingRemote: false });
        if (cached) {
          useAppStore.getState().pushToast("warning", String(err));
        } else if (!isBg) {
          throw err;
        }
      } finally {
        if (remoteRequests.get(sessionId) === request) {
          invalidateRemoteRequest(sessionId);
        }
      }
    },

    uploadFile: async (sessionId, localPath, remotePath) => {
      const transferId = makeTransferId();
      const fileName = localPath.split(/[\\/]/).filter(Boolean).pop() ?? localPath;
      set((s) => ({
        transfers: {
          ...s.transfers,
          [transferId]: {
            transferId,
            sessionId,
            direction: "upload",
            fileName,
            localPath,
            remotePath,
            transferredBytes: 0,
            totalBytes: 0,
            speedBytesPerSec: 0,
            status: "pending",
            error: null,
          },
        },
      }));

      try {
        await apiBridge.sftpUpload(
          sessionId,
          localPath,
          remotePath,
          applyThrottledProgress,
          transferId,
        );
      } catch (err) {
        const isCancelled = normalizeIpcError(err).code === "CANCELLED";
        set((s) => {
          const cur = s.transfers[transferId];
          if (!cur || cur.status === "cancelled") return s;
          return {
            transfers: {
              ...s.transfers,
              [transferId]: isCancelled
                ? { ...cur, status: "cancelled", error: null }
                : { ...cur, status: "failed", error: String(err) },
            },
          };
        });
        throw err;
      }

    },

    downloadFile: async (sessionId, remotePath, localPath) => {
      const transferId = makeTransferId();
      const fileName = remotePath.split("/").filter(Boolean).pop() ?? remotePath;
      set((s) => ({
        transfers: {
          ...s.transfers,
          [transferId]: {
            transferId,
            sessionId,
            direction: "download",
            fileName,
            localPath,
            remotePath,
            transferredBytes: 0,
            totalBytes: 0,
            speedBytesPerSec: 0,
            status: "pending",
            error: null,
          },
        },
      }));

      try {
        await apiBridge.sftpDownload(
          sessionId,
          remotePath,
          localPath,
          applyThrottledProgress,
          transferId,
        );
      } catch (err) {
        const isCancelled = normalizeIpcError(err).code === "CANCELLED";
        set((s) => {
          const cur = s.transfers[transferId];
          if (!cur || cur.status === "cancelled") return s;
          return {
            transfers: {
              ...s.transfers,
              [transferId]: isCancelled
                ? { ...cur, status: "cancelled", error: null }
                : { ...cur, status: "failed", error: String(err) },
            },
          };
        });
        throw err;
      }

      const currentLocal = get().localDir?.path;
      if (currentLocal) {
        await get().loadLocalDir(currentLocal, { force: true }).catch(() => {});
      }
    },

    cancelTransfer: async (transferId) => {
      try {
        await apiBridge.sftpCancelTransfer(transferId);
      } catch {
        // Ignore if transfer already finished
      }
    },

    clearCompletedTransfers: () => {
      set((s) => {
        const next: Record<string, TransferProgressEvent> = {};
        for (const [id, item] of Object.entries(s.transfers)) {
          if (item.status === "pending" || item.status === "running") {
            next[id] = item;
          }
        }
        return { transfers: next };
      });
    },
  };
});
