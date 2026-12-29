import React from "react";
import { RotateCcw, Sparkles } from "lucide-react";
import { formatMessage, getDictionary } from "../../i18n";
import {
  DEFAULT_SHORTCUT_SETTINGS,
  SHORTCUT_ACTION_ORDER,
  SHORTCUT_PRESETS,
} from "../../shortcuts/presets";
import { findConflict } from "../../shortcuts/registry";
import { useAppStore } from "../../store/useAppStore";
import type { ShortcutAction } from "../../types/api";
import { GlassSwitch } from "../common/GlassControls";
import { KeyRecorder } from "../common/KeyRecorder";

export const ShortcutEditor: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const pushToast = useAppStore((s) => s.pushToast);

  const t = getDictionary(settings.locale);
  const { shortcuts } = settings;

  const applyPreset = (preset: "standard" | "alt" | "meta") => {
    void updateSettings((prev) => ({
      ...prev,
      shortcuts: {
        ...prev.shortcuts,
        preset,
        bindings: { ...SHORTCUT_PRESETS[preset] },
      },
    }));
  };

  const isZh = settings.locale === "zh-CN";

  const handleBind = (action: ShortcutAction, combo: string) => {
    const parts = combo.split("+").map((p) => p.trim());
    const hasMainModifier = parts.some(
      (p) => p === "Ctrl" || p === "Alt" || p === "Meta",
    );
    const mainKey = parts[parts.length - 1] ?? "";
    const isFunctionKey = /^F([1-9]|1[0-2])$/i.test(mainKey);
    if (!hasMainModifier && !isFunctionKey) {
      pushToast(
        "warning",
        isZh
          ? "终端快捷键必须包含 Ctrl / Alt / Meta 修饰键（或使用 F1–F12），以免拦截正常打字。"
          : "Terminal shortcuts must include Ctrl, Alt, or Meta (or F1–F12) so regular typing isn't intercepted.",
      );
      return;
    }

    const conflict = findConflict(shortcuts.bindings, action, combo);
    if (conflict) {
      pushToast(
        "warning",
        formatMessage(t.settings.shortcuts.conflict, {
          action: t.settings.shortcuts.actions[conflict],
        }),
      );
      return;
    }
    void updateSettings((prev) => ({
      ...prev,
      shortcuts: {
        ...prev.shortcuts,
        preset: "custom",
        bindings: {
          ...prev.shortcuts.bindings,
          [action]: combo,
        },
      },
    }));
  };

  const handleReset = () => {
    void updateSettings((prev) => ({
      ...prev,
      shortcuts: {
        ...DEFAULT_SHORTCUT_SETTINGS,
        bindings: { ...DEFAULT_SHORTCUT_SETTINGS.bindings },
      },
    }));
  };

  return (
    <div className="space-y-5">
      {/* Smart Ctrl+C Highlight Card */}
      <div
        onClick={() =>
          void updateSettings((prev) => ({
            ...prev,
            shortcuts: { ...prev.shortcuts, smartCtrlC: !prev.shortcuts.smartCtrlC },
          }))
        }
        className="surface-card p-4 flex items-center justify-between gap-4 cursor-pointer select-none"
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[13.5px] font-semibold">
            <Sparkles size={15} style={{ color: "var(--accent)" }} />
            <span>{t.settings.shortcuts.smartCtrlC}</span>
          </div>
          <p className="text-[12px]" style={{ color: "var(--text-muted)" }}>
            {t.settings.shortcuts.smartCtrlCDesc}
          </p>
        </div>
        <GlassSwitch
          checked={shortcuts.smartCtrlC}
          ariaLabel={t.settings.shortcuts.smartCtrlC}
          onChange={(checked) =>
            void updateSettings((prev) => ({
              ...prev,
              shortcuts: { ...prev.shortcuts, smartCtrlC: checked },
            }))
          }
        />
      </div>

      {/* Preset Selector */}
      <div className="surface-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[13.5px] font-semibold">
            {t.settings.shortcuts.presetLabel}
          </h3>
          <button type="button" onClick={handleReset} className="btn-subtle text-[12px]">
            <RotateCcw size={13} />
            {t.common.reset}
          </button>
        </div>

        <div className="grid grid-cols-1 @md:grid-cols-3 gap-2">
          {(
            [
              { id: "standard", label: t.settings.shortcuts.presetStandard },
              { id: "alt", label: t.settings.shortcuts.presetAlt },
              { id: "meta", label: t.settings.shortcuts.presetMac },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => applyPreset(item.id)}
              className="py-2.5 px-3 rounded-lg text-[12.5px] font-medium cursor-pointer transition-all text-left"
              style={{
                background:
                  shortcuts.preset === item.id ? "var(--accent-soft)" : "var(--bg-input)",
                border: `1px solid ${
                  shortcuts.preset === item.id
                    ? "var(--accent-border)"
                    : "var(--border-subtle)"
                }`,
                color:
                  shortcuts.preset === item.id
                    ? "var(--text-primary)"
                    : "var(--text-secondary)",
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Custom Bindings List */}
      <div className="surface-card overflow-hidden">
        {SHORTCUT_ACTION_ORDER.map((action, idx) => (
          <div
            key={action}
            className="px-4 py-2.5 flex items-center justify-between gap-3"
            style={{
              borderTop: idx > 0 ? "1px solid var(--border-subtle)" : undefined,
            }}
          >
            <span className="text-[13px] font-medium">
              {t.settings.shortcuts.actions[action]}
            </span>
            <KeyRecorder
              value={shortcuts.bindings[action] ?? ""}
              placeholder={t.settings.shortcuts.pressKeys}
              onChange={(combo) => handleBind(action, combo)}
            />
          </div>
        ))}
      </div>
    </div>
  );
};
