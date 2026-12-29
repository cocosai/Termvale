import React, { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { registerEscapeHandler } from "../../utils/overlayStack";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: number | string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 520,
  children,
  footer,
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prevFocus =
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const unregister = registerEscapeHandler(() => onCloseRef.current());

    // Move focus into the dialog if no descendant auto-focused, preventing keystrokes from leaking to xterm behind the modal.
    const raf = requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      if (dialog && !dialog.contains(document.activeElement)) {
        dialog.focus({ preventScroll: true });
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);
      if (focusable.length === 0) {
        e.preventDefault();
        dialog.focus({ preventScroll: true });
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!active || active === first || !dialog.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !dialog.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown, true);
      unregister();
      if (prevFocus && typeof prevFocus.focus === "function" && prevFocus.isConnected) {
        prevFocus.focus();
      }
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="aether-modal-backdrop fixed z-50 flex items-center justify-center p-2.5 sm:p-4"
      style={{ background: "var(--bg-overlay)" }}
      onSubmit={(e) => e.stopPropagation()}
      onReset={(e) => e.stopPropagation()}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="surface-elevated animate-enter w-full min-h-0 overflow-hidden flex flex-col outline-none"
        style={{
          maxWidth,
          maxHeight: "calc(var(--app-viewport-height, 100vh) - 24px)",
        }}
      >
        <div
          className="flex items-center justify-between gap-3 px-5 py-3.5"
          style={{ borderBottom: "1px solid var(--border-subtle)" }}
        >
          <div className="min-w-0">
            <h3
              id={titleId}
              className="text-[15px] font-semibold tracking-tight leading-snug truncate"
              style={{ color: "var(--text-primary)" }}
            >
              {title}
            </h3>
            {subtitle && (
              <p
                className="text-[12px] mt-0.5 truncate"
                style={{ color: "var(--text-muted)" }}
              >
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost w-7 h-7 p-0 rounded-full shrink-0"
            aria-label="Close"
          >
            <X size={15} />
          </button>
        </div>

        <div className="px-4 sm:px-5 py-4 overflow-y-auto overscroll-contain min-h-0 flex-1">
          {children}
        </div>

        {footer && (
          <div
            className="px-4 sm:px-5 py-3 flex items-center justify-end gap-2"
            style={{
              borderTop: "1px solid var(--border-subtle)",
              background: "var(--bg-surface-hover)",
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};
