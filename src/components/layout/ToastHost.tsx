import React from "react";
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from "lucide-react";
import { useAppStore } from "../../store/useAppStore";

export const ToastHost: React.FC = () => {
  const toasts = useAppStore((s) => s.toasts);
  const dismissToast = useAppStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed z-[60] flex flex-col gap-2 max-w-sm pointer-events-none"
      style={{
        bottom: "calc(var(--stage-bottom, 0px) + 14px)",
        right: "calc(var(--stage-right, 0px) + 14px)",
      }}
    >
      {toasts.map((toast) => {
        const iconColor =
          toast.kind === "success"
            ? "var(--status-success)"
            : toast.kind === "error"
              ? "var(--status-danger)"
              : toast.kind === "warning"
                ? "var(--status-warning)"
                : "var(--status-info)";

        const Icon =
          toast.kind === "success"
            ? CheckCircle2
            : toast.kind === "error"
              ? AlertCircle
              : toast.kind === "warning"
                ? TriangleAlert
                : Info;

        return (
          <div
            key={toast.id}
            className="surface-elevated animate-enter pointer-events-auto flex items-center gap-2.5 px-3.5 py-2.5 text-[13px]"
          >
            <Icon size={15} style={{ color: iconColor }} className="shrink-0" />
            <span className="flex-1 leading-snug" style={{ color: "var(--text-primary)" }}>
              {toast.message}
            </span>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="btn-ghost p-1 rounded"
            >
              <X size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
};
