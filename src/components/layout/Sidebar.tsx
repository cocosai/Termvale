import React from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  FolderSync,
  KeyRound,
  ScrollText,
  Server,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";
import { getDictionary } from "../../i18n";
import { isMobilePlatform } from "../../services/bridge";
import { BrandIcon } from "../common/BrandIcon";
import { useAppStore, type VaultSection } from "../../store/useAppStore";
import { useMonitorStore } from "../../store/useMonitorStore";
import { useSftpStore } from "../../store/useSftpStore";
import { useSessionStore } from "../../store/useSessionStore";
import { SavedHostList } from "./SavedHostList";

export const sectionIcons: Record<VaultSection, LucideIcon> = {
  hosts: Server,
  sftp: FolderSync,
  monitor: Activity,
  keys: KeyRound,
  logs: ScrollText,
  settings: SlidersHorizontal,
  help: CircleHelp,
};

const VAULT_PRIMARY: VaultSection[] = [
  "hosts",
  "sftp",
  "monitor",
  "keys",
  "logs",
  "settings",
];

export const Sidebar: React.FC = () => {
  const mobilePlatform = isMobilePlatform();
  const activeTab = useAppStore((s) => s.activeTab);
  const inTerminal = activeTab !== "vault";
  const vaultSection = useAppStore((s) => s.vaultSection);
  const setVaultSection = useAppStore((s) => s.setVaultSection);
  const sidebarCollapsed = useAppStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const startupRevealed = useAppStore((s) => s.startupRevealed);
  const locale = useAppStore((s) => s.settings.locale);

  const t = getDictionary(locale);

  const navigate = (section: VaultSection) => {
    if (inTerminal && (section === "monitor" || section === "sftp")) {
      const { sessions, focusedTabKey, splitSessionId } =
        useSessionStore.getState();
      const split = sessions.find(
        (s) => s.id === splitSessionId && s.tabKey === focusedTabKey,
      );
      const target = split?.id ?? activeTab;
      if (section === "monitor")
        useMonitorStore.getState().setTargetSession(target);
      else useSftpStore.getState().setTargetSession(target);
    }
    setVaultSection(section);
  };

  const renderItem = (item: VaultSection) => {
    const Icon = sectionIcons[item];
    const active = !inTerminal && vaultSection === item;

    return (
      <button
        key={item}
        type="button"
        onClick={() => navigate(item)}
        title={sidebarCollapsed ? t.nav[item] : undefined}
        aria-current={active ? "page" : undefined}
        className={`flex items-center gap-2.5 px-3 py-2 rounded-[7px] text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap overflow-hidden border ${
          sidebarCollapsed ? "min-h-11" : ""
        } ${
          active
            ? "bg-[var(--accent-soft)] border-[var(--accent-border)]"
            : "border-transparent hover:bg-[var(--bg-surface-hover)]"
        }`}
        style={{
          color: active ? "var(--text-primary)" : "var(--text-secondary)",
          justifyContent: sidebarCollapsed ? "center" : "flex-start",
        }}
      >
        <span
          style={{ color: active ? "var(--accent)" : "inherit" }}
          className="shrink-0"
        >
          <Icon size={16} strokeWidth={active ? 2.1 : 1.75} />
        </span>
        <span
          className={sidebarCollapsed ? "sr-only" : "truncate flex-1 text-left"}
        >
          {t.nav[item]}
        </span>
      </button>
    );
  };

  // Portal mobile docked bottom bar to document.body so it stays crisp and
  // fixed above scrolling panels without blurry refraction distortion.
  const mobileDock =
    startupRevealed &&
    (mobilePlatform || typeof window !== "undefined") &&
    !inTerminal &&
    typeof document !== "undefined"
      ? createPortal(
          <nav
            className={`liquid-dock ${mobilePlatform ? "" : "md:hidden"} inset-x-0 bottom-0 z-40 flex items-center justify-around gap-1 px-2 pt-1`}
            style={{
              paddingBottom: "calc(4px + env(safe-area-inset-bottom, 0px))",
              minHeight: "calc(56px + env(safe-area-inset-bottom, 0px))",
            }}
          >
            {VAULT_PRIMARY.map((item) => {
              const Icon = sectionIcons[item];
              const active = vaultSection === item;
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => navigate(item)}
                  aria-current={active ? "page" : undefined}
                  className={`relative z-10 flex flex-1 min-w-0 flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-[7px] text-[10.5px] font-medium border transition-colors cursor-pointer ${
                    active
                      ? "mobile-dock-item-active"
                      : "border-transparent hover:bg-[var(--bg-surface-hover)]"
                  }`}
                  style={{
                    color: active ? "var(--text-primary)" : "var(--text-secondary)",
                  }}
                >
                  <Icon
                    size={16}
                    strokeWidth={active ? 2.1 : 1.8}
                    style={{ color: active ? "var(--accent)" : undefined }}
                  />
                  <span className="truncate max-w-full">{t.nav[item]}</span>
                </button>
              );
            })}
          </nav>,
          document.body,
        )
      : null;

  return (
    <>
      {/* Docked Edge-to-Edge Sidebar (flush top, left, and bottom) */}
      <div className={`aether-layer ${mobilePlatform ? "hidden" : "hidden md:flex"} p-0 shrink-0 h-full select-none`}>
        <aside
          className="liquid-sidebar flex flex-col h-full"
          data-collapsed={sidebarCollapsed}
          style={{
            width: sidebarCollapsed
              ? "var(--sidebar-collapsed)"
              : "var(--sidebar-width)",
          }}
        >
          {/* Dedicated Brand Logo Header */}
          <div
            data-tauri-drag-region
            className="relative z-10 flex items-center gap-2.5 px-3.5 pt-3 pb-2 shrink-0"
            style={{
              justifyContent: sidebarCollapsed ? "center" : "flex-start",
            }}
          >
            <BrandIcon className="size-8 shrink-0 pointer-events-none" />
            {!sidebarCollapsed && (
              <span
                data-tauri-drag-region
                className="text-[14px] font-semibold tracking-tight truncate"
                style={{ color: "var(--text-primary)" }}
              >
                {t.app.name}
              </span>
            )}
          </div>

          {/* Primary Vault Navigation */}
          <div className="relative z-10 flex-1 flex flex-col justify-between px-2 py-2 overflow-y-auto">
            <nav className="flex flex-col gap-1 shrink-0">
              {VAULT_PRIMARY.map(renderItem)}
            </nav>
            {inTerminal && !sidebarCollapsed && (
              <SavedHostList variant="sidebar" />
            )}

            <div
              className="pt-2 mt-2 flex flex-col gap-1 shrink-0"
              style={{ borderTop: "1px solid var(--border-subtle)" }}
            >
              {renderItem("help")}

              {/* Ultra-minimal hairline chevron toggle */}
              <button
                type="button"
                onClick={toggleSidebar}
                title={
                  sidebarCollapsed ? t.nav.expandSidebar : t.nav.collapseSidebar
                }
                aria-label={
                  sidebarCollapsed ? t.nav.expandSidebar : t.nav.collapseSidebar
                }
                aria-expanded={!sidebarCollapsed}
                className="flex items-center gap-2.5 px-3 py-1.5 rounded-[7px] text-[12px] transition-colors cursor-pointer whitespace-nowrap overflow-hidden hover:bg-[var(--bg-surface-hover)]"
                style={{
                  color: "var(--text-muted)",
                  minHeight: sidebarCollapsed ? 44 : undefined,
                  justifyContent: sidebarCollapsed ? "center" : "flex-start",
                }}
              >
                <span className="shrink-0">
                  {sidebarCollapsed ? (
                    <ChevronRight size={15} strokeWidth={1.75} />
                  ) : (
                    <ChevronLeft size={15} strokeWidth={1.75} />
                  )}
                </span>
                {!sidebarCollapsed && (
                  <span className="truncate">{t.nav.collapseSidebar}</span>
                )}
              </button>
            </div>
          </div>
        </aside>
      </div>

      {mobileDock}
    </>
  );
};
