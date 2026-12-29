import React, { useLayoutEffect, useRef } from "react";
import {
  CircleHelp,
  Copy,
  ArrowRightToLine,
  Languages,
  Minus,
  Moon,
  Square,
  Sun,
  X,
} from "lucide-react";
import { getDictionary } from "../../i18n";
import { BrandIcon } from "../common/BrandIcon";
import { useContextMenu } from "../common/ContextMenu";
import { isDesktopRuntime, isMobilePlatform, windowBridge } from "../../services/bridge";
import { flushPendingSettings, useAppStore } from "../../store/useAppStore";
import { useSessionStore } from "../../store/useSessionStore";
import {
  formatHostDisplayAddress,
  isHostIpRevealed,
  resolveHostIpKey,
} from "../../utils/hostDisplay";
import { NewSessionButton } from "./NewSessionButton";
import { sectionIcons } from "./Sidebar";
import { useTabReorder } from "./useTabReorder";

export const TitleBar: React.FC = () => {
  const locale = useAppStore((s) => s.settings.locale);
  const theme = useAppStore((s) => s.settings.appearance.theme);
  const activeTab = useAppStore((s) => s.activeTab);
  const vaultSection = useAppStore((s) => s.vaultSection);
  const hostIpsVisible = useAppStore((s) => s.hostIpsVisible);
  const hostIpOverrides = useAppStore((s) => s.hostIpOverrides);
  const maximized = useAppStore((s) => s.windowMaximized);
  const setWindowMaximized = useAppStore((s) => s.setWindowMaximized);
  const focusVault = useAppStore((s) => s.focusVault);
  const focusSessionTab = useAppStore((s) => s.focusSessionTab);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const toggleLocale = useAppStore((s) => s.toggleLocale);
  const { show: showContextMenu } = useContextMenu();

  const sessions = useSessionStore((s) => s.sessions);
  const closeSession = useSessionStore((s) => s.closeSession);

  const t = getDictionary(locale);
  const mobilePlatform = isMobilePlatform();
  const showDesktopControls = isDesktopRuntime();

  const handleMaximize = async () => {
    const next = await windowBridge.toggleMaximize();
    setWindowMaximized(next);
  };

  const handleHeaderDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    if (!showDesktopControls) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, a, .no-drag")) return;
    void handleMaximize();
  };

  const vaultActive = activeTab === "vault";
  const SectionIcon = sectionIcons[vaultSection];
  const sectionLabel =
    vaultSection === "hosts" ? t.hosts.title : t.nav[vaultSection];
  const currentTab = useRef<HTMLDivElement>(null);
  const reorder = useTabReorder();
  const currentIndex = sessions.findIndex((s) => s.id === activeTab);

  useLayoutEffect(() => {
    const tab = currentTab.current;
    if (!tab || !tab.parentElement) return;
    const reveal = () =>
      tab.scrollIntoView({ block: "nearest", inline: "nearest" });
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(tab.parentElement);
    return () => observer.disconnect();
  }, [activeTab, currentIndex]);

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={handleHeaderDoubleClick}
      className="aether-layer z-40 flex items-center justify-between gap-2 px-3 md:px-4 shrink-0 select-none border-b border-[var(--border-subtle)]"
      style={{
        height: "var(--titlebar-height)",
      }}
    >
      {/* Mobile-only Brand Mark */}
      <div className={`flex ${mobilePlatform ? "" : "md:hidden"} items-center shrink-0 pr-0.5`}>
        <BrandIcon className="size-6 pointer-events-none" />
      </div>

      {/* Pure Tab Strip */}
      <div
        data-tauri-drag-region
        className="flex-1 flex items-center gap-1.5 min-w-0 py-1.5 px-0.5"
      >
        <button
          type="button"
          onClick={() => focusVault()}
          className="no-drag titlebar-tab flex items-center gap-1.5 px-2 sm:px-3 h-[31px] text-[12.5px] font-medium shrink-0 cursor-pointer transition-colors"
          data-active={vaultActive}
          title={sectionLabel}
          aria-label={sectionLabel}
          aria-current={vaultActive ? "page" : undefined}
        >
          <SectionIcon
            size={13.5}
            style={{ color: vaultActive ? "var(--accent)" : "inherit" }}
          />
          <span className="hidden sm:inline whitespace-nowrap">
            {sectionLabel}
          </span>
        </button>

        {sessions.length > 0 && (
          <div
            className="h-4 w-[1px] shrink-0"
            style={{ background: "var(--border-subtle)" }}
          />
        )}

        <div
          className="flex min-w-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]"
          onWheel={(event) => {
            if (!event.deltaX && !event.shiftKey && !event.ctrlKey) {
              event.currentTarget.scrollLeft += event.deltaY;
            }
          }}
        >
          {sessions.map((sess) => {
            const isCurrent = activeTab === sess.id;
            const dragging = reorder.drag?.source === sess.tabKey;
            const dropTarget = !dragging && reorder.drag?.target === sess.tabKey;
            const dotColor =
              sess.status === "connected"
                ? "var(--status-success)"
                : sess.status === "connecting"
                  ? "var(--status-warning)"
                  : sess.status === "error"
                    ? "var(--status-danger)"
                    : "var(--text-muted)";

            return (
              <div
                key={sess.tabKey}
                data-tab-key={sess.tabKey}
                ref={isCurrent ? currentTab : undefined}
                onMouseDown={(e) => {
                  // Keep the focused terminal or file list active during a reorder.
                  if (e.button === 0) e.preventDefault();
                }}
                onPointerDown={(e) => reorder.start(e, sess.tabKey)}
                onClickCapture={reorder.blockDragClick}
                onClick={() => focusSessionTab(sess.id)}
                onContextMenu={(event) => {
                  if (mobilePlatform) {
                    event.preventDefault();
                    return;
                  }
                  showContextMenu(event, [
                    { label: t.titlebar.switchToTab, icon: ArrowRightToLine, onSelect: () => focusSessionTab(sess.id) },
                    { label: t.common.close, icon: X, shortcut: "Ctrl+Shift+W", onSelect: () => void closeSession(sess.id) },
                  ], t.contextMenu.actions);
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    void closeSession(sess.id);
                  }
                }}
                data-active={isCurrent}
                className={`no-drag titlebar-tab group relative flex items-center gap-2 pl-3 pr-1.5 h-[31px] text-[12px] shrink-0 max-w-full touch-pan-y transition-colors ${
                  reorder.drag ? "cursor-grabbing" : "cursor-pointer"
                }`}
                style={{ opacity: dragging ? 0.55 : 1 }}
                title={formatHostDisplayAddress({
                  username: sess.username,
                  hostname: sess.hostname,
                  port: sess.port,
                  showIp: isHostIpRevealed(
                    resolveHostIpKey(sess),
                    hostIpsVisible,
                    hostIpOverrides,
                  ),
                })}
              >
                {dropTarget && (
                  <span
                    aria-hidden
                    className="absolute inset-y-1 w-0.5 rounded-full bg-[var(--accent)]"
                    style={reorder.drag?.after ? { right: 0 } : { left: 0 }}
                  />
                )}
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ background: dotColor }}
                />
                <button
                  type="button"
                  className="max-w-[128px] truncate font-medium cursor-[inherit]"
                  aria-current={isCurrent ? "page" : undefined}
                >
                  {sess.label}
                </button>
                <button
                  type="button"
                  data-close-tab
                  onClick={(e) => {
                    e.stopPropagation();
                    void closeSession(sess.id);
                  }}
                  className="p-0.5 rounded-full opacity-55 group-hover:opacity-100 hover:bg-[var(--bg-surface-hover)] transition-opacity shrink-0"
                  aria-label={`${t.common.close} ${sess.label}`}
                >
                  <X size={12} />
                </button>
              </div>
            );
          })}
        </div>
        <NewSessionButton />
      </div>

      {/* Right Utilities + Desktop Window Controls */}
      <div className="flex items-center gap-1 shrink-0 no-drag">
        <button
          type="button"
          onClick={() =>
            focusVault(
              vaultActive && vaultSection === "help" ? "hosts" : "help",
            )
          }
          className="btn-ghost p-1.5 rounded-[10px] md:hidden"
          style={{
            color:
              vaultActive && vaultSection === "help"
                ? "var(--accent)"
                : undefined,
          }}
          title={t.titlebar.help}
        >
          <CircleHelp size={14} />
        </button>

        <button
          type="button"
          onClick={() => void toggleLocale()}
          className="btn-ghost px-2 py-1 rounded-[10px] text-[11.5px] font-semibold tracking-wide whitespace-nowrap"
          title={t.titlebar.toggleLang}
        >
          <Languages size={13.5} />
          <span className="hidden sm:inline">
            {locale === "zh-CN" ? "中" : "EN"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => void toggleTheme()}
          className="btn-ghost p-1.5 rounded-[10px]"
          title={t.titlebar.toggleTheme}
        >
          {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
        </button>

        {showDesktopControls && (
          <>
            <div
              className="h-4 w-[1px] mx-1 hidden sm:block"
              style={{ background: "var(--border-subtle)" }}
            />

            <div className="hidden sm:flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => void windowBridge.minimize()}
                className="w-8 h-7 rounded-[9px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-surface-hover)]"
                style={{ color: "var(--text-secondary)" }}
                title={t.titlebar.minimize}
              >
                <Minus size={14} />
              </button>

              <button
                type="button"
                onClick={() => void handleMaximize()}
                className="w-8 h-7 rounded-[9px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-surface-hover)]"
                style={{ color: "var(--text-secondary)" }}
                title={maximized ? t.titlebar.restore : t.titlebar.maximize}
              >
                {maximized ? <Copy size={12} /> : <Square size={12} />}
              </button>

              <button
                type="button"
                onClick={() => {
                  void flushPendingSettings().finally(() => {
                    void windowBridge.close();
                  });
                }}
                className="w-8 h-7 rounded-[9px] inline-flex items-center justify-center transition-colors cursor-pointer hover:bg-rose-500/90 hover:text-white"
                style={{ color: "var(--text-secondary)" }}
                title={t.titlebar.close}
              >
                <X size={15} />
              </button>
            </div>
          </>
        )}
      </div>
    </header>
  );
};
