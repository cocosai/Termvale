import React from "react";
import { getDictionary } from "../../i18n";
import { useAppStore } from "../../store/useAppStore";
import {
  buildTerminalFontStack,
  getPresetById,
  resolveTerminalTheme,
} from "../../themes/terminalPresets";

export const DiyPreviewCard: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const t = getDictionary(settings.locale);
  const isZh = settings.locale === "zh-CN";

  const { terminal } = settings;
  const presetObj = getPresetById(terminal.presetId);
  const theme = resolveTerminalTheme(terminal);

  const normalSwatches = [
    theme.black,
    theme.red,
    theme.green,
    theme.yellow,
    theme.blue,
    theme.magenta,
    theme.cyan,
    theme.white,
  ];

  const brightSwatches = [
    theme.brightBlack,
    theme.brightRed,
    theme.brightGreen,
    theme.brightYellow,
    theme.brightBlue,
    theme.brightMagenta,
    theme.brightCyan,
    theme.brightWhite,
  ];

  return (
    <div className="surface-card overflow-hidden">
      <div
        className="px-3.5 py-2 flex items-center justify-between gap-2 text-[11.5px]"
        style={{
          borderBottom: "1px solid var(--border-subtle)",
          color: "var(--text-muted)",
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-medium shrink-0">
            {t.settings.appearance.livePreview}
          </span>
          <span
            className="px-1.5 py-0.25 rounded text-[10.5px] font-medium truncate"
            style={{
              background: "var(--bg-surface-active)",
              color: "var(--text-secondary)",
            }}
          >
            {terminal.useCustomColors
              ? isZh
                ? "自定义 16 色"
                : "Custom 16-Color"
              : presetObj.name}
          </span>
        </div>
        <span className="font-mono text-[11px] truncate max-w-[140px] @sm:max-w-none shrink-0">
          {terminal.fontFamily} · {terminal.fontSize}px
        </span>
      </div>

      <div
        className="@container/preview-term relative overflow-hidden"
        style={{ background: theme.background }}
      >
        <div
          className="px-4 py-3.5 @md:px-5 @md:py-4"
          style={{
            fontFamily: buildTerminalFontStack(terminal.fontFamily),
            fontSize: `${terminal.fontSize}px`,
            fontWeight: terminal.fontWeight,
            lineHeight: terminal.lineHeight,
            letterSpacing: `${terminal.letterSpacing}px`,
            fontVariantLigatures: "contextual",
            color: theme.foreground,
          }}
        >
          {/* Row 1: Prompt + concise command */}
          <div className="whitespace-nowrap overflow-hidden text-ellipsis">
            <span style={{ color: theme.cyan }}>aether@prod</span>
            <span style={{ color: theme.brightBlack }}>:</span>
            <span style={{ color: theme.blue }}>~</span>
            <span style={{ color: theme.brightBlack }}>$ </span>
            <span>ls -la</span>
          </div>

          {/* Row 2: Aligned 2×2 file grid on narrow screens, natural ls row on wide screens */}
          <div className="mt-1.5 grid grid-cols-2 @[540px]/preview-term:flex @[540px]/preview-term:flex-wrap @[540px]/preview-term:gap-x-7 gap-x-4 gap-y-0.5 whitespace-nowrap">
            <span className="truncate" style={{ color: theme.blue }}>
              crates/
            </span>
            <span className="truncate" style={{ color: theme.magenta }}>
              README.md
            </span>
            <span className="truncate" style={{ color: theme.yellow }}>
              compose.yaml
            </span>
            <span className="truncate" style={{ color: theme.green }}>
              env.sh
            </span>
          </div>

          {/* Row 3: Clean status row without middot clutter */}
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-0.5 whitespace-nowrap">
            <span style={{ color: theme.brightGreen }}>OK 200</span>
            <span style={{ color: theme.yellow }}>WARN lag</span>
            <span style={{ color: theme.red }}>ERR 504</span>
          </div>

          {/* Row 4: Active prompt + selection highlight + cursor */}
          <div className="mt-2 whitespace-nowrap overflow-hidden">
            <span style={{ color: theme.cyan }}>aether@prod</span>
            <span style={{ color: theme.brightBlack }}>:</span>
            <span style={{ color: theme.blue }}>~</span>
            <span style={{ color: theme.brightBlack }}>$ </span>
            <span>git </span>
            <span
              className="px-1 rounded-[3px]"
              style={{ background: theme.selectionBackground }}
            >
              main
            </span>
            <span
              className="inline-block ml-0.5"
              style={{
                width: terminal.cursorStyle === "bar" ? 2 : 8,
                height: terminal.cursorStyle === "underline" ? 2 : "1.05em",
                background: theme.cursor,
                verticalAlign:
                  terminal.cursorStyle === "underline" ? "bottom" : "-0.15em",
              }}
            />
          </div>
        </div>

        {/* Hairline specimen footer: glyph/ligature sample + compact 16-color legend */}
        <div
          className="px-4 py-2 @md:px-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
          style={{
            borderTop: "1px solid rgba(128, 128, 128, 0.16)",
            color: theme.foreground,
          }}
        >
          <span
            className="text-[11px] whitespace-nowrap opacity-65"
            style={{
              fontFamily: buildTerminalFontStack(terminal.fontFamily),
              fontVariantLigatures: "contextual",
              letterSpacing: `${terminal.letterSpacing}px`,
            }}
          >
            0O 1lI &nbsp;=&gt; !=
          </span>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-[3px]">
              {normalSwatches.map((hex, i) => (
                <span
                  key={`n-${i}`}
                  className="w-2.5 h-1.5 rounded-[2px]"
                  style={{
                    background: hex,
                    boxShadow: "inset 0 0 0 1px rgba(128, 128, 128, 0.24)",
                  }}
                />
              ))}
            </div>
            <div className="flex items-center gap-[3px]">
              {brightSwatches.map((hex, i) => (
                <span
                  key={`b-${i}`}
                  className="w-2.5 h-1.5 rounded-[2px]"
                  style={{
                    background: hex,
                    boxShadow: "inset 0 0 0 1px rgba(128, 128, 128, 0.24)",
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
