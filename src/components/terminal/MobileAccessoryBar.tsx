import React from "react";
import { ClipboardPaste, Copy } from "lucide-react";

interface MobileAccessoryBarProps {
  isZh: boolean;
  onSendBytes: (bytes: Uint8Array) => void;
  onCopy: () => void;
  onPaste: () => void;
}

interface KeyDef {
  id: string;
  label: string;
  ariaLabel: string;
  bytes: Uint8Array;
  tone?: "control" | "symbol";
}

const enc = new TextEncoder();

const SPECIAL_KEYS: KeyDef[] = [
  { id: "tab", label: "Tab", ariaLabel: "Tab", bytes: enc.encode("\t") },
  { id: "esc", label: "Esc", ariaLabel: "Escape", bytes: enc.encode("\x1b") },
  { id: "up", label: "↑", ariaLabel: "Up Arrow", bytes: enc.encode("\x1b[A") },
  { id: "down", label: "↓", ariaLabel: "Down Arrow", bytes: enc.encode("\x1b[B") },
  { id: "left", label: "←", ariaLabel: "Left Arrow", bytes: enc.encode("\x1b[D") },
  { id: "right", label: "→", ariaLabel: "Right Arrow", bytes: enc.encode("\x1b[C") },
  { id: "home", label: "Home", ariaLabel: "Home", bytes: enc.encode("\x1b[H") },
  { id: "end", label: "End", ariaLabel: "End", bytes: enc.encode("\x1b[F") },
];

const ONE_TAP_CTRL_KEYS: KeyDef[] = [
  { id: "ctrl-c", label: "^C", ariaLabel: "Ctrl+C", bytes: new Uint8Array([3]), tone: "control" },
  { id: "ctrl-d", label: "^D", ariaLabel: "Ctrl+D", bytes: new Uint8Array([4]), tone: "control" },
  { id: "ctrl-l", label: "^L", ariaLabel: "Ctrl+L", bytes: new Uint8Array([12]), tone: "control" },
  { id: "ctrl-r", label: "^R", ariaLabel: "Ctrl+R", bytes: new Uint8Array([18]), tone: "control" },
  { id: "ctrl-z", label: "^Z", ariaLabel: "Ctrl+Z", bytes: new Uint8Array([26]), tone: "control" },
];

const SHELL_SYMBOLS: KeyDef[] = [
  "|",
  "/",
  "~",
  "-",
  "_",
  "\\",
  "`",
  "[",
  "]",
  ">",
  "$",
].map((ch) => ({
  id: `sym-${ch}`,
  label: ch,
  ariaLabel: ch,
  bytes: enc.encode(ch),
  tone: "symbol",
}));

const Divider: React.FC = () => (
  <span
    aria-hidden="true"
    className="w-px h-5 shrink-0 mx-0.5"
    style={{ background: "var(--border-subtle)" }}
  />
);

/**
 * Single-tap mobile terminal accessory bar.
 * Zero sticky multi-key modifier linkage: clipboard Copy/Paste, missing terminal keys
 * (Tab/Esc/Arrows/Home/End), direct Ctrl actions, and shell symbols are all one tap.
 */
export const MobileAccessoryBar: React.FC<MobileAccessoryBarProps> = ({
  isZh,
  onSendBytes,
  onCopy,
  onPaste,
}) => {
  const renderKey = (k: KeyDef) => (
    <button
      key={k.id}
      type="button"
      aria-label={k.ariaLabel}
      title={k.ariaLabel}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onSendBytes(k.bytes)}
      className="touch-manipulation select-none h-9 min-w-[36px] px-2.5 rounded-[8px] text-[12px] font-mono font-medium shrink-0 cursor-pointer transition-transform active:scale-95 active:bg-[var(--bg-surface-active)]"
      style={{
        background:
          k.tone === "control"
            ? "var(--bg-input)"
            : "var(--bg-surface-hover)",
        color: "var(--text-primary)",
        border: `1px solid ${
          k.tone === "control"
            ? "var(--border-default)"
            : "var(--border-subtle)"
        }`,
      }}
    >
      {k.label}
    </button>
  );

  return (
    <div
      className="no-scrollbar flex items-center gap-1.5 px-2.5 py-1.5 overflow-x-auto shrink-0"
      style={{
        background: "var(--bg-sidebar)",
        borderTop: "1px solid var(--border-subtle)",
        paddingBottom: "max(0.375rem, env(safe-area-inset-bottom, 0px))",
      }}
    >
      {/* One-tap Clipboard Actions */}
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onCopy}
        className="touch-manipulation select-none inline-flex items-center gap-1 h-9 px-2.5 rounded-[8px] text-[12px] font-medium shrink-0 cursor-pointer transition-transform active:scale-95 active:bg-[var(--bg-surface-active)]"
        style={{
          background: "var(--bg-surface-solid)",
          color: "var(--text-primary)",
          border: "1px solid var(--border-default)",
        }}
        title={isZh ? "复制选中文字" : "Copy selection"}
      >
        <Copy size={13} />
        <span>{isZh ? "复制" : "Copy"}</span>
      </button>

      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onPaste}
        className="touch-manipulation select-none inline-flex items-center gap-1 h-9 px-2.5 rounded-[8px] text-[12px] font-medium shrink-0 cursor-pointer transition-transform active:scale-95"
        style={{
          background: "var(--accent-soft)",
          color: "var(--text-primary)",
          border: "1px solid var(--accent-border)",
        }}
        title={isZh ? "粘贴剪贴板最新内容" : "Paste latest clipboard"}
      >
        <ClipboardPaste size={13} style={{ color: "var(--accent)" }} />
        <span>{isZh ? "粘贴" : "Paste"}</span>
      </button>

      <Divider />

      {/* Special keys missing from mobile soft keyboards */}
      {SPECIAL_KEYS.map(renderKey)}

      <Divider />

      {/* One-tap Ctrl signals (no sticky modifier chaining) */}
      {ONE_TAP_CTRL_KEYS.map(renderKey)}

      <Divider />

      {/* Common shell punctuation */}
      {SHELL_SYMBOLS.map(renderKey)}
    </div>
  );
};
