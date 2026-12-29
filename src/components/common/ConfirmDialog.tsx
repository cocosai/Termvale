import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, HelpCircle, Trash2 } from "lucide-react";
import { create } from "zustand";
import { getDictionary } from "../../i18n";
import { useAppStore } from "../../store/useAppStore";
import { registerEscapeHandler } from "../../utils/overlayStack";

export interface ConfirmOptions {
  title?: string;
  message: string;
  /** Optional explicit subject pill (e.g. filename, host name, or key name) displayed above the message. */
  highlightTarget?: string;
  /** Explicit visual variant so process termination never gets misclassified as file deletion. */
  variant?: "default" | "danger" | "delete";
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface ConfirmStoreState {
  current: (ConfirmOptions & { resolve: (ok: boolean) => void }) | null;
  open: (opts: ConfirmOptions) => Promise<boolean>;
  answer: (ok: boolean) => void;
}

const useConfirmStore = create<ConfirmStoreState>((set, get) => ({
  current: null,
  open: (opts) =>
    new Promise<boolean>((resolve) => {
      const prev = get().current;
      if (prev) prev.resolve(false);
      set({ current: { ...opts, resolve } });
    }),
  answer: (ok) => {
    const cur = get().current;
    if (cur) {
      set({ current: null });
      cur.resolve(ok);
    }
  },
}));

/** Opens a bespoke macOS Tahoe / iOS 26 centered Liquid Glass alert dialog. */
export function requestConfirm(opts: ConfirmOptions): Promise<boolean> {
  return useConfirmStore.getState().open(opts);
}

export const ConfirmDialogHost: React.FC = () => {
  const current = useConfirmStore((s) => s.current);
  const answer = useConfirmStore((s) => s.answer);
  const locale = useAppStore((s) => s.settings.locale);
  const t = getDictionary(locale);

  useEffect(() => {
    if (!current) return;
    return registerEscapeHandler(() => answer(false));
  }, [current, answer]);

  if (!current || typeof document === "undefined") return null;

  const isZh = locale === "zh-CN";
  const isDelete = current.variant === "delete";
  const isDanger = Boolean(current.danger || current.variant === "danger" || isDelete);
  const titleText =
    current.title && current.title !== t.common.delete
      ? current.title
      : isDelete
        ? isZh
          ? "确认永久删除？"
          : "Delete Permanently?"
        : isDanger
          ? isZh
            ? "确认执行此操作？"
            : "Confirm Action?"
          : isZh
            ? "操作确认"
            : "Confirm";

  const Icon = isDelete ? Trash2 : isDanger ? AlertTriangle : HelpCircle;

  return createPortal(
    <div
      className="aether-modal-backdrop fixed z-[70] flex items-center justify-center p-4"
      style={{
        background: "var(--bg-overlay)",
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) answer(false);
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        className="surface-elevated animate-enter w-full max-w-[336px] min-h-0 max-h-full overflow-y-auto overscroll-contain rounded-[24px] px-6 pt-6 pb-5 text-center"
        style={{ maxHeight: "calc(var(--app-viewport-height, 100vh) - 20px)" }}
      >
        {/* Symmetrical Centered Icon Badge */}
        <div
          className="w-12 h-12 mx-auto rounded-[15px] flex items-center justify-center mb-3.5"
          style={
            isDanger
              ? {
                  background: "var(--status-danger-soft)",
                  color: "var(--status-danger)",
                  border: "1px solid rgba(244, 63, 94, 0.24)",
                  boxShadow: "0 8px 20px -8px rgba(244, 63, 94, 0.45)",
                }
              : {
                  background: "var(--accent-soft)",
                  color: "var(--accent)",
                  border: "1px solid var(--accent-border)",
                }
          }
        >
          <Icon size={21} strokeWidth={1.9} />
        </div>

        {/* Crisp Centered Title */}
        <h3
          className="text-[15.5px] font-semibold tracking-tight leading-snug"
          style={{ color: "var(--text-primary)" }}
        >
          {titleText}
        </h3>

        {/* Optional Explicit Target Pill + Full Preserved Multiline Description */}
        {current.highlightTarget ? (
          <div className="mt-2.5 flex flex-col items-center gap-2">
            <div
              className="max-w-full px-3 py-1 rounded-[10px] font-mono text-[12.5px] font-medium truncate"
              style={{
                background: "var(--bg-input)",
                color: "var(--text-primary)",
                border: "1px solid var(--border-subtle)",
              }}
              title={current.highlightTarget}
            >
              {current.highlightTarget}
            </div>
            <p
              className="text-[12.5px] leading-relaxed whitespace-pre-line break-words"
              style={{ color: "var(--text-muted)" }}
            >
              {current.message}
            </p>
          </div>
        ) : (
          <p
            className="mt-2 text-[13px] leading-relaxed whitespace-pre-line break-words"
            style={{ color: "var(--text-secondary)" }}
          >
            {current.message}
          </p>
        )}

        {/* Symmetrical 50/50 Tactile Pill Action Buttons */}
        <div className="grid grid-cols-2 gap-2.5 mt-5">
          <button
            type="button"
            autoFocus={isDanger}
            onClick={() => answer(false)}
            className="btn-subtle h-[36px] rounded-[12px] text-[13px] font-medium"
          >
            {current.cancelLabel ?? t.common.cancel}
          </button>
          <button
            type="button"
            autoFocus={!isDanger}
            onClick={() => answer(true)}
            className={`h-[36px] rounded-[12px] text-[13px] font-medium ${
              isDanger ? "btn-danger-solid" : "btn-primary"
            }`}
          >
            {current.confirmLabel ?? t.common.confirm}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
