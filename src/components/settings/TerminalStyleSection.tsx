import React, { useRef } from "react";
import { RotateCcw } from "lucide-react";
import { getDictionary } from "../../i18n";
import { useAppStore } from "../../store/useAppStore";
import {
  buildTerminalFontStack,
  CURATED_MONO_FONTS,
  getPresetById,
  MONO_FONT_CATALOG,
  paletteFromPreset,
  TERMINAL_PRESETS,
} from "../../themes/terminalPresets";
import type { CursorStyle, TerminalAnsiPalette } from "../../types/api";
import {
  GlassColorSwatch,
  GlassSelect,
  GlassSlider,
  GlassSwitch,
} from "../common/GlassControls";

type AnsiColorKey = Exclude<keyof TerminalAnsiPalette, "selectionBackground">;

const ANSI_NORMAL_SLOTS: { key: AnsiColorKey; zh: string; en: string }[] = [
  { key: "black", zh: "黑", en: "Blk" },
  { key: "red", zh: "红", en: "Red" },
  { key: "green", zh: "绿", en: "Grn" },
  { key: "yellow", zh: "黄", en: "Yel" },
  { key: "blue", zh: "蓝", en: "Blu" },
  { key: "magenta", zh: "紫", en: "Mag" },
  { key: "cyan", zh: "青", en: "Cyn" },
  { key: "white", zh: "白", en: "Wht" },
];

const ANSI_BRIGHT_SLOTS: { key: AnsiColorKey; zh: string; en: string }[] = [
  { key: "brightBlack", zh: "亮黑", en: "B.Blk" },
  { key: "brightRed", zh: "亮红", en: "B.Red" },
  { key: "brightGreen", zh: "亮绿", en: "B.Grn" },
  { key: "brightYellow", zh: "亮黄", en: "B.Yel" },
  { key: "brightBlue", zh: "亮蓝", en: "B.Blu" },
  { key: "brightMagenta", zh: "亮紫", en: "B.Mag" },
  { key: "brightCyan", zh: "亮青", en: "B.Cyn" },
  { key: "brightWhite", zh: "亮白", en: "B.Wht" },
];

interface AnsiColorDotProps {
  value: string;
  label: string;
  onChange: (hex: string) => void;
}

/** Compact circular Liquid Glass color picker dot for the 16-color ANSI palette matrix */
const AnsiColorDot: React.FC<AnsiColorDotProps> = ({
  value,
  label,
  onChange,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const safeHex = /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#6c72ff";

  return (
    <button
      type="button"
      onClick={() => inputRef.current?.click()}
      title={`${label} (${safeHex})`}
      aria-label={`${label} ${safeHex}`}
      className="group flex flex-col items-center gap-1.5 py-1.5 px-1 rounded-xl cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)]"
    >
      <span
        className="w-6 h-6 rounded-full transition-transform group-hover:scale-110 shrink-0"
        style={{
          background: safeHex,
          boxShadow:
            "inset 0 1px 1.5px rgba(255,255,255,0.42), 0 0 0 1px var(--border-strong), 0 2px 6px rgba(0,0,0,0.18)",
        }}
      />
      <span
        className="text-[10.5px] leading-none font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        {label}
      </span>
      <input
        ref={inputRef}
        type="color"
        tabIndex={-1}
        aria-hidden="true"
        value={safeHex}
        onChange={(e) => onChange(e.target.value)}
        className="sr-only"
      />
    </button>
  );
};

export const TerminalStyleSection: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const selectTerminalPreset = useAppStore((s) => s.selectTerminalPreset);
  const t = getDictionary(settings.locale);
  const isZh = settings.locale === "zh-CN";
  const { terminal } = settings;

  const activePreset = getPresetById(terminal.presetId);
  const presetPalette = paletteFromPreset(activePreset);
  const effectivePalette: TerminalAnsiPalette = terminal.useCustomColors
    ? { ...presetPalette, ...(terminal.customPalette ?? {}) }
    : presetPalette;

  const effectiveForeground = terminal.useCustomColors
    ? terminal.foregroundColor || activePreset.theme.foreground
    : activePreset.theme.foreground;
  const effectiveBackground = terminal.useCustomColors
    ? terminal.backgroundColor || activePreset.theme.background
    : activePreset.theme.background;
  const effectiveCursor = terminal.useCustomColors
    ? terminal.cursorColor || activePreset.theme.cursor
    : activePreset.theme.cursor;

  const handleToggleCustom = (checked: boolean) => {
    void updateSettings((prev) => {
      const pObj = getPresetById(prev.terminal.presetId);
      const basePal = paletteFromPreset(pObj);
      return {
        ...prev,
        terminal: {
          ...prev.terminal,
          useCustomColors: checked,
          foregroundColor: prev.terminal.foregroundColor || pObj.theme.foreground,
          backgroundColor: prev.terminal.backgroundColor || pObj.theme.background,
          cursorColor: prev.terminal.cursorColor || pObj.theme.cursor,
          customPalette: prev.terminal.customPalette
            ? { ...basePal, ...prev.terminal.customPalette }
            : basePal,
        },
      };
    });
  };

  const handleResetToPreset = () => {
    void updateSettings((prev) => {
      const pObj = getPresetById(prev.terminal.presetId);
      return {
        ...prev,
        terminal: {
          ...prev.terminal,
          useCustomColors: false,
          foregroundColor: pObj.theme.foreground,
          backgroundColor: pObj.theme.background,
          cursorColor: pObj.theme.cursor,
          customPalette: paletteFromPreset(pObj),
        },
      };
    });
  };

  const updateCoreColor = (
    field: "foregroundColor" | "backgroundColor" | "cursorColor",
    hex: string,
  ) => {
    void updateSettings((prev) => {
      const pObj = getPresetById(prev.terminal.presetId);
      const basePal = paletteFromPreset(pObj);
      return {
        ...prev,
        terminal: {
          ...prev.terminal,
          useCustomColors: true,
          foregroundColor: prev.terminal.useCustomColors
            ? prev.terminal.foregroundColor
            : pObj.theme.foreground,
          backgroundColor: prev.terminal.useCustomColors
            ? prev.terminal.backgroundColor
            : pObj.theme.background,
          cursorColor: prev.terminal.useCustomColors
            ? prev.terminal.cursorColor
            : pObj.theme.cursor,
          customPalette: prev.terminal.useCustomColors
            ? { ...basePal, ...(prev.terminal.customPalette ?? {}) }
            : basePal,
          [field]: hex,
        },
      };
    });
  };

  const updatePaletteColor = (key: keyof TerminalAnsiPalette, hex: string) => {
    void updateSettings((prev) => {
      const pObj = getPresetById(prev.terminal.presetId);
      const basePal = paletteFromPreset(pObj);
      const currentPal = prev.terminal.useCustomColors
        ? { ...basePal, ...(prev.terminal.customPalette ?? {}) }
        : basePal;
      return {
        ...prev,
        terminal: {
          ...prev.terminal,
          useCustomColors: true,
          foregroundColor: prev.terminal.useCustomColors
            ? prev.terminal.foregroundColor
            : pObj.theme.foreground,
          backgroundColor: prev.terminal.useCustomColors
            ? prev.terminal.backgroundColor
            : pObj.theme.background,
          cursorColor: prev.terminal.useCustomColors
            ? prev.terminal.cursorColor
            : pObj.theme.cursor,
          customPalette: {
            ...currentPal,
            [key]: hex,
          },
        },
      };
    });
  };

  return (
    <div className="space-y-3.5 @md:space-y-4">
      {/* Terminal Color Palettes & Collapsible 20-Color ANSI DIY */}
      <div className="surface-card p-4 @md:p-5 space-y-3.5 @md:space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold">
            {t.settings.terminal.colorScheme}
          </h3>
          {terminal.useCustomColors && (
            <button
              type="button"
              onClick={handleResetToPreset}
              className="btn-ghost py-1 px-2 text-[11.5px]"
            >
              <RotateCcw size={12} />
              <span>{isZh ? "恢复色卡默认" : "Reset to preset"}</span>
            </button>
          )}
        </div>

        {/* 10 Curated Presets — measured on card inner width so names & dots never clip or overflow */}
        <div className="@container/palettes">
          <div className="grid grid-cols-2 @[760px]/palettes:grid-cols-5 gap-2">
            {TERMINAL_PRESETS.map((preset) => {
              const active =
                terminal.presetId === preset.id && !terminal.useCustomColors;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => void selectTerminalPreset(preset.id)}
                  className="min-w-0 overflow-hidden px-2.5 py-2.5 @[480px]/palettes:px-3 rounded-[10px] text-left cursor-pointer transition-all flex flex-col gap-1.5 @[480px]/palettes:flex-row @[480px]/palettes:items-center @[480px]/palettes:justify-between @[480px]/palettes:gap-2 @[760px]/palettes:flex-col @[760px]/palettes:items-start @[760px]/palettes:gap-1.5"
                  style={{
                    background: preset.theme.background,
                    border: `1.5px solid ${
                      active ? "var(--accent)" : "var(--border-default)"
                    }`,
                  }}
                >
                  <div
                    className="text-[11.5px] font-semibold truncate min-w-0 max-w-full"
                    style={{ color: preset.theme.foreground }}
                  >
                    {preset.name}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {[
                      preset.theme.red,
                      preset.theme.green,
                      preset.theme.yellow,
                      preset.theme.blue,
                      preset.theme.magenta,
                      preset.theme.cyan,
                    ].map((swatch, idx) => (
                      <span
                        key={idx}
                        className="w-2 h-2 @[320px]/palettes:w-2.5 @[320px]/palettes:h-2.5 rounded-full shrink-0"
                        style={{ background: swatch }}
                      />
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Collapsible Full DIY Palette Controls (4 Core + 16 ANSI Colors) */}
        <div
          className="pt-3.5 space-y-3.5"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <div
            onClick={() => handleToggleCustom(!terminal.useCustomColors)}
            className="flex items-center justify-between gap-3 cursor-pointer select-none"
          >
            <div className="min-w-0">
              <span className="text-[13px] font-medium block">
                {t.settings.terminal.useCustomColors}
              </span>
              {!terminal.useCustomColors && (
                <span className="text-[11.5px] text-[var(--text-muted)] block mt-0.5">
                  {isZh
                    ? "开启后可自定义前景色、背景、光标与 16 色 ANSI"
                    : "Enable to tweak core and 16 ANSI colors"}
                </span>
              )}
            </div>
            <GlassSwitch
              checked={terminal.useCustomColors}
              ariaLabel={t.settings.terminal.useCustomColors}
              onChange={handleToggleCustom}
            />
          </div>

          {terminal.useCustomColors && (
            <>
              {/* Base 4 Colors: Foreground, Background, Cursor, Selection */}
              <div className="grid grid-cols-2 @2xl:grid-cols-4 gap-x-4 gap-y-2.5">
                {(
                  [
                    {
                      key: "foregroundColor",
                      label: t.settings.terminal.foregroundOverride,
                      value: effectiveForeground,
                      onPick: (hex: string) => updateCoreColor("foregroundColor", hex),
                    },
                    {
                      key: "backgroundColor",
                      label: t.settings.terminal.backgroundOverride,
                      value: effectiveBackground,
                      onPick: (hex: string) => updateCoreColor("backgroundColor", hex),
                    },
                    {
                      key: "cursorColor",
                      label: t.settings.terminal.cursorColorOverride,
                      value: effectiveCursor,
                      onPick: (hex: string) => updateCoreColor("cursorColor", hex),
                    },
                    {
                      key: "selectionBackground",
                      label: isZh ? "选中高亮" : "Selection",
                      value: effectivePalette.selectionBackground,
                      onPick: (hex: string) =>
                        updatePaletteColor("selectionBackground", hex),
                    },
                  ] as const
                ).map((item) => (
                  <div
                    key={item.key}
                    className="py-1 flex items-center justify-between gap-2"
                  >
                    <span
                      className="text-[12px] shrink-0"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {item.label}
                    </span>
                    <GlassColorSwatch
                      value={item.value}
                      ariaLabel={item.label}
                      onChange={item.onPick}
                    />
                  </div>
                ))}
              </div>

              {/* Full 16-Color ANSI Palette Matrix (Normal 8 + Bright 8) */}
              <div
                className="pt-3.5 space-y-3"
                style={{ borderTop: "1px solid var(--border-subtle)" }}
              >
                <div className="space-y-1.5">
                  <div
                    className="text-[11px] font-medium uppercase tracking-wider"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {isZh ? "ANSI 标准 8 色" : "ANSI Normal (0–7)"}
                  </div>
                  <div className="grid grid-cols-4 @md:grid-cols-8 gap-1">
                    {ANSI_NORMAL_SLOTS.map((slot) => (
                      <AnsiColorDot
                        key={slot.key}
                        value={effectivePalette[slot.key]}
                        label={isZh ? slot.zh : slot.en}
                        onChange={(hex) => updatePaletteColor(slot.key, hex)}
                      />
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div
                    className="text-[11px] font-medium uppercase tracking-wider"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {isZh ? "ANSI 高亮 8 色" : "ANSI Bright (8–15)"}
                  </div>
                  <div className="grid grid-cols-4 @md:grid-cols-8 gap-1">
                    {ANSI_BRIGHT_SLOTS.map((slot) => (
                      <AnsiColorDot
                        key={slot.key}
                        value={effectivePalette[slot.key]}
                        label={isZh ? slot.zh : slot.en}
                        onChange={(hex) => updatePaletteColor(slot.key, hex)}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Typography & GPU Rendering */}
      <div className="surface-card p-4 @md:p-5 space-y-4">
        <div className="grid grid-cols-1 @2xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-4">
          <div>
            <label
              className="block text-[12px] font-medium mb-1.5"
              style={{ color: "var(--text-secondary)" }}
            >
              {t.settings.terminal.fontFamily}
            </label>
            <div className="flex flex-col @sm:flex-row @sm:items-center gap-2">
              <input
                className="aether-input font-mono flex-1 min-w-0"
                placeholder={t.settings.terminal.customFontPlaceholder}
                value={terminal.fontFamily}
                onChange={(e) =>
                  void updateSettings((prev) => ({
                    ...prev,
                    terminal: { ...prev.terminal, fontFamily: e.target.value },
                  }))
                }
              />
              <GlassSelect
                className="w-full @sm:w-40 shrink-0"
                value={
                  CURATED_MONO_FONTS.includes(terminal.fontFamily)
                    ? terminal.fontFamily
                    : ""
                }
                placeholder={isZh ? "选择字体" : "Choose font"}
                ariaLabel={t.settings.terminal.fontFamily}
                options={MONO_FONT_CATALOG.map((f) => ({
                  value: f.family,
                  label: f.family,
                  description: isZh ? f.styleZh : f.styleEn,
                  fontFamily: buildTerminalFontStack(f.family),
                }))}
                onChange={(font) =>
                  void updateSettings((prev) => ({
                    ...prev,
                    terminal: { ...prev.terminal, fontFamily: font },
                  }))
                }
              />
            </div>
          </div>

          <div>
            <label
              className="block text-[12px] font-medium mb-1.5"
              style={{ color: "var(--text-secondary)" }}
            >
              {t.settings.terminal.cursorStyle}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(["bar", "block", "underline"] as CursorStyle[]).map((style) => {
                const label =
                  style === "bar"
                    ? isZh
                      ? "竖线"
                      : "Bar"
                    : style === "block"
                      ? isZh
                        ? "方块"
                        : "Block"
                      : isZh
                        ? "下划线"
                        : "Underline";
                return (
                  <button
                    key={style}
                    type="button"
                    onClick={() =>
                      void updateSettings((prev) => ({
                        ...prev,
                        terminal: { ...prev.terminal, cursorStyle: style },
                      }))
                    }
                    className="py-2 rounded-lg text-[12px] font-medium cursor-pointer"
                    style={{
                      background:
                        terminal.cursorStyle === style
                          ? "var(--accent-soft)"
                          : "var(--bg-input)",
                      border: `1px solid ${
                        terminal.cursorStyle === style
                          ? "var(--accent-border)"
                          : "var(--border-subtle)"
                      }`,
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 @xl:grid-cols-3 gap-5">
          <div>
            <div className="flex justify-between text-[12px] mb-1.5">
              <span style={{ color: "var(--text-secondary)" }}>
                {t.settings.terminal.fontSize}
              </span>
              <span className="font-mono">{terminal.fontSize}px</span>
            </div>
            <GlassSlider
              min={10}
              max={26}
              step={1}
              ariaLabel={t.settings.terminal.fontSize}
              value={terminal.fontSize}
              onChange={(val) =>
                void updateSettings((prev) => ({
                  ...prev,
                  terminal: { ...prev.terminal, fontSize: val },
                }))
              }
            />
          </div>

          <div>
            <div className="flex justify-between text-[12px] mb-1.5">
              <span style={{ color: "var(--text-secondary)" }}>
                {t.settings.terminal.fontWeight}
              </span>
              <span className="font-mono">{terminal.fontWeight}</span>
            </div>
            <GlassSlider
              min={300}
              max={700}
              step={100}
              ariaLabel={t.settings.terminal.fontWeight}
              value={terminal.fontWeight}
              onChange={(val) =>
                void updateSettings((prev) => ({
                  ...prev,
                  terminal: { ...prev.terminal, fontWeight: val },
                }))
              }
            />
          </div>

          <div>
            <div className="flex justify-between text-[12px] mb-1.5">
              <span style={{ color: "var(--text-secondary)" }}>
                {t.settings.terminal.lineHeight}
              </span>
              <span className="font-mono">{terminal.lineHeight.toFixed(2)}</span>
            </div>
            <GlassSlider
              min={1.0}
              max={1.8}
              step={0.04}
              ariaLabel={t.settings.terminal.lineHeight}
              value={terminal.lineHeight}
              onChange={(val) =>
                void updateSettings((prev) => ({
                  ...prev,
                  terminal: { ...prev.terminal, lineHeight: val },
                }))
              }
            />
          </div>
        </div>

        <div className="grid grid-cols-1 @xl:grid-cols-2 gap-5">
          <div>
            <div className="flex justify-between text-[12px] mb-1.5">
              <span style={{ color: "var(--text-secondary)" }}>
                {isZh ? "字符间距" : "Letter Spacing"}
              </span>
              <span className="font-mono">{terminal.letterSpacing}px</span>
            </div>
            <GlassSlider
              min={-1}
              max={4}
              step={0.5}
              ariaLabel={isZh ? "字符间距" : "Letter Spacing"}
              value={terminal.letterSpacing}
              onChange={(val) =>
                void updateSettings((prev) => ({
                  ...prev,
                  terminal: { ...prev.terminal, letterSpacing: val },
                }))
              }
            />
          </div>

          <div>
            <div className="flex justify-between text-[12px] mb-1.5">
              <span style={{ color: "var(--text-secondary)" }}>
                {isZh ? "回滚缓冲区行数" : "Scrollback Buffer"}
              </span>
              <span className="font-mono">
                {terminal.scrollback.toLocaleString()}
              </span>
            </div>
            <GlassSlider
              min={1000}
              max={50000}
              step={1000}
              ariaLabel={isZh ? "回滚缓冲区行数" : "Scrollback Buffer"}
              value={terminal.scrollback}
              onChange={(val) =>
                void updateSettings((prev) => ({
                  ...prev,
                  terminal: { ...prev.terminal, scrollback: val },
                }))
              }
            />
          </div>
        </div>

        <div
          className="pt-2"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <div
            onClick={() =>
              void updateSettings((prev) => ({
                ...prev,
                terminal: { ...prev.terminal, cursorBlink: !prev.terminal.cursorBlink },
              }))
            }
            className="flex items-center justify-between gap-2.5 py-2.5 cursor-pointer select-none"
          >
            <span className="text-[13px] font-medium">
              {t.settings.terminal.cursorBlink}
            </span>
            <GlassSwitch
              checked={terminal.cursorBlink}
              ariaLabel={t.settings.terminal.cursorBlink}
              onChange={(checked) =>
                void updateSettings((prev) => ({
                  ...prev,
                  terminal: { ...prev.terminal, cursorBlink: checked },
                }))
              }
            />
          </div>
          <div
            onClick={() =>
              void updateSettings((prev) => ({
                ...prev,
                terminal: {
                  ...prev.terminal,
                  webglRenderer: !prev.terminal.webglRenderer,
                },
              }))
            }
            className="flex items-center justify-between gap-2.5 py-2.5 cursor-pointer select-none"
            style={{ borderTop: "1px solid var(--border-subtle)" }}
          >
            <span className="text-[13px] font-medium">
              {t.settings.terminal.webglRenderer}
            </span>
            <GlassSwitch
              checked={terminal.webglRenderer}
              ariaLabel={t.settings.terminal.webglRenderer}
              onChange={(checked) =>
                void updateSettings((prev) => ({
                  ...prev,
                  terminal: { ...prev.terminal, webglRenderer: checked },
                }))
              }
            />
          </div>
          <div
            onClick={() =>
              void updateSettings((prev) => ({
                ...prev,
                terminal: {
                  ...prev.terminal,
                  syntaxHighlight: prev.terminal.syntaxHighlight === false,
                },
              }))
            }
            className="flex items-center justify-between gap-2.5 py-2.5 cursor-pointer select-none"
            style={{ borderTop: "1px solid var(--border-subtle)" }}
          >
            <div className="min-w-0">
              <div className="text-[13px] font-medium">
                {isZh ? "智能终端语法高亮" : "Smart Syntax Highlighting"}
              </div>
              <div
                className="text-[11.5px] mt-0.5"
                style={{ color: "var(--text-muted)" }}
              >
                {isZh
                  ? "自动为无自带配色的提示符、错误、IP、路径及文件输出着 ANSI 色（不覆盖远端配色与 TUI）"
                  : "Automatically colors plain prompts, errors, IPs, paths & files using your ANSI palette (preserves remote colors & TUI apps)"}
              </div>
            </div>
            <GlassSwitch
              checked={terminal.syntaxHighlight !== false}
              ariaLabel={isZh ? "智能终端语法高亮" : "Smart Syntax Highlighting"}
              onChange={(checked) =>
                void updateSettings((prev) => ({
                  ...prev,
                  terminal: { ...prev.terminal, syntaxHighlight: checked },
                }))
              }
            />
          </div>
          <div
            onClick={() =>
              void updateSettings((prev) => ({
                ...prev,
                terminal: {
                  ...prev.terminal,
                  rightClickSmartAction: !prev.terminal.rightClickSmartAction,
                },
              }))
            }
            className="flex items-center justify-between gap-2.5 py-2.5 cursor-pointer select-none"
            style={{ borderTop: "1px solid var(--border-subtle)" }}
          >
            <span className="text-[13px] font-medium">
              {t.settings.terminal.rightClickPaste}
            </span>
            <GlassSwitch
              checked={terminal.rightClickSmartAction}
              ariaLabel={t.settings.terminal.rightClickPaste}
              onChange={(checked) =>
                void updateSettings((prev) => ({
                  ...prev,
                  terminal: { ...prev.terminal, rightClickSmartAction: checked },
                }))
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
};
