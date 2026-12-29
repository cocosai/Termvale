import React, { Suspense, lazy, useEffect } from "react";
import { Loader2 } from "lucide-react";
import { ConfirmDialogHost } from "./components/common/ConfirmDialog";
import { ErrorBoundary } from "./components/common/ErrorBoundary";
import { ConnectFlowModalHost } from "./components/hosts/ConnectFlowModal";
import { HostsView } from "./components/hosts/HostsView";
import { QuickConnectModal } from "./components/hosts/QuickConnectModal";
import { Sidebar } from "./components/layout/Sidebar";
import { StartupSplash } from "./components/layout/StartupSplash";
import { TitleBar } from "./components/layout/TitleBar";
import { ToastHost } from "./components/layout/ToastHost";
import { WallpaperWindow } from "./components/layout/Wallpaper";
import {
  eventsBridge,
  isDesktopRuntime,
  isTauriRuntime,
  windowBridge,
  type ResizeDirection,
} from "./services/bridge";
import { findMatchedAction } from "./shortcuts/registry";
import { hasActiveOverlay } from "./utils/overlayStack";
import { useAppStore } from "./store/useAppStore";
import { useHostStore } from "./store/useHostStore";
import { useKeyStore } from "./store/useKeyStore";
import { useLogStore } from "./store/useLogStore";
import { useMonitorStore } from "./store/useMonitorStore";
import { useSessionStore } from "./store/useSessionStore";
import { useSnippetStore } from "./store/useSnippetStore";
import { isMobilePlatform } from "./services/bridge";

// Code-split heavy workspace views so initial startup stays ultra-fast and lightweight.
const TerminalWorkspace = lazy(() =>
  import("./components/terminal/TerminalWorkspace").then((m) => ({
    default: m.TerminalWorkspace,
  })),
);
const SftpWorkspace = lazy(() =>
  import("./components/sftp/SftpWorkspace").then((m) => ({
    default: m.SftpWorkspace,
  })),
);
const MonitorWorkspace = lazy(() =>
  import("./components/monitor/MonitorWorkspace").then((m) => ({
    default: m.MonitorWorkspace,
  })),
);
const KeysView = lazy(() =>
  import("./components/keys/KeysView").then((m) => ({
    default: m.KeysView,
  })),
);
const LogsView = lazy(() =>
  import("./components/logs/LogsView").then((m) => ({
    default: m.LogsView,
  })),
);
const SettingsView = lazy(() =>
  import("./components/settings/SettingsView").then((m) => ({
    default: m.SettingsView,
  })),
);
const HelpView = lazy(() =>
  import("./components/help/HelpView").then((m) => ({
    default: m.HelpView,
  })),
);

const ViewFallback: React.FC = () => (
  <div className="h-full w-full flex items-center justify-center">
    <Loader2
      size={20}
      className="animate-spin"
      style={{ color: "var(--text-muted)" }}
    />
  </div>
);

const RESIZE_GRIPS: {
  dir: ResizeDirection;
  cursor: string;
  z: number;
  style: React.CSSProperties;
}[] = [
  {
    dir: "North",
    cursor: "ns-resize",
    z: 80,
    style: { top: -10, left: 12, right: 12, height: 14 },
  },
  {
    dir: "South",
    cursor: "ns-resize",
    z: 80,
    style: { bottom: -10, left: 12, right: 12, height: 14 },
  },
  {
    dir: "West",
    cursor: "ew-resize",
    z: 80,
    style: { left: -10, top: 12, bottom: 12, width: 14 },
  },
  {
    dir: "East",
    cursor: "ew-resize",
    z: 80,
    style: { right: -10, top: 12, bottom: 12, width: 14 },
  },
  {
    dir: "NorthWest",
    cursor: "nwse-resize",
    z: 81,
    style: { top: -10, left: -10, width: 22, height: 22 },
  },
  {
    dir: "NorthEast",
    cursor: "nesw-resize",
    z: 81,
    style: { top: -10, right: -10, width: 22, height: 22 },
  },
  {
    dir: "SouthWest",
    cursor: "nesw-resize",
    z: 81,
    style: { bottom: -10, left: -10, width: 22, height: 22 },
  },
  {
    dir: "SouthEast",
    cursor: "nwse-resize",
    z: 81,
    style: { bottom: -10, right: -10, width: 22, height: 22 },
  },
];

export const App: React.FC = () => {
  const activeTab = useAppStore((s) => s.activeTab);
  const vaultSection = useAppStore((s) => s.vaultSection);
  const maximized = useAppStore((s) => s.windowMaximized);
  const setWindowMaximized = useAppStore((s) => s.setWindowMaximized);
  const startupRevealed = useAppStore((s) => s.startupRevealed);
  const hasSessions = useSessionStore((s) => s.sessions.length > 0);

  const isTauri = isTauriRuntime();
  const isDesktop = isDesktopRuntime();

  useEffect(() => {
    void useAppStore.getState().loadSettings();
    void useHostStore.getState().loadHosts();
    void useKeyStore.getState().loadKeys();
    void useSnippetStore.getState().loadSnippets();

    // Browser-only visual QA fixture (?demoMonitor=1) — dynamically loaded so never in main chunk
    if (!isTauri && typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("demoMonitor") === "1") {
        void import("./utils/demoHosts").then(({ buildDemoMonitorTelemetry }) => {
          const sid = "demo-session-1";
          const snap = buildDemoMonitorTelemetry();
          const now = Date.now();
          useSessionStore.setState({
            sessions: [
              {
                id: sid,
                tabKey: sid,
                hostId: "demo-host-1",
                label: "AWS-Tokyo-Edge",
                hostname: "54.248.112.42",
                port: 22,
                username: "root",
                status: "connected",
                errorMessage: null,
                connectedAt: new Date(now).toISOString(),
                reconnectAttempt: 0,
                reconnectSpec: {
                  hostId: "demo-host-1",
                  hostname: "54.248.112.42",
                  port: 22,
                  username: "root",
                  authType: "key",
                  keyId: null,
                  identityFile: null,
                  keepaliveSecs: 30,
                  canAutoReconnect: false,
                },
              },
            ],
          });
          useMonitorStore.setState({
            targetSessionId: sid,
            bySession: {
              [sid]: {
                latest: snap,
                cpu: [18, 22, 19, 25, 29, 24, 21, 26, 23, 25],
                mem: [38, 39, 39, 40, 40, 41, 40, 40, 40, 40],
                netRx: [1200000, 1800000, 2400000, 1900000, 2600000, 3100000, 2840000],
                netTx: [900000, 1100000, 1400000, 1600000, 1800000, 2100000, 1920000],
                timestamps: Array.from({ length: 10 }, (_, i) => now - (9 - i) * 2000),
                error: null,
              },
            },
          });
          useAppStore.getState().setVaultSection("monitor");
        });
      }
    }
  }, [isTauri]);

  useEffect(() => {
    const root = document.documentElement;
    const mobile = isMobilePlatform();
    root.dataset.mobilePlatform = mobile ? "true" : "false";
    const updateViewport = () => {
      const height = window.visualViewport?.height || window.innerHeight;
      root.style.setProperty("--app-viewport-height", `${Math.round(height)}px`);
    };
    updateViewport();
    window.visualViewport?.addEventListener("resize", updateViewport);
    window.addEventListener("resize", updateViewport);
    return () => {
      window.visualViewport?.removeEventListener("resize", updateViewport);
      window.removeEventListener("resize", updateViewport);
      delete root.dataset.mobilePlatform;
      root.style.removeProperty("--app-viewport-height");
    };
  }, []);

  // StrictMode-safe single shared window resize + live log event subscription
  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    let unlistenResize: (() => void) | null = null;
    let unlistenLog: (() => void) | null = null;

    void windowBridge.isMaximized().then((m) => {
      if (active) setWindowMaximized(m);
    });

    void windowBridge
      .onResized(() => {
        void windowBridge.isMaximized().then((m) => {
          if (active) setWindowMaximized(m);
        });
      })
      .then((fn) => {
        if (!active) fn();
        else unlistenResize = fn;
      });

    void eventsBridge
      .onLogEntry((entry) => {
        useLogStore.getState().appendLiveEntry(entry);
      })
      .then((fn) => {
        if (!active) fn();
        else unlistenLog = fn;
      });

    return () => {
      active = false;
      unlistenResize?.();
      unlistenLog?.();
    };
  }, [isDesktop, setWindowMaximized]);

  // Global keyboard shortcuts (including zoom/drawer/find when a terminal tab is visible outside xterm focus)
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (hasActiveOverlay()) return;
      const target = ev.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          target.classList.contains("xterm-helper-textarea"))
      ) {
        return;
      }

      const app = useAppStore.getState();
      const action = findMatchedAction(ev, app.settings.shortcuts.bindings);
      if (!action) return;

      const isTerminalActive = app.activeTab !== "vault";
      switch (action) {
        case "newTab":
          ev.preventDefault();
          app.setSessionPickerOpen(true);
          break;
        case "nextTab":
          ev.preventDefault();
          useSessionStore.getState().cycleTab(1);
          break;
        case "prevTab":
          ev.preventDefault();
          useSessionStore.getState().cycleTab(-1);
          break;
        case "closeTab":
          if (isTerminalActive) {
            ev.preventDefault();
            void useSessionStore.getState().closeSession(app.activeTab);
          }
          break;
        case "toggleSftp":
          if (isTerminalActive) {
            ev.preventDefault();
            useSessionStore.getState().toggleDrawer("sftp");
          }
          break;
        case "find":
          if (isTerminalActive) {
            ev.preventDefault();
            window.dispatchEvent(new CustomEvent("aether-terminal-find"));
          }
          break;
        case "clearTerminal":
          if (isTerminalActive) {
            ev.preventDefault();
            window.dispatchEvent(new CustomEvent("aether-terminal-clear"));
          }
          break;
        case "zoomIn":
          if (isTerminalActive) {
            ev.preventDefault();
            void app.updateSettings((prev) => ({
              ...prev,
              terminal: {
                ...prev.terminal,
                fontSize: Math.min(26, prev.terminal.fontSize + 1),
              },
            }));
          }
          break;
        case "zoomOut":
          if (isTerminalActive) {
            ev.preventDefault();
            void app.updateSettings((prev) => ({
              ...prev,
              terminal: {
                ...prev.terminal,
                fontSize: Math.max(10, prev.terminal.fontSize - 1),
              },
            }));
          }
          break;
        case "zoomReset":
          if (isTerminalActive) {
            ev.preventDefault();
            void app.updateSettings((prev) => ({
              ...prev,
              terminal: { ...prev.terminal, fontSize: 14 },
            }));
          }
          break;
        default:
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const isVault = activeTab === "vault";
  const framedDesktop = isDesktop && !maximized;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.desktopFramed = framedDesktop ? "true" : "false";
    root.dataset.desktopMaximized = maximized ? "true" : "false";
  }, [framedDesktop, maximized]);

  return (
    <ErrorBoundary name="root">
      <div
        className="aether-desktop-stage"
        data-framed={framedDesktop ? "true" : "false"}
        data-maximized={maximized ? "true" : "false"}
      >
        <div className="relative w-full h-full">
          <WallpaperWindow>
            <div
              className={`flex flex-1 min-w-0 h-full ${startupRevealed ? "startup-shell-revealed" : "opacity-0"}`}
            >
              <Sidebar />

              <div className="aether-layer flex-1 min-w-0 h-full flex flex-col overflow-hidden">
                <TitleBar />

                <main className="@container flex-1 min-w-0 min-h-0 overflow-hidden relative">
                  {isVault && (
                    <ErrorBoundary key={vaultSection} name={`vault-${vaultSection}`}>
                      <Suspense fallback={<ViewFallback />}>
                        {vaultSection === "hosts" && <HostsView />}
                        {vaultSection === "sftp" && <SftpWorkspace />}
                        {vaultSection === "monitor" && <MonitorWorkspace />}
                        {vaultSection === "keys" && <KeysView />}
                        {vaultSection === "logs" && <LogsView />}
                        {vaultSection === "settings" && <SettingsView />}
                        {vaultSection === "help" && <HelpView />}
                      </Suspense>
                    </ErrorBoundary>
                  )}

                  {hasSessions && (
                    <div
                      className="w-full h-full"
                      style={{ display: isVault ? "none" : "block" }}
                    >
                      <ErrorBoundary name="terminal-workspace">
                        <Suspense fallback={<ViewFallback />}>
                          <TerminalWorkspace activeSessionId={isVault ? null : activeTab} />
                        </Suspense>
                      </ErrorBoundary>
                    </div>
                  )}
                </main>
              </div>

              <QuickConnectModal />
              <ConnectFlowModalHost />
              <ConfirmDialogHost />
              <ToastHost />
            </div>

            <StartupSplash />
          </WallpaperWindow>

          {framedDesktop &&
            RESIZE_GRIPS.map((grip) => (
              <div
                key={grip.dir}
                className="no-drag absolute select-none"
                style={{
                  ...grip.style,
                  zIndex: grip.z,
                  cursor: grip.cursor,
                }}
                onMouseDown={(e) => {
                  if (e.button === 0) {
                    e.preventDefault();
                    e.stopPropagation();
                    void windowBridge.startResizeDragging(grip.dir);
                  }
                }}
              />
            ))}
        </div>
      </div>
    </ErrorBoundary>
  );
};

export default App;
