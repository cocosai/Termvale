import { create } from "zustand";
import { apiBridge, base64ToBytes, normalizeIpcError } from "../services/bridge";
import type {
  ConnectRequest,
  ProxyConfigInput,
  SessionInfo,
  SessionStreamEvent,
} from "../types/api";
import { useAppStore } from "./useAppStore";
import { useHostStore } from "./useHostStore";
import { useMonitorStore } from "./useMonitorStore";
import { useSftpStore } from "./useSftpStore";

const INTERACTIVE_AUTH_CODES = new Set([
  "HOST_KEY_UNKNOWN",
  "HOST_KEY_MISMATCH",
  "USERNAME_REQUIRED",
  "PASSWORD_REQUIRED",
  "PASSWORD_REJECTED",
  "PASSPHRASE_REQUIRED",
  "OTP_REQUIRED",
  "KEY_REQUIRED",
  "KEY_REJECTED",
  "NO_LOCAL_KEY",
  "LOCAL_KEY_REJECTED",
]);

export type SessionStatus = "connecting" | "connected" | "disconnected" | "error";
export type TerminalDrawer = "sftp" | "monitor" | "tunnels" | "snippets" | null;
export type SplitDirection = "horizontal" | "vertical";

/** Sanitized reconnect specification (NEVER persists plaintext passwords/passphrases/OTP in Zustand). */
export interface SanitizedReconnectSpec {
  hostId: string | null;
  hostname: string;
  port: number;
  username: string;
  authType: ConnectRequest["authType"];
  keyId: string | null;
  identityFile: string | null;
  proxy?: Omit<ProxyConfigInput, "password" | "clearPassword"> | null;
  keepaliveSecs: number;
  canAutoReconnect: boolean;
}

export interface ActiveSession {
  /** Current live Rust backend session ID (updated seamlessly on in-place reconnect). */
  id: string;
  /** Immutable UI tab key so xterm.js & scrollback survive reconnects intact. */
  tabKey: string;
  hostId: string | null;
  label: string;
  hostname: string;
  port: number;
  username: string;
  status: SessionStatus;
  errorMessage: string | null;
  connectedAt: string;
  reconnectAttempt: number;
  reconnectSpec: SanitizedReconnectSpec;
}

type DataListener = (chunk: Uint8Array) => void;

const MAX_EARLY_CHUNKS = 256;
const MAX_AUTO_RECONNECT_ATTEMPTS = 4;

function detectHostOsInBackground(info: SessionInfo): void {
  const hostId = info.hostId;
  if (!hostId) return;
  void apiBridge
    .detectHostOs(info.sessionId)
    .then((detectedOs) => {
      if (detectedOs) {
        const host = useHostStore.getState().hosts.find((item) => item.id === hostId);
        if (host?.hostname === info.hostname && host.port === info.port) {
          useHostStore.getState().setDetectedOs(hostId, detectedOs);
        }
      }
    })
    .catch(() => {});
}

// Out-of-band high-throughput byte bus keyed by immutable `tabKey` so reconnects preserve terminal scrollback.
const listeners = new Map<string, Set<DataListener>>();
const earlyBuffers = new Map<string, Uint8Array[]>();
const reconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** Monotonic per-tab stream generation; invalidates stale stream `closed`/`error` events immediately upon manual reconnect/close. */
const streamGenerations = new Map<string, number>();
const reconnectingTabs = new Set<string>();

export const terminalBus = {
  subscribe(tabKey: string, listener: DataListener): () => void {
    let set = listeners.get(tabKey);
    if (!set) {
      set = new Set();
      listeners.set(tabKey, set);
    }
    set.add(listener);

    const pending = earlyBuffers.get(tabKey);
    if (pending && pending.length > 0) {
      earlyBuffers.delete(tabKey);
      for (const chunk of pending) {
        listener(chunk);
      }
    }

    return () => {
      const current = listeners.get(tabKey);
      if (current) {
        current.delete(listener);
        if (current.size === 0) listeners.delete(tabKey);
      }
    };
  },

  emit(tabKey: string, bytes: Uint8Array): void {
    const set = listeners.get(tabKey);
    if (set && set.size > 0) {
      for (const fn of set) fn(bytes);
      return;
    }
    let buf = earlyBuffers.get(tabKey);
    if (!buf) {
      buf = [];
      earlyBuffers.set(tabKey, buf);
    }
    if (buf.length < MAX_EARLY_CHUNKS) {
      buf.push(bytes);
    }
  },

  cleanup(tabKey: string): void {
    listeners.delete(tabKey);
    earlyBuffers.delete(tabKey);
  },
};

function clearReconnectTimer(tabKey: string): void {
  const t = reconnectTimers.get(tabKey);
  if (t) {
    clearTimeout(t);
    reconnectTimers.delete(tabKey);
  }
}

function bumpStreamGen(tabKey: string): number {
  const next = (streamGenerations.get(tabKey) ?? 0) + 1;
  streamGenerations.set(tabKey, next);
  return next;
}

function decodeEventBytes(data: string | number[]): Uint8Array {
  return typeof data === "string" ? base64ToBytes(data) : new Uint8Array(data);
}

function sanitizeProxyForReconnect(
  proxy: ConnectRequest["proxy"],
): SanitizedReconnectSpec["proxy"] {
  if (!proxy || proxy.proxyType === "none") return null;
  return {
    proxyType: proxy.proxyType,
    jumpHostId: proxy.jumpHostId ?? null,
    host: proxy.host ?? null,
    port: proxy.port ?? null,
    username: proxy.username ?? null,
  };
}

/**
 * Resolves effective auth metadata for a live session reconnectSpec without letting
 * stale `savedHost` keys/identities bleed over explicit request overrides.
 */
export function resolveSessionAuthSpec(
  req: Pick<
    ConnectRequest,
    "authType" | "password" | "keyId" | "identityFile" | "otpCode" | "keyPassphrase"
  >,
  savedHost: Pick<
    import("../types/api").HostProfile,
    "authType" | "hasPassword" | "keyId" | "identityFile"
  > | null,
): {
  effectiveAuth: ConnectRequest["authType"] & string;
  keyId: string | null;
  identityFile: string | null;
  canAutoReconnect: boolean;
} {
  const effectiveAuth = req.authType ?? savedHost?.authType ?? "password";
  const sameAuthAsSaved = savedHost?.authType === effectiveAuth;
  const keyId =
    effectiveAuth === "key"
      ? req.keyId !== undefined
        ? req.keyId || null
        : sameAuthAsSaved
          ? savedHost?.keyId ?? null
          : null
      : null;
  const identityFile =
    effectiveAuth === "localSsh"
      ? req.identityFile !== undefined
        ? req.identityFile || null
        : sameAuthAsSaved
          ? savedHost?.identityFile ?? null
          : null
      : null;
  const usedInteractiveSecret = Boolean(req.otpCode || req.keyPassphrase);
  const hasStoredCreds =
    effectiveAuth === "key"
      ? Boolean(keyId)
      : effectiveAuth === "localSsh"
        ? true
        : Boolean(
            savedHost?.authType === "password" &&
              savedHost.hasPassword &&
              !req.password,
          );
  return {
    effectiveAuth,
    keyId,
    identityFile,
    canAutoReconnect: !usedInteractiveSecret && hasStoredCreds,
  };
}

interface SessionState {
  sessions: ActiveSession[];
  activeDrawer: TerminalDrawer;
  /** Back-compat computed mirror for existing callers */
  sftpDrawerOpen: boolean;
  focusedTabKey: string | null;
  setFocusedTabKey: (tabKey: string | null) => void;
  splitSessionId: string | null;
  splitDirection: SplitDirection;
  broadcastIds: string[];

  connect: (
    req: ConnectRequest,
    displayLabel?: string,
    opts?: { focusTab?: boolean },
  ) => Promise<SessionInfo>;
  reconnect: (
    sessionId: string,
    opts?: { isAuto?: boolean; onNeedsInteractive?: (err: unknown) => void },
  ) => Promise<boolean>;
  reconnectInPlace: (
    tabKey: string,
    req: ConnectRequest,
    opts?: { displayLabel?: string; focusTab?: boolean },
  ) => Promise<SessionInfo>;
  updateReconnectSpec: (
    tabKey: string,
    patch: Partial<SanitizedReconnectSpec>,
  ) => void;
  cancelAutoReconnect: (sessionId: string) => void;
  closeSession: (sessionId: string) => Promise<void>;
  moveTab: (tabKey: string, targetKey: string) => void;
  cycleTab: (delta: 1 | -1) => void;
  setActiveDrawer: (drawer: TerminalDrawer) => void;
  toggleDrawer: (drawer: Exclude<TerminalDrawer, null>) => void;
  toggleSftpDrawer: () => void;
  setSftpDrawerOpen: (open: boolean) => void;
  setSplitSession: (sessionId: string | null, dir?: SplitDirection) => void;
  setBroadcastIds: (ids: string[]) => void;
}

const textEncoder = new TextEncoder();

export const useSessionStore = create<SessionState>((set, get) => {
  const wireStream = (tabKey: string, gen: number, getLiveId: () => string | null) => {
    const preQueue: SessionStreamEvent[] = [];

    const dispatch = (sid: string, ev: SessionStreamEvent) => {
      // Ignore stale stream events from intentionally closed/replaced connections!
      if (streamGenerations.get(tabKey) !== gen) return;

      if (ev.event === "data") {
        terminalBus.emit(tabKey, decodeEventBytes(ev.data));
      } else if (ev.event === "closed") {
        const notice = `\r\n\x1b[90m[Termvale] ${ev.data.reason}\x1b[0m\r\n`;
        terminalBus.emit(tabKey, textEncoder.encode(notice));
        set((s) => ({
          broadcastIds: s.broadcastIds.includes(sid) ? [] : s.broadcastIds,
          sessions: s.sessions.map((sess) =>
            sess.tabKey === tabKey && sess.id === sid
              ? { ...sess, status: "disconnected" }
              : sess,
          ),
        }));
        scheduleAutoReconnect(tabKey, sid);
      } else if (ev.event === "error") {
        const notice = `\r\n\x1b[31m[Termvale Error] ${ev.data.message}\x1b[0m\r\n`;
        terminalBus.emit(tabKey, textEncoder.encode(notice));
        set((s) => ({
          broadcastIds: s.broadcastIds.includes(sid) ? [] : s.broadcastIds,
          sessions: s.sessions.map((sess) =>
            sess.tabKey === tabKey && sess.id === sid
              ? { ...sess, status: "error", errorMessage: ev.data.message }
              : sess,
          ),
        }));
        scheduleAutoReconnect(tabKey, sid);
      }
    };

    const onEvent = (ev: SessionStreamEvent) => {
      if (streamGenerations.get(tabKey) !== gen) return;
      const sid = getLiveId();
      if (!sid) {
        preQueue.push(ev);
        return;
      }
      dispatch(sid, ev);
    };

    const flush = (sid: string) => {
      if (streamGenerations.get(tabKey) !== gen) return;
      for (const queued of preQueue.splice(0, preQueue.length)) {
        dispatch(sid, queued);
      }
    };

    return { onEvent, flush };
  };

  const scheduleAutoReconnect = (tabKey: string, failedSessionId: string) => {
    if (!useAppStore.getState().settings.autoReconnect) return;
    if (reconnectingTabs.has(tabKey) || reconnectTimers.has(tabKey)) return;

    const sess = get().sessions.find(
      (s) => s.tabKey === tabKey && s.id === failedSessionId,
    );
    if (!sess || !sess.reconnectSpec.canAutoReconnect) return;
    if (sess.reconnectAttempt >= MAX_AUTO_RECONNECT_ATTEMPTS) {
      set((s) => ({
        sessions: s.sessions.map((item) =>
          item.tabKey === tabKey ? { ...item, reconnectAttempt: 0 } : item,
        ),
      }));
      return;
    }

    const nextAttempt = sess.reconnectAttempt + 1;
    const delayMs = Math.min(16_000, 2000 * Math.pow(2, nextAttempt - 1));

    set((s) => ({
      sessions: s.sessions.map((item) =>
        item.tabKey === tabKey ? { ...item, reconnectAttempt: nextAttempt } : item,
      ),
    }));

    const timer = setTimeout(() => {
      reconnectTimers.delete(tabKey);
      const latest = get().sessions.find((s) => s.tabKey === tabKey);
      if (!latest || latest.id !== failedSessionId || latest.status === "connected" || latest.reconnectAttempt === 0) {
        return;
      }
      if (!useAppStore.getState().settings.autoReconnect || !latest.reconnectSpec.canAutoReconnect) {
        get().cancelAutoReconnect(latest.id);
        return;
      }
      void get().reconnect(latest.id, { isAuto: true });
    }, delayMs);

    reconnectTimers.set(tabKey, timer);
  };

  return {
    sessions: [],
    activeDrawer: null,
    sftpDrawerOpen: false,
    focusedTabKey: null,
    setFocusedTabKey: (focusedTabKey) => set({ focusedTabKey }),
    splitSessionId: null,
    splitDirection: "horizontal",
    broadcastIds: [],

    connect: async (req, displayLabel, opts) => {
      const tabKey =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      const gen = bumpStreamGen(tabKey);
      let resolvedSessionId: string | null = null;
      const stream = wireStream(tabKey, gen, () => resolvedSessionId);

      let info: SessionInfo;
      try {
        info = await apiBridge.connectSsh(req, stream.onEvent);
      } catch (err) {
        streamGenerations.delete(tabKey);
        throw err;
      }
      resolvedSessionId = info.sessionId;

      if (info.hostId) {
        useHostStore.getState().touchLastConnected(info.hostId, info.connectedAt);
      }
      detectHostOsInBackground(info);

      // Determine honestly whether headless auto-reconnect has all credentials needed
      // (prevents fail2ban lockouts from hammering servers that required OTP / one-time password / key passphrase).
      const savedHost = info.hostId
        ? useHostStore.getState().hosts.find((h) => h.id === info.hostId) ?? null
        : null;
      const authSpec = resolveSessionAuthSpec(req, savedHost);

      const session: ActiveSession = {
        id: info.sessionId,
        tabKey,
        hostId: info.hostId,
        label: displayLabel || info.label,
        hostname: info.hostname,
        port: info.port,
        username: info.username,
        status: "connected",
        errorMessage: null,
        connectedAt: info.connectedAt,
        reconnectAttempt: 0,
        reconnectSpec: {
          hostId: info.hostId,
          hostname: info.hostname,
          port: info.port,
          username: info.username,
          authType: authSpec.effectiveAuth,
          keyId: authSpec.keyId,
          identityFile: authSpec.identityFile,
          proxy: sanitizeProxyForReconnect(req.proxy),
          keepaliveSecs: req.keepaliveSecs ?? savedHost?.keepaliveSecs ?? 30,
          canAutoReconnect: authSpec.canAutoReconnect,
        },
      };

      set((s) => ({
        broadcastIds: [],
        sessions: [...s.sessions, session],
      }));

      if (opts?.focusTab !== false) {
        useAppStore.getState().focusSessionTab(session.id);
      }

      stream.flush(info.sessionId);
      return info;
    },

    /** Non-destructive reconnect: preserves tab, xterm instance, and scrollback even if reconnect fails. */
    reconnect: async (sessionId, opts) => {
      const existing = get().sessions.find((s) => s.id === sessionId);
      if (!existing) return false;

      const { tabKey, reconnectSpec } = existing;
      if (reconnectingTabs.has(tabKey)) return false;

      reconnectingTabs.add(tabKey);
      clearReconnectTimer(tabKey);
      // Invalidate the old stream's events BEFORE disconnecting it so its `closed` event
      // never overwrites `connecting` status or triggers a duplicate auto-reconnect!
      const gen = bumpStreamGen(tabKey);

      set((s) => ({
        broadcastIds: [],
        sessions: s.sessions.map((item) =>
          item.tabKey === tabKey
            ? {
                ...item,
                status: "connecting",
                errorMessage: null,
                reconnectAttempt: opts?.isAuto ? item.reconnectAttempt : 0,
              }
            : item,
        ),
      }));

      await apiBridge.disconnectSsh(sessionId).catch(() => {});

      // Bail out cleanly if user closed or replaced the tab while disconnect was in flight.
      if (
        streamGenerations.get(tabKey) !== gen ||
        !get().sessions.some((s) => s.tabKey === tabKey)
      ) {
        reconnectingTabs.delete(tabKey);
        return false;
      }

      let nextSessionId: string | null = null;
      const stream = wireStream(tabKey, gen, () => nextSessionId);

      try {
        const info = await apiBridge.connectSsh(
          {
            hostId: reconnectSpec.hostId,
            hostname: reconnectSpec.hostname,
            port: reconnectSpec.port,
            username: reconnectSpec.username,
            authType: reconnectSpec.authType,
            keyId: reconnectSpec.keyId,
            identityFile: reconnectSpec.identityFile,
            proxy: reconnectSpec.proxy ?? null,
            keepaliveSecs: reconnectSpec.keepaliveSecs,
            cols: 120,
            rows: 34,
          },
          stream.onEvent,
        );
        nextSessionId = info.sessionId;

        // If user closed or replaced the tab while connect was in flight, tear down immediately.
        if (
          streamGenerations.get(tabKey) !== gen ||
          !get().sessions.some((s) => s.tabKey === tabKey)
        ) {
          reconnectingTabs.delete(tabKey);
          void apiBridge.disconnectSsh(info.sessionId).catch(() => {});
          return false;
        }

        if (info.hostId) {
          useHostStore.getState().touchLastConnected(info.hostId, info.connectedAt);
        }
        detectHostOsInBackground(info);

        // Remap Monitor & SFTP sessions seamlessly instead of clearing targetSessionId to sessions[0]!
        useMonitorStore.getState().remapSession(sessionId, info.sessionId);
        useSftpStore.getState().remapSession(sessionId, info.sessionId);

        set((s) => ({
          sessions: s.sessions.map((item) =>
            item.tabKey === tabKey
              ? {
                  ...item,
                  id: info.sessionId,
                  status: "connected",
                  errorMessage: null,
                  connectedAt: info.connectedAt,
                  reconnectAttempt: 0,
                }
              : item,
          ),
          splitSessionId:
            s.splitSessionId === sessionId ? info.sessionId : s.splitSessionId,
        }));

        const app = useAppStore.getState();
        if (app.activeTab === sessionId) {
          app.focusSessionTab(info.sessionId);
        }

        terminalBus.emit(
          tabKey,
          textEncoder.encode("\r\n\x1b[32m[Termvale] Reconnected\x1b[0m\r\n"),
        );
        reconnectingTabs.delete(tabKey);
        stream.flush(info.sessionId);
        return true;
      } catch (err) {
        const msg = String(err);
        reconnectingTabs.delete(tabKey);

        if (
          streamGenerations.get(tabKey) !== gen ||
          !get().sessions.some((s) => s.tabKey === tabKey)
        ) {
          return false;
        }

        const errCode = normalizeIpcError(err).code;
        const needsInteractive = INTERACTIVE_AUTH_CODES.has(errCode);

        const curSess = get().sessions.find((s) => s.tabKey === tabKey);
        const shouldContinueAuto =
          Boolean(opts?.isAuto) &&
          !needsInteractive &&
          useAppStore.getState().settings.autoReconnect &&
          Boolean(curSess?.reconnectSpec.canAutoReconnect) &&
          (curSess?.reconnectAttempt ?? 0) > 0 &&
          (curSess?.reconnectAttempt ?? 0) < MAX_AUTO_RECONNECT_ATTEMPTS;

        set((s) => ({
          sessions: s.sessions.map((item) =>
            item.tabKey === tabKey
              ? {
                  ...item,
                  status: "error",
                  errorMessage: msg,
                  reconnectAttempt: shouldContinueAuto ? item.reconnectAttempt : 0,
                }
              : item,
          ),
        }));
        terminalBus.emit(
          tabKey,
          textEncoder.encode(
            `\r\n\x1b[31m[Termvale] Reconnect failed: ${msg}\x1b[0m\r\n`,
          ),
        );

        if (!opts?.isAuto && needsInteractive && opts?.onNeedsInteractive) {
          opts.onNeedsInteractive(err);
        } else if (shouldContinueAuto && curSess) {
          scheduleAutoReconnect(tabKey, curSess.id);
        }
        return false;
      }
    },

    /** Interactive in-place reconnect invoked by ConnectFlowModal to preserve tab scrollback & SFTP/Monitor state. */
    reconnectInPlace: async (tabKey, req, opts) => {
      const existing = get().sessions.find((s) => s.tabKey === tabKey);
      if (!existing) {
        return get().connect(req, opts?.displayLabel, { focusTab: opts?.focusTab });
      }

      const oldId = existing.id;
      clearReconnectTimer(tabKey);
      reconnectingTabs.add(tabKey);
      const gen = bumpStreamGen(tabKey);

      set((s) => ({
        broadcastIds: [],
        sessions: s.sessions.map((item) =>
          item.tabKey === tabKey
            ? { ...item, status: "connecting", errorMessage: null, reconnectAttempt: 0 }
            : item,
        ),
      }));

      await apiBridge.disconnectSsh(oldId).catch(() => {});

      if (
        streamGenerations.get(tabKey) !== gen ||
        !get().sessions.some((s) => s.tabKey === tabKey)
      ) {
        reconnectingTabs.delete(tabKey);
        throw new Error("Session tab was closed");
      }

      let nextSessionId: string | null = null;
      const stream = wireStream(tabKey, gen, () => nextSessionId);

      try {
        const info = await apiBridge.connectSsh(req, stream.onEvent);
        nextSessionId = info.sessionId;

        if (
          streamGenerations.get(tabKey) !== gen ||
          !get().sessions.some((s) => s.tabKey === tabKey)
        ) {
          reconnectingTabs.delete(tabKey);
          void apiBridge.disconnectSsh(info.sessionId).catch(() => {});
          throw new Error("Session tab was closed");
        }

        if (info.hostId) {
          useHostStore.getState().touchLastConnected(info.hostId, info.connectedAt);
        }
        detectHostOsInBackground(info);

        const savedHost = info.hostId
          ? useHostStore.getState().hosts.find((h) => h.id === info.hostId) ?? null
          : null;
        const authSpec = resolveSessionAuthSpec(req, savedHost);

        useMonitorStore.getState().remapSession(oldId, info.sessionId);
        useSftpStore.getState().remapSession(oldId, info.sessionId);

        set((s) => ({
          sessions: s.sessions.map((item) =>
            item.tabKey === tabKey
              ? {
                  ...item,
                  id: info.sessionId,
                  hostId: info.hostId,
                  label: opts?.displayLabel || item.label || info.label,
                  hostname: info.hostname,
                  port: info.port,
                  username: info.username,
                  status: "connected",
                  errorMessage: null,
                  connectedAt: info.connectedAt,
                  reconnectAttempt: 0,
                  reconnectSpec: {
                    hostId: info.hostId,
                    hostname: info.hostname,
                    port: info.port,
                    username: info.username,
                    authType: authSpec.effectiveAuth,
                    keyId: authSpec.keyId,
                    identityFile: authSpec.identityFile,
                    proxy: sanitizeProxyForReconnect(req.proxy) ?? item.reconnectSpec.proxy ?? null,
                    keepaliveSecs: req.keepaliveSecs ?? savedHost?.keepaliveSecs ?? 30,
                    canAutoReconnect: authSpec.canAutoReconnect,
                  },
                }
              : item,
          ),
          splitSessionId:
            s.splitSessionId === oldId ? info.sessionId : s.splitSessionId,
        }));

        const app = useAppStore.getState();
        if (app.activeTab === oldId || opts?.focusTab) {
          app.focusSessionTab(info.sessionId);
        }

        terminalBus.emit(
          tabKey,
          textEncoder.encode("\r\n\x1b[32m[Termvale] Reconnected\x1b[0m\r\n"),
        );
        reconnectingTabs.delete(tabKey);
        stream.flush(info.sessionId);
        return info;
      } catch (err) {
        reconnectingTabs.delete(tabKey);
        if (
          streamGenerations.get(tabKey) === gen &&
          get().sessions.some((s) => s.tabKey === tabKey)
        ) {
          set((s) => ({
            sessions: s.sessions.map((item) =>
              item.tabKey === tabKey
                ? { ...item, status: "error", errorMessage: String(err), reconnectAttempt: 0 }
                : item,
            ),
          }));
        }
        throw err;
      }
    },

    updateReconnectSpec: (tabKey, patch) => {
      set((s) => ({
        sessions: s.sessions.map((item) =>
          item.tabKey === tabKey
            ? {
                ...item,
                hostId: patch.hostId !== undefined ? patch.hostId : item.hostId,
                reconnectSpec: { ...item.reconnectSpec, ...patch },
              }
            : item,
        ),
      }));
    },

    cancelAutoReconnect: (sessionId) => {
      const existing = get().sessions.find((s) => s.id === sessionId);
      if (!existing) return;
      clearReconnectTimer(existing.tabKey);
      set((s) => ({
        sessions: s.sessions.map((item) =>
          item.tabKey === existing.tabKey ? { ...item, reconnectAttempt: 0 } : item,
        ),
      }));
    },

    closeSession: async (sessionId) => {
      const { sessions, splitSessionId } = get();
      const idx = sessions.findIndex((item) => item.id === sessionId);
      const existing = idx >= 0 ? sessions[idx] : undefined;

      // Synchronously remove session & invalidate stream generation BEFORE awaiting disconnectSsh
      // so an in-flight reconnect can never resurrect a closed tab as a dead zombie terminal.
      if (existing) {
        streamGenerations.delete(existing.tabKey);
        clearReconnectTimer(existing.tabKey);
        reconnectingTabs.delete(existing.tabKey);
        terminalBus.cleanup(existing.tabKey);
      }

      const remaining = existing
        ? sessions.filter((item) => item.tabKey !== existing.tabKey)
        : sessions.filter((item) => item.id !== sessionId);
      set({
        sessions: remaining,
        splitSessionId: splitSessionId === sessionId ? null : splitSessionId,
        broadcastIds: get().broadcastIds.includes(sessionId) ? [] : get().broadcastIds,
      });

      useMonitorStore.getState().clearSession(sessionId);
      useSftpStore.getState().clearSession(sessionId);

      const app = useAppStore.getState();
      if (app.activeTab === sessionId) {
        const nextSession = remaining[Math.max(0, idx - 1)] ?? remaining[0];
        if (nextSession) {
          app.focusSessionTab(nextSession.id);
        } else {
          app.focusVault();
        }
      }

      await apiBridge.disconnectSsh(sessionId).catch(() => {});
    },

    moveTab: (tabKey, targetKey) =>
      set((state) => {
        const from = state.sessions.findIndex((s) => s.tabKey === tabKey);
        const to = state.sessions.findIndex((s) => s.tabKey === targetKey);
        if (from < 0 || to < 0 || from === to) return state;
        const sessions = [...state.sessions];
        sessions.splice(to, 0, ...sessions.splice(from, 1));
        return { sessions };
      }),

    cycleTab: (delta) => {
      const tabs = ["vault", ...get().sessions.map((s) => s.id)];
      if (tabs.length < 2) return;
      const current = useAppStore.getState().activeTab;
      const idx = Math.max(0, tabs.indexOf(current));
      const next = tabs[(idx + delta + tabs.length) % tabs.length];
      if (next === "vault") {
        useAppStore.getState().focusVault();
      } else {
        useAppStore.getState().focusSessionTab(next);
      }
    },

    setActiveDrawer: (drawer) =>
      set({ activeDrawer: drawer, sftpDrawerOpen: drawer === "sftp" }),

    toggleDrawer: (drawer) =>
      set((s) => {
        const next = s.activeDrawer === drawer ? null : drawer;
        return { activeDrawer: next, sftpDrawerOpen: next === "sftp" };
      }),

    toggleSftpDrawer: () => get().toggleDrawer("sftp"),

    setSftpDrawerOpen: (open) =>
      get().setActiveDrawer(
        open
          ? "sftp"
          : get().activeDrawer === "sftp"
            ? null
            : get().activeDrawer,
      ),

    setSplitSession: (sessionId, dir) =>
      set((s) => ({
        splitSessionId: sessionId,
        splitDirection: dir ?? s.splitDirection,
      })),

    setBroadcastIds: (ids) => {
      const active = get().sessions.filter((s) => s.status === "connected" && ids.includes(s.id));
      set({ broadcastIds: active.length >= 2 && active.length === ids.length
        ? active.map((s) => s.id) : [] });
    },
  };
});
