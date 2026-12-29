import React from "react";
import { Check } from "lucide-react";
import { getDictionary } from "../../i18n";
import { useAppStore } from "../../store/useAppStore";
import { CURATED_ACCENTS } from "../../themes/terminalPresets";
import { GlassColorSwatch } from "../common/GlassControls";
import { ThemePicker } from "./ThemePicker";
import { WallpaperSettings } from "./WallpaperSettings";

export const AppearanceSection: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const t = getDictionary(settings.locale);
  const { appearance } = settings;

  return (
    <div className="space-y-3.5 @md:space-y-4">
      <ThemePicker />

      {/* Accent Color */}
      <div className="surface-card p-4 @md:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold">
            {t.settings.appearance.accentColor}
          </h3>
          <GlassColorSwatch
            value={appearance.accentColor}
            ariaLabel={t.settings.appearance.accentColor}
            onChange={(hex) =>
              void updateSettings((prev) => ({
                ...prev,
                appearance: { ...prev.appearance, accentColor: hex },
              }))
            }
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5 @md:gap-2">
          {CURATED_ACCENTS.map((item) => {
            const hex = appearance.theme === "dark" ? item.dark : item.light;
            const selected =
              appearance.accentColor.toLowerCase() === hex.toLowerCase();
            return (
              <button
                key={item.id}
                type="button"
                title={item.name}
                aria-label={item.name}
                aria-pressed={selected}
                onClick={() =>
                  void updateSettings((prev) => ({
                    ...prev,
                    appearance: { ...prev.appearance, accentColor: hex },
                  }))
                }
                className="inline-flex items-center justify-center gap-2 size-8 @md:size-auto @md:px-3 @md:py-1.5 rounded-full text-[12px] font-medium cursor-pointer transition-all"
                style={{
                  background: selected
                    ? "var(--bg-surface-active)"
                    : "var(--bg-input)",
                  border: `1.5px solid ${selected ? hex : "var(--border-subtle)"}`,
                }}
              >
                <span
                  className="grid place-items-center size-5 @md:size-3.5 rounded-full shrink-0"
                  style={{ background: hex, color: "#ffffff" }}
                >
                  {selected && <Check size={11} strokeWidth={3} className="@md:hidden" />}
                </span>
                <span className="hidden @md:inline">{item.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      <WallpaperSettings />
    </div>
  );
};
