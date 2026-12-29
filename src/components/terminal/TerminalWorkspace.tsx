import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Code2,
  Columns2,
  Download,
  Eraser,
  FolderSync,
  Keyboard,
  Network,
  Radio,
  RefreshCw,
  Rows2,
  Search,
  X,
} from "lucide-react";
import { getDictionary } from "../../i18n";
import {
  apiBridge,
  clipboardBridge,
  dialogBridge,
  isMobilePlatform,
} from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import { useHostStore } from "../../store/useHostStore";
import {
  useSessionStore,
  type ActiveSession,
  type TerminalDrawer,
} from "../../store/useSessionStore";
import { registerEscapeHandler } from "../../utils/overlayStack";
import {
  formatHostDisplayAddress,
  isHostIpRevealed,
  resolveHostIpKey,
} from "../../utils/hostDisplay";
import { inputBytes, type TerminalInput } from "../../utils/terminalPaste";
import { requestConfirm } from "../common/ConfirmDialog";
import { HostIpToggle } from "../common/HostIpToggle";
import { startGuidedConnect } from "../hosts/ConnectFlowModal";
import { MonitorWorkspace } from "../monitor/MonitorWorkspace";
import { SftpWorkspace } from "../sftp/SftpWorkspace";
import { MobileAccessoryBar } from "./MobileAccessoryBar";
import { BroadcastControl } from "./BroadcastControl";
import { SnippetsDrawer } from "./SnippetsDrawer";
import {
  TerminalInstance,
  type SearchMatchStats,
  type TerminalHandle,
} from "./TerminalInstance";
import { TunnelsDrawer } from "./TunnelsDrawer";

interface TerminalWorkspaceProps {
  activeSessionId: string | null;
}

export const TerminalWorkspace: React.FC<TerminalWorkspaceProps> = ({
  activeSessionId,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const alwaysShowMobileBar = useAppStore((s) => s.settings.alwaysShowMobileBar);
  const hostIpsVisible = useAppStore((s) => s.hostIpsVisible);
  const hostIpOverrides = useAppStore((s) => s.hostIpOverrides);
  const toggleHostIp = useAppStore((s) => s.toggleHostIp);
  const pushToast = useAppStore((s) => s.pushToast);

  const sessions = useSessionStore((s) => s.sessions);
  const activeDrawer = useSessionStore((s) => s.activeDrawer);
  const splitSessionId = useSessionStore((s) => s.splitSessionId);
  const splitDirection = useSessionStore((s) => s.splitDirection);
  const broadcastIds = useSessionStore((s) => s.broadcastIds);
  const toggleDrawer = useSessionStore((s) => s.toggleDrawer);
  const setActiveDrawer = useSessionStore((s) => s.setActiveDrawer);
  const setSplitSession = useSessionStore((s) => s.setSplitSession);
  const setBroadcastIds = useSessionStore((s) => s.setBroadcastIds);
  const reconnect = useSessionStore((s) => s.reconnect);
  const cancelAutoReconnect = useSessionStore((s) => s.cancelAutoReconnect);

  const t = getDictionary(locale);
  const isZh = locale === "zh-CN";
  const mobilePlatform = isMobilePlatform();

  const primarySession =
    sessions.find((s) => s.id === activeSessionId) ?? null;

  // Track focus by immutable `tabKey` so in-place reconnect on a secondary split pane never jumps focus!
  const focusedTabKey = useSessionStore((s) => s.focusedTabKey);
  const setFocusedTabKey = useSessionStore((s) => s.setFocusedTabKey);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [searchStats, setSearchStats] = useState<SearchMatchStats | null>(null);
  // null follows the platform/default setting; a boolean is an explicit
  // per-session override from the keyboard button.
  const [touchBarOverride, setTouchBarOverride] = useState<boolean | null>(null);
  const [splitPickerOpen, setSplitPickerOpen] = useState(false);

  const handles = useRef<Record<string, TerminalHandle | null>>({});
  const refCallbacks = useRef<Record<string, (el: TerminalHandle | null) => void>>({});
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const splitPickerRef = useRef<HTMLDivElement | null>(null);

  const primaryTabKey = primarySession?.tabKey ?? null;

  // Sync focus when user switches primary tab
  useEffect(() => {
    setFocusedTabKey(primaryTabKey);
    setSplitPickerOpen(false);
  }, [primaryTabKey, setFocusedTabKey]);

  // Dismiss split picker on outside click or Escape
  useEffect(() => {
    if (!splitPickerOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        splitPickerRef.current &&
        !splitPickerRef.current.contains(e.target as Node)
      ) {
        setSplitPickerOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    const unregisterEsc = registerEscapeHandler(() => setSplitPickerOpen(false));
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      unregisterEsc();
    };
  }, [splitPickerOpen]);

  // Prune stale handles & ref callbacks when sessions close
  useEffect(() => {
    const aliveKeys = new Set(sessions.map((s) => s.tabKey));
    for (const k of Object.keys(handles.current)) {
      if (!aliveKeys.has(k)) {
        delete handles.current[k];
        delete refCallbacks.current[k];
      }
    }
    if (
      splitSessionId &&
      (!sessions.some((s) => s.id === splitSessionId) ||
        splitSessionId === activeSessionId)
    ) {
      setSplitSession(null);
    }
  }, [sessions, splitSessionId, activeSessionId, setSplitSession]);

  const effectiveSplitSession =
    activeSessionId && splitSessionId && splitSessionId !== activeSessionId
      ? sessions.find((s) => s.id === splitSessionId) ?? null
      : null;

  const isSplit = Boolean(effectiveSplitSession);
  const otherSessions = sessions.filter((s) => s.id !== activeSessionId && s.status === "connected");
  useEffect(() => {
    if (otherSessions.length < 2) setSplitPickerOpen(false);
  }, [otherSessions.length]);

  const openGuidedReconnect = useCallback(
    (sess: ActiveSession, initialError?: unknown) => {
      const savedHost = sess.hostId
        ? useHostStore.getState().hosts.find((h) => h.id === sess.hostId) ?? null
        : null;
      startGuidedConnect({
        host: savedHost,
        initial: {
          name: sess.label,
          hostname: sess.reconnectSpec.hostname,
          port: sess.reconnectSpec.port,
          username: sess.reconnectSpec.username,
          authType: sess.reconnectSpec.authType ?? savedHost?.authType ?? "password",
          keyId: sess.reconnectSpec.keyId,
          identityFile: sess.reconnectSpec.identityFile,
          keepaliveSecs: sess.reconnectSpec.keepaliveSecs,
        },
        reconnectTabKey: sess.tabKey,
        initialError,
        purpose: "terminal",
      });
    },
    [],
  );

  const handleManualReconnect = useCallback(
    (sess: ActiveSession) => {
      if (!sess.reconnectSpec.canAutoReconnect) {
        openGuidedReconnect(sess);
        return;
      }
      void reconnect(sess.id, {
        onNeedsInteractive: (err) => openGuidedReconnect(sess, err),
      });
    },
    [reconnect, openGuidedReconnect],
  );

  const effectiveFocusedTabKey =
    focusedTabKey &&
    (focusedTabKey === primaryTabKey ||
      focusedTabKey === effectiveSplitSession?.tabKey)
      ? focusedTabKey
      : primaryTabKey;

  const focusedTabKeyRef = useRef(effectiveFocusedTabKey);
  focusedTabKeyRef.current = effectiveFocusedTabKey;

  const activeSession =
    sessions.find((s) => s.tabKey === effectiveFocusedTabKey) ??
    primarySession ??
    null;
  const broadcastEnabled = !!activeSession && broadcastIds.includes(activeSession.id);
  const recipients = sessions.filter((s) => broadcastIds.includes(s.id));
  useEffect(() => {
    if (broadcastIds.length && !broadcastEnabled) setBroadcastIds([]);
  }, [broadcastEnabled, broadcastIds, setBroadcastIds]);

  const getActiveHandle = useCallback(() => {
    const key = focusedTabKeyRef.current;
    return key ? handles.current[key] ?? null : null;
  }, []);

  const getHandleRef = useCallback((tabKey: string) => {
    let cb = refCallbacks.current[tabKey];
    if (!cb) {
      cb = (el: TerminalHandle | null) => {
        handles.current[tabKey] = el;
      };
      refCallbacks.current[tabKey] = cb;
    }
    return cb;
  }, []);

  const handleOpenSearch = useCallback(() => {
    setSearchOpen(true);
    requestAnimationFrame(() => searchInputRef.current?.focus());
  }, []);

  const handleFocusPane = useCallback((tabKey: string) => {
    setFocusedTabKey(tabKey);
  }, [setFocusedTabKey]);

  const handleSearchResults = useCallback(
    (tabKey: string, stats: SearchMatchStats | null) => {
      if (tabKey === focusedTabKeyRef.current) {
        setSearchStats(stats);
      }
    },
    [],
  );

  // Listen for global find / clear shortcuts forwarded from App.tsx
  useEffect(() => {
    const onFind = () => handleOpenSearch();
    const onFocus = () => getActiveHandle()?.focus();
    const onClear = () => {
      getActiveHandle()?.clear();
    };
    window.addEventListener("aether-terminal-find", onFind);
    window.addEventListener("aether-terminal-focus", onFocus);
    window.addEventListener("aether-terminal-clear", onClear);
    return () => {
      window.removeEventListener("aether-terminal-find", onFind);
      window.removeEventListener("aether-terminal-focus", onFocus);
      window.removeEventListener("aether-terminal-clear", onClear);
    };
  }, [handleOpenSearch, getActiveHandle]);

  // Clear stale search decorations from inactive split panes when focus switches while search is open
  useEffect(() => {
    if (!searchOpen) return;
    for (const [k, h] of Object.entries(handles.current)) {
      if (k !== effectiveFocusedTabKey) {
        h?.clearSearch();
      }
    }
    setSearchStats(null);
    if (searchQuery) {
      getActiveHandle()?.findNext(searchQuery, {
        caseSensitive,
        regex: useRegex,
      });
    }
  }, [effectiveFocusedTabKey]);

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    setSearchStats(null);
    // Clear search decorations across ALL panes so no stale highlight lingers after split-pane focus shifts.
    for (const h of Object.values(handles.current)) {
      h?.clearSearch();
    }
    getActiveHandle()?.focus();
  }, [getActiveHandle]);

  const runSearch = useCallback(
    (q: string, dir: "next" | "prev" = "next") => {
      const h = getActiveHandle();
      if (!h) return;
      if (!q) {
        h.clearSearch();
        setSearchStats(null);
        return;
      }
      const opts = { caseSensitive, regex: useRegex };
      if (dir === "prev") {
        h.findPrev(q, opts);
      } else {
        h.findNext(q, opts);
      }
    },
    [getActiveHandle, caseSensitive, useRegex],
  );

  const handleExportTranscript = async () => {
    if (!activeSession) return;
    const text = getActiveHandle()?.exportTranscript() ?? "";
    if (!text.trim()) {
      pushToast(
        "info",
        isZh ? "当前终端暂无可导出的会话内容" : "Terminal buffer is empty",
      );
      return;
    }
    const safeName = activeSession.label.replace(/[^a-zA-Z0-9._-]+/g, "_");
    try {
      const status = await dialogBridge.saveTextDocument(
        `${safeName}-transcript.log`,
        text,
        { extension: "log", mimeType: "text/plain" },
      );
      if (status === "saved") {
        pushToast(
          "success",
          isZh ? "终端会话记录已导出" : "Session transcript exported",
        );
      }
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const sendInput = useCallback((sourceId: string, input: TerminalInput, focused: boolean) => {
    const state = useSessionStore.getState();
    const source = state.sessions.find((s) => s.id === sourceId);
    if (source?.status !== "connected") return;
    const targets = focused && state.broadcastIds.includes(sourceId)
      ? state.sessions.filter((s) => state.broadcastIds.includes(s.id) && s.status === "connected")
      : [source];
    const zh = useAppStore.getState().settings.locale === "zh-CN";
    // Validate every target before sending. Mixed shells can use different paste modes.
    const payloads = targets.map((s) =>
      inputBytes(input, !!handles.current[s.tabKey]?.bracketedPaste(), targets.length > 1));
    if (payloads.some((bytes) => !bytes)) {
      pushToast("warning", zh ? "目标终端无法安全填入多行或控制字符，未发送。请复制后检查。" :
        "A target cannot safely insert multiline text or control characters. Nothing sent.");
      return;
    }
    targets.forEach((s, i) => {
      void apiBridge.writeSshBytes(s.id, payloads[i]!).catch((err) => {
        if (targets.length > 1 && state.broadcastIds === useSessionStore.getState().broadcastIds) {
          state.setBroadcastIds([]);
        }
        pushToast("error", `${s.label}: ${String(err)}`);
      });
    });
  }, [pushToast]);

  const formatSessionAddr = useCallback(
    (sess: ActiveSession, omitDefaultPort = false) =>
      formatHostDisplayAddress({
        username: sess.username,
        hostname: sess.hostname,
        port: sess.port,
        showIp: isHostIpRevealed(
          resolveHostIpKey(sess),
          hostIpsVisible,
          hostIpOverrides,
        ),
        omitDefaultPort,
      }),
    [hostIpsVisible, hostIpOverrides],
  );

  const handleRunSnippet = async (command: string, autoEnter: boolean) => {
    if (!activeSession || activeSession.status !== "connected") return;
    if (broadcastEnabled && autoEnter) {
      const ok = await requestConfirm({
        title: isZh ? "在所选会话中执行？" : "Run in selected sessions?",
        highlightTarget: command,
        message: recipients
          .map((s) => `${s.label} (${formatSessionAddr(s, true)})`)
          .join("\n"),
        danger: true,
        confirmLabel: isZh ? "广播执行" : "Run on all",
      });
      if (!ok || broadcastIds !== useSessionStore.getState().broadcastIds ||
        activeSession.tabKey !== focusedTabKeyRef.current) return;
    }
    sendInput(activeSession.id, { text: command, autoEnter }, true);
    getActiveHandle()?.focus();
  };

  const handleMobileCopy = useCallback(async () => {
    const handle = getActiveHandle();
    const selected = handle?.getSelection() ?? "";
    const zh = useAppStore.getState().settings.locale === "zh-CN";
    if (!selected) {
      pushToast(
        "info",
        zh ? "请先长按选中终端文字后再复制" : "Select terminal text first",
      );
      return;
    }
    try {
      await clipboardBridge.writeText(selected);
      handle?.clearSelection();
      pushToast("success", zh ? "已复制选中内容" : "Copied selection");
    } catch {
      pushToast(
        "warning",
        zh ? "复制失败，请长按终端复制" : "Copy failed. Long-press to copy.",
      );
    }
  }, [getActiveHandle, pushToast]);

  const handleMobilePaste = useCallback(async () => {
    const tabKey = focusedTabKeyRef.current;
    if (!tabKey) return;
    const state = useSessionStore.getState();
    const target = state.sessions.find((s) => s.tabKey === tabKey);
    const zh = useAppStore.getState().settings.locale === "zh-CN";
    if (!target || target.status !== "connected") return;
    const initialBroadcast = state.broadcastIds;
    try {
      const text = await clipboardBridge.readText();
      const latestState = useSessionStore.getState();
      const latestTarget = latestState.sessions.find((s) => s.tabKey === tabKey);
      if (
        tabKey !== focusedTabKeyRef.current ||
        initialBroadcast !== latestState.broadcastIds ||
        !latestTarget ||
        latestTarget.status !== "connected"
      ) {
        return;
      }
      if (!text) {
        pushToast("info", zh ? "剪贴板为空" : "Clipboard is empty");
        return;
      }
      sendInput(latestTarget.id, { text }, true);
      handles.current[tabKey]?.focus();
    } catch {
      pushToast(
        "warning",
        zh
          ? "无法读取剪贴板，请长按终端粘贴"
          : "Cannot read clipboard. Long-press terminal to paste.",
      );
    }
  }, [pushToast, sendInput]);

  const defaultMobileBar = mobilePlatform || alwaysShowMobileBar;
  const showMobileBar = touchBarOverride ?? defaultMobileBar;

  const drawerButtons: {
    id: Exclude<TerminalDrawer, null>;
    icon: React.ComponentType<{ size?: number }>;
    label: string;
  }[] = [
    {
      id: "snippets",
      icon: Code2,
      label: isZh ? "片段" : "Snippets",
    },
    {
      id: "tunnels",
      icon: Network,
      label: isZh ? "隧道" : "Tunnels",
    },
    {
      id: "monitor",
      icon: Activity,
      label: t.terminal.toggleMonitor,
    },
    {
      id: "sftp",
      icon: FolderSync,
      label: t.terminal.toggleSftp,
    },
  ];

  return (
    <div className="terminal-frame @container h-full flex flex-col overflow-hidden rounded-none">
      {activeSession && (
        <div
          className="terminal-toolbar px-2 @lg:px-3 py-1.5 shrink-0 bg-[var(--bg-sidebar)] relative z-30"
          style={{ borderBottom: "1px solid var(--border-subtle)" }}
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <div className="flex flex-1 items-center gap-2 min-w-0 @max-lg:pl-1">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{
                  background:
                    activeSession.status === "connected"
                      ? "var(--status-success)"
                      : activeSession.status === "connecting"
                        ? "var(--status-warning)"
                        : activeSession.status === "error"
                          ? "var(--status-danger)"
                          : "var(--text-muted)",
                }}
              />
              {(() => {
                const activeKey = resolveHostIpKey(activeSession);
                const activeIpVisible = isHostIpRevealed(
                  activeKey,
                  hostIpsVisible,
                  hostIpOverrides,
                );
                const activeAddr = formatSessionAddr(activeSession);
                return (
                  <>
                    <span
                      className="font-mono text-[11.5px] truncate"
                      title={activeAddr}
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {activeAddr}
                    </span>
                    <HostIpToggle
                      visible={activeIpVisible}
                      onToggle={() => toggleHostIp(activeKey)}
                      size={12.5}
                      title={
                        activeIpVisible
                          ? isZh
                            ? "隐藏 IP"
                            : "Hide IP"
                          : isZh
                            ? "显示 IP"
                            : "Show IP"
                      }
                    />
                  </>
                );
              })()}
            </div>

            {searchOpen && (
              <div
                className="flex items-center gap-1 px-2 py-0.5 rounded-[10px] min-w-0 @max-6xl:order-last @max-6xl:basis-full"
                style={{
                  background: "var(--bg-input)",
                  border: "1px solid var(--border-default)",
                }}
              >
                <input
                  ref={searchInputRef}
                  autoFocus
                  className="bg-transparent outline-none text-[12px] min-w-0 flex-1 @6xl:flex-none @6xl:w-36"
                  placeholder={t.terminal.searchPlaceholder}
                  value={searchQuery}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSearchQuery(next);
                    runSearch(next, "next");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      runSearch(searchQuery, e.shiftKey ? "prev" : "next");
                    } else if (e.key === "Escape") {
                      closeSearch();
                    }
                  }}
                />

                {searchQuery && searchStats && (
                  <span
                    className="text-[10.5px] font-mono px-1 shrink-0"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {searchStats.resultCount > 0
                      ? `${searchStats.resultIndex + 1}/${searchStats.resultCount}`
                      : "0/0"}
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const next = !caseSensitive;
                    setCaseSensitive(next);
                    if (searchQuery) {
                      getActiveHandle()?.findNext(searchQuery, {
                        caseSensitive: next,
                        regex: useRegex,
                      });
                    }
                  }}
                  className="px-1 py-0.25 rounded text-[10.5px] font-mono cursor-pointer"
                  style={{
                    background: caseSensitive ? "var(--accent-soft)" : "transparent",
                    color: caseSensitive ? "var(--accent)" : "var(--text-muted)",
                  }}
                  title={isZh ? "区分大小写" : "Case sensitive"}
                >
                  Aa
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !useRegex;
                    setUseRegex(next);
                    if (searchQuery) {
                      getActiveHandle()?.findNext(searchQuery, {
                        caseSensitive,
                        regex: next,
                      });
                    }
                  }}
                  className="px-1 py-0.25 rounded text-[10.5px] font-mono cursor-pointer"
                  style={{
                    background: useRegex ? "var(--accent-soft)" : "transparent",
                    color: useRegex ? "var(--accent)" : "var(--text-muted)",
                  }}
                  title={isZh ? "正则表达式" : "Regular expression"}
                >
                  .*
                </button>
                <button
                  type="button"
                  onClick={() => runSearch(searchQuery, "prev")}
                  className="p-0.5 hover:opacity-100 opacity-70 cursor-pointer"
                  title={isZh ? "上一处" : "Previous match"}
                >
                  <ChevronUp size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => runSearch(searchQuery, "next")}
                  className="p-0.5 hover:opacity-100 opacity-70 cursor-pointer"
                  title={isZh ? "下一处" : "Next match"}
                >
                  <ChevronDown size={13} />
                </button>
                <button
                  type="button"
                  onClick={closeSearch}
                  className="p-0.5 hover:opacity-100 opacity-70 cursor-pointer"
                  title={t.common.close}
                >
                  <X size={12} />
                </button>
              </div>
            )}

            <div className="flex items-center justify-between @lg:gap-1 @max-lg:order-1 @max-lg:basis-full">
              <button
                type="button"
                onClick={() => {
                  if (searchOpen) closeSearch();
                  else handleOpenSearch();
                }}
                className="btn-ghost p-1.5 rounded-[9px]"
                style={{ color: searchOpen ? "var(--accent)" : undefined }}
                title={t.terminal.searchInTerm}
              >
                <Search size={13.5} />
              </button>

              <button
                type="button"
                onClick={() => getActiveHandle()?.clear()}
                className="btn-ghost p-1.5 rounded-[9px]"
                title={t.terminal.clearScreen}
              >
                <Eraser size={13.5} />
              </button>

              <button
                type="button"
                onClick={() => void handleExportTranscript()}
                className="btn-ghost p-1.5 rounded-[9px]"
                title={isZh ? "导出终端记录" : "Export transcript"}
              >
                <Download size={13.5} />
              </button>

              <button
                type="button"
                onClick={() =>
                  setTouchBarOverride((value) =>
                    value === null ? !defaultMobileBar : null,
                  )
                }
                className="btn-ghost p-1.5 rounded-[9px]"
                style={{ color: showMobileBar ? "var(--accent)" : undefined }}
                title={t.terminal.mobileKeys}
              >
                <Keyboard size={13.5} />
              </button>

              {/* Split Pane Toggle + Picker */}
              <div ref={splitPickerRef} className="@2xl:relative">
                <button
                  type="button"
                  disabled={otherSessions.length === 0 && !isSplit}
                  aria-pressed={isSplit}
                  aria-expanded={splitPickerOpen}
                  aria-label={isSplit ? (isZh ? "关闭分屏" : "Close split pane") : (isZh ? "分屏对比会话" : "Split pane")}
                  onClick={() => {
                    if (isSplit) {
                      setSplitSession(null);
                    } else if (otherSessions.length === 1) {
                      setSplitSession(otherSessions[0].id, splitDirection);
                    } else {
                      setSplitPickerOpen((v) => !v);
                    }
                  }}
                  className="btn-ghost p-1.5 rounded-[9px]"
                  style={{ color: isSplit ? "var(--accent)" : undefined }}
                  title={
                    isSplit
                      ? isZh
                        ? "关闭分屏"
                        : "Close split pane"
                      : otherSessions.length === 0
                        ? isZh
                          ? "再打开一个会话即可启用分屏"
                          : "Open another session to split"
                        : isZh
                          ? "分屏对比会话"
                          : "Split pane"
                  }
                >
                  {splitDirection === "vertical" ? (
                    <Rows2 size={13.5} />
                  ) : (
                    <Columns2 size={13.5} />
                  )}
                  <span className="hidden @4xl:inline text-xs">{isZh ? "分屏" : "Split"}</span>
                </button>

                {splitPickerOpen && otherSessions.length > 1 && (
                  <div className="absolute right-2 @2xl:right-0 top-full mt-1.5 w-56 rounded-lg p-1.5 z-50 liquid-popover shadow-xl space-y-0.5 max-h-[50vh] overflow-y-auto">
                    <div
                      className="px-2 py-1 text-[10.5px] font-medium flex items-center justify-between"
                      style={{ color: "var(--text-muted)" }}
                    >
                      <span>{isZh ? "选择分屏会话" : "Pick split session"}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setSplitSession(
                            effectiveSplitSession?.id ?? null,
                            splitDirection === "horizontal" ? "vertical" : "horizontal",
                          )
                        }
                        className="text-[10px] underline cursor-pointer"
                      >
                        {splitDirection === "horizontal"
                          ? isZh
                            ? "左右"
                            : "H"
                          : isZh
                            ? "上下"
                            : "V"}
                      </button>
                    </div>
                    {otherSessions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setSplitSession(s.id, splitDirection);
                          setSplitPickerOpen(false);
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg text-[12px] hover:bg-[var(--bg-surface-hover)] truncate cursor-pointer"
                      >
                        <div className="font-medium truncate">{s.label}</div>
                        <div
                          className="text-[10.5px] font-mono truncate"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {formatSessionAddr(s, true)}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {isSplit && effectiveSplitSession && (
                <button
                  type="button"
                  onClick={() =>
                    setSplitSession(
                      effectiveSplitSession.id,
                      splitDirection === "horizontal" ? "vertical" : "horizontal",
                    )
                  }
                  className="btn-ghost p-1.5 rounded-[9px]"
                  title={isZh ? "切换横/竖分屏" : "Toggle split orientation"}
                >
                  {splitDirection === "horizontal" ? (
                    <Rows2 size={13} />
                  ) : (
                    <Columns2 size={13} />
                  )}
                </button>
              )}

              {/* Broadcast Input Toggle */}
              <BroadcastControl
                key={activeSession.id}
                sourceId={activeSession.id}
                peerId={isSplit ? (activeSession.id === activeSessionId ? splitSessionId : activeSessionId) : null}
                isZh={isZh}
                onDone={() => getActiveHandle()?.focus()}
              />

              <button
                type="button"
                disabled={activeSession.status === "connecting"}
                onClick={() => handleManualReconnect(activeSession)}
                className="btn-ghost p-1.5 rounded-[9px]"
                title={t.common.reconnect}
              >
                <RefreshCw
                  size={13}
                  className={activeSession.status === "connecting" ? "animate-spin" : ""}
                />
              </button>
            </div>

            <div
              className="hidden @lg:block w-px h-4"
              style={{ background: "var(--border-subtle)" }}
            />

            <div className="flex items-center @lg:gap-1">
              {drawerButtons.map((btn) => {
                const Icon = btn.icon;
                const open = activeDrawer === btn.id;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => toggleDrawer(btn.id)}
                    aria-pressed={open}
                    className="btn-ghost h-7 px-1.5 @3xl:px-2 rounded-[9px] text-[12px] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)]"
                    title={btn.label}
                  >
                    <Icon size={13} />
                    <span className="hidden @3xl:inline">{btn.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* High-Visibility Broadcast Input Warning Banner */}
      {broadcastEnabled && sessions.length > 1 && (
        <div
          className="px-3 py-1 flex items-center justify-between gap-2 text-[11.5px] shrink-0"
          style={{
            background: "var(--status-warning-soft)",
            color: "var(--status-warning)",
            borderBottom:
              "1px solid color-mix(in srgb, var(--status-warning) 30%, transparent)",
          }}
        >
          <div className="flex items-center gap-1.5 font-medium truncate">
            <Radio size={13} className="shrink-0" />
            <span
              className="truncate"
              title={recipients.map((s) => formatSessionAddr(s)).join("\n")}
            >
              {isZh ? `正在广播至 ${recipients.length} 个会话` : `Broadcasting to ${recipients.length} sessions`}
              {" · "}{recipients.map((s) => s.label).join(", ")}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setBroadcastIds([]);
              getActiveHandle()?.focus();
            }}
            className="text-[11px] font-semibold underline cursor-pointer shrink-0"
          >
            {isZh ? "关闭广播" : "Disable"}
          </button>
        </div>
      )}

      {/* Inline Disconnected / Auto-Reconnecting Status Banner */}
      {activeSession && activeSession.status !== "connected" && (
        <div
          className="px-3 py-1.5 flex items-center justify-between gap-2 text-[12px] shrink-0"
          style={{
            background:
              activeSession.status === "error"
                ? "var(--status-danger-soft)"
                : "var(--bg-surface-active)",
            color:
              activeSession.status === "error"
                ? "var(--status-danger)"
                : "var(--text-secondary)",
            borderBottom: "1px solid var(--border-subtle)",
          }}
        >
          <span className="truncate">
            {activeSession.status === "connecting"
              ? isZh
                ? "正在重新建立 SSH 连接..."
                : "Reconnecting SSH session..."
              : activeSession.reconnectAttempt > 0
                ? isZh
                  ? `连接已断开，自动重连中（第 ${activeSession.reconnectAttempt}/4 次）...`
                  : `Disconnected — auto-reconnecting (attempt ${activeSession.reconnectAttempt}/4)...`
                : activeSession.errorMessage ||
                  (isZh ? "SSH 会话已断开" : "SSH session disconnected")}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {activeSession.reconnectAttempt > 0 && (
              <button
                type="button"
                onClick={() => cancelAutoReconnect(activeSession.id)}
                className="btn-ghost py-0.5 px-2 text-[11px]"
              >
                {t.common.cancel}
              </button>
            )}
            <button
              type="button"
              disabled={activeSession.status === "connecting"}
              onClick={() => handleManualReconnect(activeSession)}
              className="btn-subtle py-0.5 px-2.5 text-[11px]"
            >
              <RefreshCw size={11} />
              <span>{t.common.reconnect}</span>
            </button>
          </div>
        </div>
      )}

      {/* Single or split terminal and docked drawer */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <div
            className={`flex-1 min-h-0 flex relative overflow-hidden ${
              isSplit && splitDirection === "vertical" ? "flex-col" : "flex-row"
            }`}
          >
            {sessions.map((sess) => {
              const isPrimary = sess.id === activeSessionId;
              const isSecondary = isSplit && sess.id === effectiveSplitSession?.id;
              const isVisible = isPrimary || isSecondary;
              const isFocused = isVisible && sess.tabKey === effectiveFocusedTabKey;

              return (
                <div
                  key={sess.tabKey}
                  className={
                    isVisible
                      ? "flex-1 min-w-0 min-h-0 flex flex-col relative overflow-hidden"
                      : "hidden"
                  }
                  style={
                    isSplit && isVisible
                      ? {
                          order: isPrimary ? 0 : 1,
                          borderLeft:
                            isSecondary && splitDirection === "horizontal"
                              ? "1px solid var(--border-default)"
                              : undefined,
                          borderTop:
                            isSecondary && splitDirection === "vertical"
                              ? "1px solid var(--border-default)"
                              : undefined,
                        }
                      : undefined
                  }
                >
                  {isSplit && isVisible && (
                    <div
                      onMouseDown={() => setFocusedTabKey(sess.tabKey)}
                      className="px-2.5 py-1 flex items-center justify-between gap-2 text-[11px] shrink-0"
                      style={{
                        background: isFocused
                          ? "var(--accent-soft)"
                          : "var(--bg-surface-hover)",
                        borderBottom: `1px solid var(${isFocused ? "--accent-border" : "--border-subtle"})`,
                      }}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{
                            background:
                              sess.status === "connected"
                                ? "var(--status-success)"
                                : sess.status === "connecting"
                                  ? "var(--status-warning)"
                                  : sess.status === "error"
                                    ? "var(--status-danger)"
                                    : "var(--text-muted)",
                          }}
                        />
                        <span className="font-medium truncate">{sess.label}</span>
                        <span
                          className="font-mono text-[10.5px] truncate opacity-70"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {formatSessionAddr(sess, true)}
                        </span>
                      </div>
                      {isSecondary && (
                        <button
                          type="button"
                          onClick={() => setSplitSession(null)}
                          className="btn-ghost p-0.5 rounded"
                          title={isZh ? "关闭分屏" : "Close split"}
                        >
                          <X size={11.5} />
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex-1 min-h-0 relative">
                    <TerminalInstance
                      ref={getHandleRef(sess.tabKey)}
                      tabKey={sess.tabKey}
                      sessionId={sess.id}
                      visible={isVisible}
                      active={isFocused}
                      onInput={sendInput}
                      onFocusPane={handleFocusPane}
                      onOpenSearch={handleOpenSearch}
                      onSearchResults={handleSearchResults}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {showMobileBar && activeSession && (
            <MobileAccessoryBar
              isZh={isZh}
              onCopy={() => void handleMobileCopy()}
              onPaste={() => void handleMobilePaste()}
              onSendBytes={(bytes) =>
                handles.current[activeSession.tabKey]?.sendBytes(bytes)
              }
            />
          )}
        </div>

        {activeDrawer && activeSession && (
          <div
            className="absolute right-0 top-0 bottom-0 z-20 w-[min(390px,92%)] @xl:static @xl:w-[min(340px,54%)] @3xl:w-[370px] @5xl:w-[410px] shrink-0 h-full overflow-hidden glass-shell shadow-2xl @xl:shadow-none"
            style={{ borderLeft: "1px solid var(--border-subtle)" }}
          >
            {activeDrawer === "sftp" && (
              <SftpWorkspace drawerMode forcedSessionId={activeSession.id} />
            )}
            {activeDrawer === "monitor" && (
              <MonitorWorkspace drawerMode forcedSessionId={activeSession.id} />
            )}
            {activeDrawer === "tunnels" && (
              <TunnelsDrawer
                key={activeSession.id}
                sessionId={activeSession.id}
                connected={activeSession.status === "connected"}
                onClose={() => setActiveDrawer(null)}
              />
            )}
            {activeDrawer === "snippets" && (
              <SnippetsDrawer
                connected={activeSession.status === "connected"}
                broadcastEnabled={broadcastEnabled}
                onRunSnippet={handleRunSnippet}
                onClose={() => setActiveDrawer(null)}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};
