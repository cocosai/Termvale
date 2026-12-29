import { useState } from "react";
import { ArrowUpRight, Check, Download, Monitor, Moon, RotateCcw, Sun, SunMoon } from "lucide-react";
import { getDictionary } from "../../i18n";
import {
  apiBridge,
  hasAndroidIconBridge,
  isTauriRuntime,
  isWindowsDesktop,
  setAndroidLauncherIcon,
} from "../../services/bridge";
import { DEFAULT_SETTINGS, useAppStore } from "../../store/useAppStore";
import {
  desktopIconDataUrl,
  desktopIconTone,
  desktopIconUrl,
  resolveAccentForIconTone,
} from "../../themes/desktopIcons";
import { BrandIcon } from "../common/BrandIcon";
import { DESKTOP_ICON_STYLES, type AppearanceSettings } from "../../types/api";

const modes = [
  { key: "auto", Icon: SunMoon },
  { key: "light", Icon: Sun },
  { key: "dark", Icon: Moon },
] as const;

export function DesktopIconSection() {
  const { appearance, locale } = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const pushToast = useAppStore((s) => s.pushToast);
  const [applying, setApplying] = useState(false);
  const t = getDictionary(locale).settings.icons;
  const { desktopIconStyle: style, desktopIconMode: mode } = appearance;
  const tone = desktopIconTone(appearance);
  const url = desktopIconUrl(appearance);
  const canSwitchAndroidIcon = hasAndroidIconBridge();
  const isZh = locale === "zh-CN";
  const defaults = DEFAULT_SETTINGS.appearance;
  const change = (patch: Partial<Pick<AppearanceSettings, "desktopIconStyle" | "desktopIconMode">>) =>
    void updateSettings((s) => ({ ...s, appearance: { ...s.appearance, ...patch } }), { immediate: true });

  async function applyShortcut() {
    setApplying(true);
    try {
      await apiBridge.applyDesktopShortcut(
        style,
        tone === "light",
        resolveAccentForIconTone(appearance.accentColor, tone === "light"),
      );
      pushToast("success", t.applied);
    } catch (err) {
      pushToast("error", String(err) === "SHORTCUT_CONFLICT" ? t.conflict : String(err));
    } finally {
      setApplying(false);
    }
  }

  function applyAndroidIcon() {
    setApplying(true);
    try {
      const ok = setAndroidLauncherIcon(style, tone);
      if (ok) {
        pushToast(
          "success",
          isZh
            ? "已切换桌面图标，返回主屏后等待系统刷新即可生效"
            : "Launcher icon updated. Return to home screen for the system to refresh it.",
        );
      } else {
        pushToast(
          "error",
          isZh ? "切换桌面图标失败，请重试" : "Failed to update launcher icon",
        );
      }
    } finally {
      setApplying(false);
    }
  }

  return (
    <section className="space-y-5 pt-1">
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <h2 className="text-sm font-semibold">{t.preview}</h2>
        <div role="group" aria-label={t.mode} className="inline-flex p-1 gap-0.5 rounded-lg bg-[var(--bg-input)]">
          {modes.map(({ key, Icon }) => (
            <button
              type="button"
              key={key}
              aria-pressed={mode === key}
              onClick={() => change({ desktopIconMode: key })}
              className="inline-flex h-7 items-center gap-1.5 px-2.5 text-xs font-medium rounded-md cursor-pointer text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] aria-pressed:bg-[var(--bg-surface-active)] aria-pressed:text-[var(--text-primary)]"
            >
              <Icon size={14} />{t[key]}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 @md:gap-3">
        {(["light", "dark"] as const).map((theme) => (
          <figure
            key={theme}
            className="relative bg-center bg-cover h-40 @lg:h-48 @3xl:h-52 rounded-lg flex flex-col items-center justify-center text-white"
            style={{ backgroundImage: `url(/desktop-icons/desktop-${theme}.png)` }}
          >
            <figcaption className={`absolute top-2.5 left-3 flex items-center gap-1.5 text-xs font-medium ${theme === "light" ? "text-[#143745]" : ""}`}>
              {theme === "light" ? <Sun size={13} /> : <Moon size={13} />}{t[theme]}
            </figcaption>
            <span className="relative mt-3">
              <img
                src={desktopIconDataUrl({ ...appearance, theme })}
                alt={`${t[style]} · ${t[mode === "auto" ? theme : mode]}`}
                className="size-16 @md:size-20 drop-shadow-md"
                draggable={false}
              />
              {!canSwitchAndroidIcon && (
                <ArrowUpRight size={15} strokeWidth={3} className="text-[#265ca2] bg-white rounded-[2px] absolute bottom-1 left-1" />
              )}
            </span>
            <span className="text-xs font-medium" style={{ textShadow: "0 1px 3px #000, 0 0 4px #0009" }}>{getDictionary(locale).app.name}</span>
          </figure>
        ))}
      </div>

      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">{t.style}</h2>
        <button
          type="button"
          className="btn-ghost text-xs px-1.5 py-1"
          disabled={style === defaults.desktopIconStyle && mode === defaults.desktopIconMode}
          onClick={() => change({ desktopIconStyle: defaults.desktopIconStyle, desktopIconMode: defaults.desktopIconMode })}
        >
          <RotateCcw size={13} />{t.reset}
        </button>
      </div>
      {canSwitchAndroidIcon && (
        <p
          className="text-[11.5px] leading-relaxed"
          style={{ color: "var(--text-muted)" }}
        >
          {isZh
            ? "支持切换 5 款风格 × 亮/暗配色共 10 款原生桌面图标；选好后点击下方「应用到桌面图标」生效（强调色自定义仅作用于应用内预览）。"
            : "Switch between 10 native launcher icons (5 styles × dark/light). Tap Apply below to update the home screen icon (custom accent tints apply to in-app previews only)."}
        </p>
      )}
      <div className="grid grid-cols-3 @2xl:grid-cols-5 gap-2 @lg:gap-3" role="group" aria-label={t.style}>
        {DESKTOP_ICON_STYLES.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={style === item}
            onClick={() => change({ desktopIconStyle: item })}
            data-selected={style === item ? "true" : "false"}
            className="desktop-icon-choice relative flex flex-col items-center justify-center gap-2 h-26 @lg:h-30 rounded-lg cursor-pointer"
          >
            <BrandIcon appearance={{ ...appearance, desktopIconStyle: item }} className="size-14 @lg:size-16" />
            <span className="text-xs font-medium">{t[item]}</span>
            {style === item && (
              <span className="absolute top-1.5 right-1.5 size-4 flex items-center justify-center rounded-full bg-[var(--accent)] text-white">
                <Check size={11} strokeWidth={3} />
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="border-t border-[var(--border-default)] pt-4 flex flex-wrap gap-5 items-center justify-between">
        <div className="flex items-end gap-4 @md:gap-6" role="group" aria-label={t.sizes}>
          {[16, 24, 32, 48, 64].map((size) => (
            <div key={size} className="flex flex-col gap-2 items-center">
              <BrandIcon appearance={appearance} size={size} />
              <span className="font-mono text-[11px] text-[var(--text-muted)]">{size}px</span>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-xs text-[var(--text-secondary)]">{t[style]} · {t[tone]}</span>
          {isWindowsDesktop() ? (
            <button type="button" className="btn-primary" disabled={applying} onClick={() => void applyShortcut()}>
              <Monitor size={15} />{t.apply}
            </button>
          ) : canSwitchAndroidIcon ? (
            <button type="button" className="btn-primary" disabled={applying} onClick={applyAndroidIcon}>
              <Monitor size={15} />{isZh ? "应用到桌面图标" : "Apply launcher icon"}
            </button>
          ) : !isTauriRuntime() && (
            <a className="btn-subtle" download={`Termvale-${style}-${tone}.ico`} href={url}>
              <Download size={14} />{t.download}
            </a>
          )}
        </div>
      </div>
    </section>
  );
}
