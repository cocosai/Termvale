import React from "react";
import { AppWindow, BadgeInfo, Globe, Keyboard, Palette, ShieldCheck, Terminal } from "lucide-react";
import { getDictionary } from "../../i18n";
import { isTauriRuntime } from "../../services/bridge";
import {
  resolveActiveSettingsTab,
  resolveAvailableSettingsTabs,
  useAppStore,
  type SettingsTab,
} from "../../store/useAppStore";
import { AppearanceSection } from "./AppearanceSection";
import { AboutSection } from "./AboutSection";
import { DesktopIconSection } from "./DesktopIconSection";
import { DiyPreviewCard } from "./DiyPreviewCard";
import { GeneralSection } from "./GeneralSection";
import { SecurityBackupSection } from "./SecurityBackupSection";
import { ShortcutEditor } from "./ShortcutEditor";
import { TerminalStyleSection } from "./TerminalStyleSection";

export const SettingsView: React.FC = () => {
  const locale = useAppStore((s) => s.settings.locale);
  const rawTab = useAppStore((s) => s.settingsTab);
  const setTab = useAppStore((s) => s.setSettingsTab);
  const t = getDictionary(locale);
  const isZh = locale === "zh-CN";
  const hasNativeRuntime = isTauriRuntime();
  const allowedTabs = new Set(resolveAvailableSettingsTabs(hasNativeRuntime));
  const tab = resolveActiveSettingsTab(rawTab, hasNativeRuntime);

  const allTabs: {
    id: SettingsTab;
    icon: React.ComponentType<{ size?: number }>;
    label: string;
  }[] = [
    { id: "appearance", icon: Palette, label: t.settings.tabs.appearance },
    { id: "icons", icon: AppWindow, label: t.settings.tabs.icons },
    { id: "terminal", icon: Terminal, label: t.settings.tabs.terminal },
    { id: "shortcuts", icon: Keyboard, label: t.settings.tabs.shortcuts },
    {
      id: "security",
      icon: ShieldCheck,
      label: isZh ? "安全与备份" : "Security",
    },
    { id: "general", icon: Globe, label: t.settings.tabs.general },
    { id: "about", icon: BadgeInfo, label: t.settings.tabs.about },
  ];
  const tabs = allTabs.filter((item) => allowedTabs.has(item.id));

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div
        className="px-3.5 @md:px-6 pt-3 @md:pt-4 pb-2.5 @md:pb-3 shrink-0 flex flex-col @2xl:flex-row @2xl:items-center @2xl:justify-between gap-2.5 @md:gap-3"
        style={{
          background: "var(--bg-surface-solid)",
          borderBottom: "1px solid var(--border-subtle)",
        }}
      >
        <h1 className="text-[17px] @md:text-[20px] font-semibold tracking-tight shrink-0">
          {t.settings.title}
        </h1>

        <div
          className="no-scrollbar flex items-center gap-1 overflow-x-auto max-w-full p-1 rounded-[11px]"
          style={{
            background: "var(--bg-input)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => setTab(item.id)}
                className="inline-flex items-center gap-1.5 px-2.5 @md:px-3 py-1.5 rounded-[8px] text-[12px] @md:text-[12.5px] font-medium cursor-pointer shrink-0 whitespace-nowrap transition-colors"
                style={{
                  background: active ? "var(--bg-surface-solid)" : "transparent",
                  color: active ? "var(--text-primary)" : "var(--text-secondary)",
                  boxShadow: active
                    ? "0 0 0 1px var(--border-default), 0 1px 2px rgba(0,0,0,0.14)"
                    : "none",
                }}
              >
                <Icon size={13.5} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mobile-dock-safe flex-1 overflow-y-auto px-3.5 @md:px-6 pt-3.5 @md:pt-4 pb-20 md:pb-8">
        <div className="max-w-4xl space-y-3.5 @md:space-y-4">
          {tab === "terminal" && <DiyPreviewCard />}
          {tab === "appearance" && <AppearanceSection />}
          {tab === "icons" && <DesktopIconSection />}
          {tab === "terminal" && <TerminalStyleSection />}
          {tab === "shortcuts" && <ShortcutEditor />}
          {tab === "security" && <SecurityBackupSection />}
          {tab === "general" && <GeneralSection />}
          {tab === "about" && <AboutSection />}
        </div>
      </div>
    </div>
  );
};
