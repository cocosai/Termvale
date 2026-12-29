import { useId } from "react";
import { Activity, Check, Cloud, Database, FolderSync, Moon, Play, Plus, Server, Sun } from "lucide-react";
import { getDictionary } from "../../i18n";
import { mapAccentForTheme, useAppStore } from "../../store/useAppStore";
import { BrandIcon } from "../common/BrandIcon";
import type { ThemeMode } from "../../types/api";

const sections = [
  { key: "hosts", Icon: Server },
  { key: "sftp", Icon: FolderSync },
  { key: "monitor", Icon: Activity },
] as const;

const sampleHosts = [
  { name: "prod-edge", address: "dev@10.0.0.8", Icon: Cloud, tone: "info" },
  { name: "db-primary", address: "ops@10.0.0.12", Icon: Database, tone: "warning" },
] as const;

function ThemePreview({ mode }: { mode: ThemeMode }) {
  const { appearance, locale } = useAppStore(s => s.settings);
  const t = getDictionary(locale);
  const accent = mapAccentForTheme(appearance.accentColor, mode);
  return (
    <span
      aria-hidden="true"
      data-theme={mode}
      className="theme-preview @container/preview"
      style={{ "--accent": accent } as React.CSSProperties}
    >
      <span className="hidden @[210px]/preview:flex flex-col gap-1 bg-[var(--bg-sidebar)] p-1.5 pr-2 border-r border-[var(--border-subtle)] -my-[10px] -ml-[10px]">
        <span className="flex items-center justify-center @[310px]/preview:justify-start h-6 gap-1.5 px-1 font-semibold">
          <BrandIcon className="size-4" appearance={{ ...appearance, theme: mode, accentColor: accent }} />
          <span className="hidden @[310px]/preview:inline">{t.app.name}</span>
        </span>
        {sections.map(({ key, Icon }) => (
          <span key={key} className={`flex h-6 items-center justify-center @[310px]/preview:justify-start gap-1.5 px-1.5 rounded-[5px] ${
            key === "hosts" ? "bg-[var(--bg-tab-active)] font-medium" : "text-[var(--text-secondary)]"
          }`}>
            <Icon size={12} color={key === "hosts" ? accent : undefined} />
            <span className="hidden @[310px]/preview:inline">{t.nav[key]}</span>
          </span>
        ))}
      </span>
      <span className="min-w-0 flex-1 flex flex-col justify-between gap-1.5">
        <span className="flex items-center justify-between gap-1 h-6 @md:h-7">
          <span className="text-[11px] @md:text-xs font-semibold truncate">{t.hosts.title}</span>
          <span className="inline-flex items-center gap-0.5 @md:gap-1 px-1.5 @md:px-2 h-[20px] @md:h-[22px] rounded-[5px] @md:rounded-[6px] bg-[var(--accent)] text-[var(--text-inverse)] text-[10px] @md:text-[11px] font-medium shrink-0">
            <Plus size={10} strokeWidth={2.5} />
            <span className="hidden @[190px]/preview:inline">{t.hosts.newHost}</span>
          </span>
        </span>
        <span className="bg-[var(--bg-surface-solid)] rounded-[8px] border border-[var(--border-default)] divide-y divide-[var(--border-subtle)] px-2">
          {sampleHosts.map(({ name, address, Icon, tone }) => (
            <span key={name} className="flex h-8 @md:h-10 items-center gap-1.5 @md:gap-2 min-w-0">
              <span
                className="grid place-items-center size-5 @md:size-6 rounded-[5px] @md:rounded-[6px] shrink-0"
                style={{ color: `var(--status-${tone})`, background: `var(--status-${tone}-soft)` }}
              >
                <Icon size={12} />
              </span>
              <span className="flex flex-col leading-[13px] @md:leading-[14px] min-w-0">
                <span className="text-[10.5px] @md:text-[11px] font-semibold truncate">{name}</span>
                <span className="hidden @[190px]/preview:block text-[var(--text-secondary)] text-[10px] font-mono truncate">{address}</span>
              </span>
              <Play size={9} fill="currentColor" className="ml-auto shrink-0 text-[var(--text-muted)]" />
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}

export function ThemePicker() {
  const { locale, appearance } = useAppStore(s => s.settings);
  const setTheme = useAppStore(s => s.setTheme);
  const t = getDictionary(locale).settings.appearance;
  const group = useId();
  return (
    <div className="surface-card @container/themes p-4 @md:p-5">
      <h3 id={group} className="text-sm font-semibold mb-3 @md:mb-4">{t.themeMode}</h3>
      <div role="radiogroup" aria-labelledby={group} className="grid grid-cols-2 gap-2.5 @md:gap-4">
        {(["dark", "light"] as const).map(mode => {
          const active = appearance.theme === mode;
          const Icon = mode === "dark" ? Moon : Sun;
          return (
            <label key={mode} className="theme-choice">
              <input
                className="sr-only"
                type="radio"
                name={group}
                value={mode}
                checked={active}
                onChange={() => {
                  if (!active) void setTheme(mode);
                }}
              />
              <ThemePreview mode={mode} />
              <span className="flex items-center gap-2 px-0.5 mt-2.5 text-[13px] font-medium">
                <Icon size={15} aria-hidden="true" />
                {t[mode]}
                <span className="theme-check" aria-hidden="true">
                  {active && <Check size={12} strokeWidth={3} />}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
