import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  Fingerprint,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  RefreshCw,
  Server,
  ShieldCheck,
  User,
} from "lucide-react";
import { create } from "zustand";
import { getDictionary } from "../../i18n";
import { isDesktopRuntime, normalizeIpcError } from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import { useHostStore } from "../../store/useHostStore";
import { useKeyStore } from "../../store/useKeyStore";
import { useSessionStore } from "../../store/useSessionStore";
import type { AuthType, HostProfile, SessionInfo } from "../../types/api";
import {
  formatHostDisplayAddress,
  isHostIpRevealed,
} from "../../utils/hostDisplay";
import { GlassCheckbox } from "../common/GlassControls";
import { HostIpToggle } from "../common/HostIpToggle";
import { Modal } from "../common/Modal";
import { InlineKeyPicker, LocalSshIdentityPicker } from "../keys/InlineKeyPicker";

export type ConnectFlowStep = "target" | "auth" | "hostkey" | "connecting";

interface HostKeyPromptState {
  kind: "unknown" | "mismatch";
  host: string;
  algorithm: string;
  fingerprint: string;
  expected?: string;
}

let connectFlowNonceSeq = 1;

export interface GuidedConnectParams {
  host?: HostProfile | null;
  initial?: {
    name?: string;
    hostname?: string;
    port?: number;
    username?: string;
    authType?: AuthType;
    password?: string;
    keyId?: string | null;
    identityFile?: string | null;
    keepaliveSecs?: number;
    notes?: string;
  };
  /** When true (e.g. launched from SFTP or Monitor), keeps user in current view instead of jumping to terminal tab. */
  stayInCurrentView?: boolean;
  /** When set, reconnects this existing terminal tab in-place (preserving xterm scrollback, SFTP & Monitor state). */
  reconnectTabKey?: string;
  /** Optional auth/hostkey error from a failed manual reconnect so the wizard lands directly on the recovery step. */
  initialError?: unknown;
  purpose?: "terminal" | "sftp" | "monitor";
  onConnected?: (session: SessionInfo) => void;
}

interface ConnectFlowStoreState {
  active: (GuidedConnectParams & { nonce: number }) | null;
  start: (params: GuidedConnectParams) => void;
  close: () => void;
}

const useConnectFlowStore = create<ConnectFlowStoreState>((set) => ({
  active: null,
  start: (params) => set({ active: { ...params, nonce: ++connectFlowNonceSeq } }),
  close: () => set({ active: null }),
}));

/** Opens the interactive step-by-step connection wizard (auto-advances when credentials are complete). */
export function startGuidedConnect(params: GuidedConnectParams): void {
  useConnectFlowStore.getState().start(params);
}

function classifyConnectError(
  rawErr: unknown,
  isZh: boolean,
): {
  step: "target" | "auth" | "hostkey";
  message: string;
  needsPassphrase?: string;
  needsOtpPrompt?: string;
  passwordRejected?: boolean;
  hostKeyPrompt?: HostKeyPromptState;
} {
  const err = normalizeIpcError(rawErr);
  const code = err.code;
  const meta = err.meta ?? {};

  if (code === "HOST_KEY_UNKNOWN") {
    const host = String(meta.host ?? "");
    const algorithm = String(meta.algorithm ?? "ssh");
    const fingerprint = String(meta.fingerprint ?? "");
    return {
      step: "hostkey",
      hostKeyPrompt: { kind: "unknown", host, algorithm, fingerprint },
      message: isZh
        ? "首次连接此服务器，请核对主机公钥指纹后确认信任。"
        : "First time connecting to this server. Verify its host key fingerprint before trusting.",
    };
  }
  if (code === "HOST_KEY_MISMATCH") {
    const host = String(meta.host ?? "");
    const algorithm = String(meta.algorithm ?? "ssh");
    const expected = String(meta.expected ?? "");
    const actual = String(meta.actual ?? "");
    return {
      step: "hostkey",
      hostKeyPrompt: {
        kind: "mismatch",
        host,
        algorithm,
        fingerprint: actual,
        expected,
      },
      message: isZh
        ? "警告：远程主机公钥指纹已发生变化！若非重装系统或更换主机密钥，可能存在中间人攻击风险。"
        : "WARNING: Remote host key fingerprint changed! Unless the server was rebuilt or rotated keys, this may indicate a MITM attack.",
    };
  }
  if (code === "USERNAME_REQUIRED") {
    return {
      step: "target",
      message: isZh
        ? "尚未填写登录用户名，请补充后再继续连接。"
        : "Username is missing — please enter your login username to continue.",
    };
  }
  if (code === "PASSPHRASE_REQUIRED") {
    const path = String(meta.keyPath ?? "");
    const fname = path.split(/[\\/]/).pop() || path;
    return {
      step: "auth",
      needsPassphrase: path,
      message: isZh
        ? `本机私钥「${fname}」受口令保护，请输入解锁口令后继续连接（也可切换其他认证方式）。`
        : `Local key "${fname}" is encrypted. Enter its passphrase to unlock or switch auth method.`,
    };
  }
  if (code === "OTP_REQUIRED") {
    const prompt = String(meta.prompt ?? "Verification code");
    return {
      step: "auth",
      needsOtpPrompt: prompt,
      message: isZh
        ? `服务器要求二次验证（${prompt}），请输入动态验证码后继续。`
        : `Server requires 2FA verification (${prompt}). Enter the code to continue.`,
    };
  }
  if (code === "PASSWORD_REQUIRED") {
    return {
      step: "auth",
      passwordRejected: true,
      message: isZh
        ? "该主机尚未保存登录密码，请在下方输入密码或切换密钥 / 本机 SSH 认证。"
        : "No password is saved for this host. Enter a password or switch to key / local SSH auth.",
    };
  }
  if (code === "KEY_REQUIRED") {
    return {
      step: "auth",
      message: isZh
        ? "请选择一把 SSH 密钥（也可直接导入、新建，或切换为本机 ~/.ssh 关联）。"
        : "Please choose an SSH key, import/generate one inline, or switch to Local ~/.ssh.",
    };
  }
  if (code === "NO_LOCAL_KEY") {
    return {
      step: "auth",
      message: isZh
        ? "未在本机 ~/.ssh 目录找到可用私钥，请指定私钥文件，或切换为密码 / 密钥库认证。"
        : "No local keys found in ~/.ssh. Browse a key file or switch to Password / Vault Key.",
    };
  }
  if (code === "LOCAL_KEY_REJECTED") {
    return {
      step: "auth",
      message: isZh
        ? "服务器拒绝了本机 ~/.ssh 公钥（可能尚未配置 authorized_keys 免密），可切换密码登录或更换密钥。"
        : "Server rejected your local ~/.ssh key(s). Switch to Password or select another key.",
    };
  }
  if (code === "KEY_REJECTED") {
    return {
      step: "auth",
      message: isZh
        ? "服务器拒绝了所选密钥，请更换其他密钥、检查用户名或切换为密码登录。"
        : "Server rejected the selected key. Try another key, check the username, or switch to password.",
    };
  }
  if (code === "PASSWORD_REJECTED") {
    return {
      step: "auth",
      passwordRejected: true,
      message: isZh
        ? "用户名或密码认证被服务器拒绝，请重新输入密码或切换密钥 / 本机 SSH 认证。"
        : "Password authentication was rejected. Re-enter password or switch auth method.",
    };
  }
  if (code === "AUTH_FAILED" || code === "KEY_ERROR") {
    return {
      step: "auth",
      message: isZh ? `认证未通过：${err.message}` : `Authentication failed: ${err.message}`,
    };
  }

  return {
    step: "target",
    message: isZh
      ? `连接目标失败（请检查地址、端口或网络后重试）：${err.message}`
      : `Unable to reach host (verify address/port and retry): ${err.message}`,
  };
}

export const ConnectFlowModalHost: React.FC = () => {
  const active = useConnectFlowStore((s) => s.active);
  const close = useConnectFlowStore((s) => s.close);

  const locale = useAppStore((s) => s.settings.locale);
  const defaultPort = useAppStore((s) => s.settings.defaultPort);
  const defaultKeepalive = useAppStore((s) => s.settings.defaultKeepaliveSecs);
  const hostIpsVisible = useAppStore((s) => s.hostIpsVisible);
  const hostIpOverrides = useAppStore((s) => s.hostIpOverrides);
  const toggleHostIp = useAppStore((s) => s.toggleHostIp);
  const pushToast = useAppStore((s) => s.pushToast);

  const upsertHost = useHostStore((s) => s.upsertHost);
  const loadLocalKeys = useKeyStore((s) => s.loadLocalKeys);
  const connect = useSessionStore((s) => s.connect);
  const reconnectInPlace = useSessionStore((s) => s.reconnectInPlace);
  const updateReconnectSpec = useSessionStore((s) => s.updateReconnectSpec);

  const t = getDictionary(locale);
  const isZh = locale === "zh-CN";

  const [step, setStep] = useState<ConnectFlowStep>("target");
  const [hostname, setHostname] = useState("");
  const [portDraft, setPortDraft] = useState("22");
  const [username, setUsername] = useState("");
  const [authType, setAuthType] = useState<AuthType>("password");
  const [password, setPassword] = useState("");
  const [keyId, setKeyId] = useState("");
  const [identityFile, setIdentityFile] = useState("");
  const [keyPassphrase, setKeyPassphrase] = useState("");
  const [promptPassphraseFor, setPromptPassphraseFor] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [otpPromptLabel, setOtpPromptLabel] = useState<string | null>(null);
  const [passwordRejected, setPasswordRejected] = useState(false);
  const [hostKeyPrompt, setHostKeyPrompt] = useState<HostKeyPromptState | null>(null);
  const [saveProfile, setSaveProfile] = useState(true);
  const [userModifiedAuth, setUserModifiedAuth] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "info" | "error";
    text: string;
  } | null>(null);

  const attemptIdRef = useRef(0);

  const runDial = useCallback(
    async (draft: {
      host?: HostProfile | null;
      displayName?: string;
      notes?: string;
      hostname: string;
      port: number;
      username: string;
      authType: AuthType;
      password: string;
      keyId: string;
      identityFile: string;
      keyPassphrase: string;
      otpCode?: string;
      trustHostKey?: string;
      replaceHostKey?: boolean;
      saveProfile: boolean;
      stayInCurrentView?: boolean;
      reconnectTabKey?: string;
      onConnected?: (session: SessionInfo) => void;
    }) => {
      const attemptId = ++attemptIdRef.current;
      setStep("connecting");
      setFeedback(null);
      setHostKeyPrompt(null);

      try {
        const hostId = draft.host?.id ?? null;

        // Dial the real SSH2 connection first (verifying host key + credentials before persisting!)
        const label =
          draft.host?.name ||
          draft.displayName?.trim() ||
          `${draft.username}@${draft.hostname}`;
        const reqPayload = {
          hostId,
          hostname: draft.hostname.trim(),
          port: draft.port || 22,
          username: draft.username.trim(),
          authType: draft.authType,
          password:
            draft.authType === "password" && draft.password
              ? draft.password
              : null,
          keyId: draft.authType === "key" ? draft.keyId : null,
          identityFile:
            draft.authType === "localSsh"
              ? draft.identityFile
              : null,
          keyPassphrase:
            draft.authType === "localSsh" && draft.keyPassphrase
              ? draft.keyPassphrase
              : null,
          otpCode: draft.otpCode || null,
          trustHostKey: draft.trustHostKey ?? null,
          replaceHostKey: draft.replaceHostKey ?? false,
          keepaliveSecs: draft.host?.keepaliveSecs ?? defaultKeepalive,
          cols: 120,
          rows: 34,
        };

        const sessionInfo = draft.reconnectTabKey
          ? await reconnectInPlace(draft.reconnectTabKey, reqPayload, {
              displayLabel: label,
              focusTab: false,
            })
          : await connect(reqPayload, label, { focusTab: false });

        // If user cancelled mid-handshake, cleanly tear down the orphaned session WITHOUT hijacking activeTab!
        if (attemptId !== attemptIdRef.current) {
          if (!draft.reconnectTabKey) {
            void useSessionStore.getState().closeSession(sessionInfo.sessionId);
          }
          return;
        }

        if (!draft.stayInCurrentView) {
          useAppStore.getState().focusSessionTab(sessionInfo.sessionId);
        }

        // Optionally persist updated credentials / newly completed host config back to vault
        if (draft.saveProfile) {
          const h = draft.host;
          let saveError: unknown = null;
          const saved = await upsertHost({
            id: h?.id ?? null,
            name:
              h?.name ||
              draft.displayName?.trim() ||
              `${draft.username}@${draft.hostname}`,
            hostname: draft.hostname.trim(),
            port: draft.port || 22,
            username: draft.username.trim(),
            authType: draft.authType,
            password:
              draft.authType === "password" && draft.password
                ? draft.password
                : null,
            keyId: draft.authType === "key" ? draft.keyId || null : null,
            identityFile:
              draft.authType === "localSsh"
                ? draft.identityFile || null
                : null,
            group: h?.group || "General",
            tags: h?.tags || [],
            color: h?.color || "#6c72ff",
            keepaliveSecs: h?.keepaliveSecs ?? defaultKeepalive,
            notes: h?.notes || draft.notes || "",
          }).catch((err) => {
            saveError = err;
            return null;
          });

          if (saveError) {
            pushToast(
              "warning",
              isZh
                ? `已连接，但保存主机配置失败：${String(saveError)}`
                : `Connected, but failed to save host settings: ${String(saveError)}`,
            );
          }

          if (saved) {
            const liveSess = useSessionStore
              .getState()
              .sessions.find((s) => s.id === sessionInfo.sessionId);
            if (liveSess) {
              const canAuto =
                !draft.otpCode &&
                !draft.keyPassphrase &&
                (saved.authType === "key"
                  ? Boolean(saved.keyId)
                  : saved.authType === "localSsh"
                    ? true
                    : saved.hasPassword);
              updateReconnectSpec(liveSess.tabKey, {
                hostId: saved.id,
                hostname: saved.hostname,
                port: saved.port,
                username: saved.username,
                authType: saved.authType,
                keyId: saved.authType === "key" ? saved.keyId ?? null : null,
                identityFile:
                  saved.authType === "localSsh"
                    ? saved.identityFile ?? null
                    : null,
                keepaliveSecs: saved.keepaliveSecs,
                canAutoReconnect: canAuto,
              });
            }
          }
        }

        draft.onConnected?.(sessionInfo);
        close();
      } catch (err) {
        if (attemptId !== attemptIdRef.current) return;
        const classified = classifyConnectError(err, isZh);
        setPromptPassphraseFor(classified.needsPassphrase ?? null);
        setOtpPromptLabel(classified.needsOtpPrompt ?? null);
        setPasswordRejected(Boolean(classified.passwordRejected));
        setHostKeyPrompt(classified.hostKeyPrompt ?? null);
        setFeedback({ kind: "error", text: classified.message });
        setStep(classified.step);
      }
    },
    [
      connect,
      reconnectInPlace,
      updateReconnectSpec,
      upsertHost,
      pushToast,
      close,
      defaultKeepalive,
      isZh,
    ],
  );

  // Initialize flow whenever a new guided connection is triggered
  useEffect(() => {
    if (!active) return;
    attemptIdRef.current++;
    void loadLocalKeys();

    const h = active.host;
    const init = active.initial;
    const keyState = useKeyStore.getState();

    // Explicit `initial` overrides always win over `host` so interactive reconnects
    // or caller overrides never silently revert to stale saved profile settings.
    const nextHost = (
      init?.hostname !== undefined ? init.hostname : (h?.hostname ?? "")
    ).trim();
    const nextPort =
      init?.port !== undefined ? init.port : (h?.port ?? defaultPort);
    const nextUser = (
      init?.username !== undefined ? init.username : (h?.username ?? "")
    ).trim();
    const nextAuth: AuthType =
      init?.authType !== undefined
        ? init.authType
        : (h?.authType ?? "password");
    const sameAuthAsSaved = h?.authType === nextAuth;
    const nextPass = init?.password ?? "";
    const rawKeyId =
      nextAuth === "key"
        ? init?.keyId !== undefined
          ? (init.keyId ?? "")
          : sameAuthAsSaved
            ? (h?.keyId ?? "")
            : ""
        : "";
    // Never silently fall back to keys[0] or auto-dial a missing/deleted key ID!
    const missingConfiguredKey =
      nextAuth === "key" &&
      Boolean(rawKeyId) &&
      keyState.loaded &&
      !keyState.keys.some((k) => k.id === rawKeyId);
    const nextKeyId = missingConfiguredKey ? "" : rawKeyId;
    const nextIdentity =
      nextAuth === "localSsh"
        ? init?.identityFile !== undefined
          ? (init.identityFile ?? "")
          : sameAuthAsSaved
            ? (h?.identityFile ?? "")
            : ""
        : "";

    setHostname(nextHost);
    setPortDraft(String(nextPort));
    setUsername(nextUser);
    setAuthType(nextAuth);
    setPassword(nextPass);
    setKeyId(nextKeyId);
    setIdentityFile(nextIdentity);
    setKeyPassphrase("");
    setPromptPassphraseFor(null);
    setOtpCode("");
    setOtpPromptLabel(null);
    setPasswordRejected(false);
    setHostKeyPrompt(null);
    setSaveProfile(Boolean(h));
    setUserModifiedAuth(false);

    // If opened to recover an interactive manual reconnect error, land straight on that recovery step!
    if (active.initialError) {
      const classified = classifyConnectError(active.initialError, isZh);
      setPromptPassphraseFor(classified.needsPassphrase ?? null);
      setOtpPromptLabel(classified.needsOtpPrompt ?? null);
      setPasswordRejected(Boolean(classified.passwordRejected));
      setHostKeyPrompt(classified.hostKeyPrompt ?? null);
      setFeedback({ kind: "error", text: classified.message });
      setStep(classified.step);
      return;
    }

    // Decide initial step smartly:
    // 1. Missing hostname or username -> pause cleanly on Step 1
    if (!nextHost || !nextUser) {
      setStep("target");
      setFeedback({
        kind: "info",
        text: isZh
          ? !nextHost
            ? "请填写服务器地址与登录用户名，随后配置认证方式。"
            : "该主机尚未设置登录用户名，请补充后继续连接。"
          : !nextHost
            ? "Enter the server address and login username to begin."
            : "This host is missing a login username. Fill it in to continue.",
      });
      return;
    }

    // 2. Check if credentials are already ready for automatic dial
    // (Skip auto-dial when reconnecting a session that required interactive credentials so user can enter them!)
    const hasPasswordReady =
      nextAuth === "password" &&
      (Boolean(nextPass) || (sameAuthAsSaved && Boolean(h?.hasPassword)));
    const hasKeyReady = nextAuth === "key" && Boolean(nextKeyId);
    const hasLocalReady = nextAuth === "localSsh";

    if (!active.reconnectTabKey && (hasPasswordReady || hasKeyReady || hasLocalReady)) {
      void runDial({
        host: h,
        displayName: init?.name,
        notes: init?.notes,
        hostname: nextHost,
        port: nextPort,
        username: nextUser,
        authType: nextAuth,
        password: nextPass,
        keyId: nextKeyId,
        identityFile: nextIdentity,
        keyPassphrase: "",
        saveProfile: false, // Already configured; don't overwrite unless user modifies
        stayInCurrentView: active.stayInCurrentView,
        reconnectTabKey: active.reconnectTabKey,
        onConnected: active.onConnected,
      });
    } else {
      setStep("auth");
      setFeedback({
        kind: "info",
        text: isZh
          ? active.reconnectTabKey
            ? "重新连接需要确认身份凭据，请补充后继续重连当前会话。"
            : nextAuth === "password"
              ? "该主机尚未配置密码，请输入密码或切换密钥 / 本机 SSH 免密连接。"
              : missingConfiguredKey
                ? "该主机原先关联的密钥已不存在，请重新选择或导入 SSH 密钥。"
                : "该主机尚未关联 SSH 密钥，请选择/导入密钥，或切换为密码 / 本机 SSH。"
          : active.reconnectTabKey
            ? "Reconnecting this session requires authentication details below."
            : nextAuth === "password"
              ? "No password saved yet. Enter password or switch to Key / Local ~/.ssh."
              : missingConfiguredKey
                ? "The previously assigned SSH key is no longer in the vault. Choose or import a key."
                : "No SSH key selected yet. Pick/import one inline or switch auth method.",
      });
    }
  }, [active?.nonce]);

  if (!active) return null;

  const purposeTitle =
    active.purpose === "sftp"
      ? isZh
        ? "连接并打开 SFTP"
        : "Connect to SFTP"
      : active.purpose === "monitor"
        ? isZh
          ? "连接并开启实时监控"
          : "Connect to Live Monitor"
        : isZh
          ? "连接向导"
          : "SSH Connection";

  const stepIndex = step === "target" ? 0 : step === "auth" ? 1 : 2;
  const steps = [
    { id: "target" as const, label: isZh ? "目标与账号" : "Host & User" },
    { id: "auth" as const, label: isZh ? "身份认证" : "Authentication" },
    { id: "connecting" as const, label: isZh ? "建立连接" : "Handshake" },
  ];

  const handleTargetNext = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hostname.trim() || !username.trim()) {
      pushToast(
        "warning",
        isZh ? "请填写主机地址与用户名" : "Hostname and username are required",
      );
      return;
    }
    setUserModifiedAuth(true);
    setFeedback(null);
    setStep("auth");
  };

  const parsedPortNum = Number.parseInt(portDraft.trim(), 10);
  const resolvedPort =
    Number.isInteger(parsedPortNum) && parsedPortNum >= 1 && parsedPortNum <= 65535
      ? parsedPortNum
      : defaultPort;

  const handleAuthSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hostname.trim() || !username.trim()) {
      setStep("target");
      return;
    }
    setUserModifiedAuth(true);
    void runDial({
      host: active.host,
      displayName: active.initial?.name,
      notes: active.initial?.notes,
      hostname,
      port: resolvedPort,
      username,
      authType,
      password,
      keyId,
      identityFile,
      keyPassphrase,
      otpCode,
      saveProfile,
      stayInCurrentView: active.stayInCurrentView,
      reconnectTabKey: active.reconnectTabKey,
      onConnected: active.onConnected,
    });
  };

  const handleClose = () => {
    attemptIdRef.current++;
    close();
  };

  const ipKey = active.host?.id || active.reconnectTabKey || "connect-flow";
  const ipVisible = isHostIpRevealed(ipKey, hostIpsVisible, hostIpOverrides);
  const displayTargetAddr = formatHostDisplayAddress({
    username: username || "?",
    hostname,
    port: resolvedPort,
    showIp: ipVisible,
  });

  return (
    <Modal
      open={true}
      onClose={handleClose}
      title={purposeTitle}
      subtitle={hostname ? displayTargetAddr : active.host?.name || undefined}
      maxWidth={490}
    >
      <div className="space-y-4">
        {/* Interactive 3-Step Visual Stepper */}
        <div
          className="grid grid-cols-3 gap-1.5 p-1.5 rounded-2xl"
          style={{
            background: "var(--bg-input)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          {steps.map((s, idx) => {
            const done = idx < stepIndex;
            const current = idx === stepIndex;
            const targetReady = Boolean(hostname.trim() && username.trim());
            const clickable =
              step !== "connecting" &&
              (idx === 0 || (idx === 1 && targetReady));
            return (
              <button
                key={s.id}
                type="button"
                disabled={!clickable}
                onClick={() => {
                  if (clickable) {
                    setFeedback(null);
                    setStep(s.id);
                  }
                }}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-xl text-[12px] font-medium transition-all ${
                  clickable ? "cursor-pointer" : "cursor-default"
                }`}
                style={{
                  background: current ? "var(--accent-soft)" : "transparent",
                  color: current
                    ? "var(--accent)"
                    : done
                      ? "var(--text-primary)"
                      : "var(--text-muted)",
                  border: `1px solid ${
                    current ? "var(--accent-border)" : "transparent"
                  }`,
                }}
              >
                <span
                  className="w-4 h-4 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0"
                  style={{
                    background: done
                      ? "var(--status-success-soft)"
                      : current
                        ? "var(--accent)"
                        : "var(--bg-surface-hover)",
                    color: done
                      ? "var(--status-success)"
                      : current
                        ? "#ffffff"
                        : "var(--text-muted)",
                  }}
                >
                  {done ? <Check size={10} strokeWidth={3} /> : idx + 1}
                </span>
                <span className="truncate">{s.label}</span>
              </button>
            );
          })}
        </div>

        {/* Contextual Guidance / Recovery Banner */}
        {feedback && (
          <div
            className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl text-[12.5px] leading-relaxed"
            style={{
              background:
                feedback.kind === "error"
                  ? "var(--status-danger-soft)"
                  : "var(--accent-soft)",
              color:
                feedback.kind === "error"
                  ? "var(--status-danger)"
                  : "var(--text-primary)",
              border: `1px solid ${
                feedback.kind === "error"
                  ? "rgba(244, 63, 94, 0.28)"
                  : "var(--accent-border)"
              }`,
            }}
          >
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span className="flex-1 break-words">{feedback.text}</span>
          </div>
        )}

        {/* STEP 1: Target Host, Port & Username */}
        {step === "target" && (
          <form onSubmit={handleTargetNext} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-3">
                <label
                  className="block text-[12px] font-medium mb-1"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {t.hosts.form.hostname}
                </label>
                <div className="relative">
                  <span
                    className="aether-input-icon left-3 text-[var(--text-muted)]"
                    aria-hidden="true"
                  >
                    <Server size={13.5} />
                  </span>
                  <input
                    autoFocus={!hostname}
                    className="aether-input font-mono pl-9"
                    placeholder="192.168.1.10 / server.example.com"
                    value={hostname}
                    onChange={(e) => setHostname(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div>
                <label
                  className="block text-[12px] font-medium mb-1"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {t.hosts.form.port}
                </label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  className="aether-input font-mono"
                  value={portDraft}
                  onChange={(e) => setPortDraft(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label
                className="block text-[12px] font-medium mb-1"
                style={{ color: "var(--text-secondary)" }}
              >
                {t.hosts.form.username}
              </label>
              <div className="relative">
                <span
                  className="aether-input-icon left-3 text-[var(--text-muted)]"
                  aria-hidden="true"
                >
                  <User size={13.5} />
                </span>
                <input
                  autoFocus={Boolean(hostname)}
                  className="aether-input font-mono pl-9"
                  placeholder="root / ubuntu / admin"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button type="button" onClick={handleClose} className="btn-ghost">
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={!hostname.trim() || !username.trim()}
                className="btn-primary"
              >
                <span>{isZh ? "下一步：认证方式" : "Next: Authentication"}</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </form>
        )}

        {/* STEP 2: Interactive Authentication (Password / Vault Key / Local ~/.ssh) */}
        {step === "auth" && (
          <form onSubmit={handleAuthSubmit} className="space-y-4">
            {/* Compact editable target summary pill */}
            <div
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[12px]"
              style={{
                background: "var(--bg-input)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <div className="flex items-center gap-2 min-w-0 font-mono">
                <Server size={13} style={{ color: "var(--accent)" }} className="shrink-0" />
                <span className="truncate">{displayTargetAddr}</span>
                <HostIpToggle
                  visible={ipVisible}
                  onToggle={() => toggleHostIp(ipKey)}
                  size={12}
                  title={
                    ipVisible
                      ? isZh
                        ? "隐藏 IP"
                        : "Hide IP"
                      : isZh
                        ? "显示 IP"
                        : "Show IP"
                  }
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setFeedback(null);
                  setStep("target");
                }}
                className="text-[11.5px] font-medium shrink-0 cursor-pointer hover:underline"
                style={{ color: "var(--accent)" }}
              >
                {isZh ? "修改" : "Edit"}
              </button>
            </div>

            {/* Authentication Selector */}
            <div>
              <label
                className="block text-[12px] font-medium mb-1.5"
                style={{ color: "var(--text-secondary)" }}
              >
                {t.hosts.form.authType}
              </label>
              {(() => {
                const allowLocalSsh =
                  isDesktopRuntime() ||
                  authType === "localSsh" ||
                  active.host?.authType === "localSsh";
                const authOptions = [
                  {
                    id: "password" as const,
                    label: isZh ? "密码" : "Password",
                    icon: Lock,
                  },
                  {
                    id: "key" as const,
                    label: isZh ? "密钥库" : "Vault Key",
                    icon: KeyRound,
                  },
                  ...(allowLocalSsh
                    ? [
                        {
                          id: "localSsh" as const,
                          label: isZh ? "本机 SSH" : "Local ~/.ssh",
                          icon: Laptop,
                        },
                      ]
                    : []),
                ];
                return (
                  <div
                    className={`grid gap-2 ${authOptions.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}
                  >
                    {authOptions.map((item) => {
                      const Icon = item.icon;
                      const selected = authType === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            if (authType === item.id) return;
                            setAuthType(item.id);
                            setPromptPassphraseFor(null);
                            setKeyPassphrase("");
                            setOtpPromptLabel(null);
                            setOtpCode("");
                            setPasswordRejected(false);
                            setFeedback(null);
                          }}
                          className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-[12px] font-medium cursor-pointer transition-all"
                          style={{
                            background: selected
                              ? "var(--accent-soft)"
                              : "var(--bg-input)",
                            border: `1px solid ${
                              selected
                                ? "var(--accent-border)"
                                : "var(--border-subtle)"
                            }`,
                            color: selected
                              ? "var(--text-primary)"
                              : "var(--text-secondary)",
                          }}
                        >
                          <Icon
                            size={13.5}
                            style={{ color: selected ? "var(--accent)" : undefined }}
                          />
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            {/* Dynamic Auth Input Body */}
            {authType === "password" && (
              <div>
                <label
                  className="block text-[12px] font-medium mb-1"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {t.hosts.form.password}
                </label>
                <input
                  autoFocus
                  type="password"
                  className="aether-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    active.host?.hasPassword && !feedback
                      ? t.hosts.form.passwordKeepHint
                      : t.hosts.form.passwordPlaceholder
                  }
                />
              </div>
            )}

            {authType === "key" && (
              <div>
                <label
                  className="block text-[12px] font-medium mb-1.5"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {t.hosts.form.selectKey}
                </label>
                <InlineKeyPicker
                  value={keyId}
                  onChange={(nextId) => {
                    setKeyId(nextId);
                    if (nextId !== keyId) {
                      setFeedback(null);
                    }
                  }}
                />
              </div>
            )}

            {authType === "localSsh" && (
              <div className="space-y-3">
                <div>
                  <label
                    className="block text-[12px] font-medium mb-1.5"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {isZh ? "本机 ~/.ssh 私钥关联" : "Local ~/.ssh Identity"}
                  </label>
                  <LocalSshIdentityPicker
                    value={identityFile}
                    onChange={(p) => {
                      setIdentityFile(p);
                      setPromptPassphraseFor(null);
                    }}
                  />
                </div>

                {promptPassphraseFor && (
                  <div>
                    <label
                      className="block text-[12px] font-medium mb-1"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {isZh ? "私钥解锁口令 (Passphrase)" : "Key Passphrase"}
                    </label>
                    <input
                      autoFocus
                      type="password"
                      className="aether-input"
                      value={keyPassphrase}
                      onChange={(e) => setKeyPassphrase(e.target.value)}
                      placeholder={
                        isZh
                          ? "输入该本机私钥的解锁密码（仅本次使用，不落盘）"
                          : "Enter passphrase to unlock local key (memory-only)"
                      }
                    />
                  </div>
                )}
              </div>
            )}

            {otpPromptLabel && (
              <div>
                <label
                  className="block text-[12px] font-medium mb-1"
                  style={{ color: "var(--status-warning)" }}
                >
                  {isZh ? `二次验证码 (${otpPromptLabel})` : `2FA / OTP (${otpPromptLabel})`}
                </label>
                <input
                  autoFocus
                  className="aether-input font-mono tracking-widest"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="123456"
                />
              </div>
            )}

            {/* Save back to host profile option + Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <GlassCheckbox
                checked={saveProfile}
                onChange={setSaveProfile}
                label={
                  active.host
                    ? isZh
                      ? "记住此配置到主机"
                      : "Save changes to host"
                    : t.hosts.saveToHosts
                }
              />

              <div className="flex items-center gap-2 ml-auto">
                <button type="button" onClick={handleClose} className="btn-ghost">
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={
                    (authType === "password" &&
                      !password &&
                      (!active.host?.hasPassword || passwordRejected)) ||
                    (authType === "key" && !keyId) ||
                    (Boolean(otpPromptLabel) && !otpCode.trim())
                  }
                  className="btn-primary"
                >
                  {feedback?.kind === "error" ? (
                    <RefreshCw size={13.5} />
                  ) : (
                    <ShieldCheck size={14} />
                  )}
                  <span>
                    {feedback?.kind === "error"
                      ? isZh
                        ? "继续连接"
                        : "Retry Connect"
                      : isZh
                        ? "开始连接"
                        : "Connect"}
                  </span>
                </button>
              </div>
            </div>
          </form>
        )}

        {/* STEP 2.5: Interactive Host Key Fingerprint Verification / MITM Warning */}
        {step === "hostkey" && hostKeyPrompt && (
          <div className="space-y-4">
            <div
              className="rounded-2xl p-4 space-y-3"
              style={{
                background: "var(--bg-input)",
                border: `1px solid ${
                  hostKeyPrompt.kind === "mismatch"
                    ? "rgba(244, 63, 94, 0.35)"
                    : "var(--border-subtle)"
                }`,
              }}
            >
              <div className="flex items-center gap-2.5">
                <span
                  className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                  style={{
                    background:
                      hostKeyPrompt.kind === "mismatch"
                        ? "var(--status-danger-soft)"
                        : "var(--accent-soft)",
                    color:
                      hostKeyPrompt.kind === "mismatch"
                        ? "var(--status-danger)"
                        : "var(--accent)",
                  }}
                >
                  {hostKeyPrompt.kind === "mismatch" ? (
                    <AlertTriangle size={18} />
                  ) : (
                    <Fingerprint size={18} />
                  )}
                </span>
                <div className="min-w-0">
                  <div className="text-[13.5px] font-semibold">
                    {hostKeyPrompt.kind === "mismatch"
                      ? isZh
                        ? "主机公钥指纹已变更"
                        : "Host Key Fingerprint Changed"
                      : isZh
                        ? "验证服务器主机指纹"
                        : "Verify Server Fingerprint"}
                  </div>
                  <div
                    className="text-[11.5px] font-mono truncate"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {hostKeyPrompt.host} · {hostKeyPrompt.algorithm}
                  </div>
                </div>
              </div>

              {hostKeyPrompt.expected && (
                <div className="space-y-1">
                  <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    {isZh ? "此前记录的指纹" : "Previously trusted fingerprint"}
                  </div>
                  <div
                    className="font-mono text-[11.5px] break-all px-2.5 py-1.5 rounded-lg"
                    style={{
                      background: "var(--bg-surface-hover)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    {hostKeyPrompt.expected}
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                  {hostKeyPrompt.kind === "mismatch"
                    ? isZh
                      ? "本次收到的新指纹"
                      : "New fingerprint presented"
                    : isZh
                      ? "SHA-256 指纹"
                      : "SHA-256 Fingerprint"}
                </div>
                <div
                  className="font-mono text-[11.5px] break-all px-2.5 py-1.5 rounded-lg font-medium"
                  style={{
                    background:
                      hostKeyPrompt.kind === "mismatch"
                        ? "var(--status-danger-soft)"
                        : "var(--accent-soft)",
                    color:
                      hostKeyPrompt.kind === "mismatch"
                        ? "var(--status-danger)"
                        : "var(--text-primary)",
                  }}
                >
                  {hostKeyPrompt.fingerprint}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button type="button" onClick={handleClose} className="btn-ghost">
                {t.common.cancel}
              </button>
              <button
                type="button"
                onClick={() =>
                  void runDial({
                    host: active.host,
                    displayName: active.initial?.name,
                    notes: active.initial?.notes,
                    hostname,
                    port: resolvedPort,
                    username,
                    authType,
                    password,
                    keyId,
                    identityFile,
                    keyPassphrase,
                    otpCode,
                    trustHostKey: hostKeyPrompt.fingerprint,
                    replaceHostKey: hostKeyPrompt.kind === "mismatch",
                    // Do not rewrite an already-saved host record just because its fingerprint was trusted!
                    saveProfile: userModifiedAuth ? saveProfile : false,
                    stayInCurrentView: active.stayInCurrentView,
                    reconnectTabKey: active.reconnectTabKey,
                    onConnected: active.onConnected,
                  })
                }
                className={
                  hostKeyPrompt.kind === "mismatch" ? "btn-danger-solid" : "btn-primary"
                }
              >
                <ShieldCheck size={14} />
                <span>
                  {hostKeyPrompt.kind === "mismatch"
                    ? isZh
                      ? "替换指纹并重连"
                      : "Replace & Reconnect"
                    : isZh
                      ? "信任并连接"
                      : "Trust & Connect"}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: Active Handshake Progress */}
        {step === "connecting" && (
          <div className="py-7 flex flex-col items-center justify-center text-center space-y-3">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center"
              style={{
                background: "var(--accent-soft)",
                color: "var(--accent)",
                border: "1px solid var(--accent-border)",
              }}
            >
              <Loader2 size={22} className="animate-spin" />
            </div>
            <div>
              <div className="text-[14px] font-semibold">
                {isZh ? "正在建立加密 SSH 通道..." : "Establishing encrypted SSH session..."}
              </div>
              <div
                className="text-[12px] font-mono mt-1"
                style={{ color: "var(--text-muted)" }}
              >
                {displayTargetAddr} ·{" "}
                {authType === "localSsh"
                  ? isZh
                    ? "本机 ~/.ssh 关联"
                    : "Local ~/.ssh"
                  : authType === "key"
                    ? isZh
                      ? "密钥认证"
                      : "Vault Key"
                    : isZh
                      ? "密码认证"
                      : "Password"}
              </div>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="btn-ghost text-[12px] mt-1"
            >
              {t.common.cancel}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
};
