import React from "react";
import { ArrowDownToLine, ArrowUpFromLine, CheckCircle2, X, XCircle } from "lucide-react";
import { formatMessage, getDictionary } from "../../i18n";
import { useAppStore } from "../../store/useAppStore";
import { useSftpStore } from "../../store/useSftpStore";
import { formatBytes } from "../../utils/formatters";

export { formatBytes };

export const TransferQueue: React.FC = () => {
  const locale = useAppStore((s) => s.settings.locale);
  const transfers = useSftpStore((s) => s.transfers);
  const cancelTransfer = useSftpStore((s) => s.cancelTransfer);
  const clearCompleted = useSftpStore((s) => s.clearCompletedTransfers);

  const items = Object.values(transfers).reverse();
  if (items.length === 0) return null;

  const t = getDictionary(locale);
  const isZh = locale === "zh-CN";
  const activeCount = items.filter(
    (item) => item.status === "pending" || item.status === "running",
  ).length;

  return (
    <div className="shrink-0 px-4 @md:px-6 pb-3">
      <div className="surface-card flex flex-col overflow-hidden">
        <div
          className="px-3.5 py-2 flex items-center justify-between shrink-0"
          style={{ borderBottom: "1px solid var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2 text-[12px] font-semibold">
            <span>{t.sftp.transfers}</span>
            {activeCount > 0 && (
              <span
                className="px-2 py-0.5 rounded-full text-[11px] font-medium"
                style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
              >
                {formatMessage(t.sftp.activeTransfers, { count: activeCount })}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={clearCompleted}
            className="btn-ghost py-0.5 px-2 text-[11.5px]"
          >
            {t.sftp.clearDone}
          </button>
        </div>

        <div className="max-h-[min(10rem,17dvh)] overflow-y-auto">
          {items.map((tr, idx) => {
            const pct =
              tr.totalBytes > 0
                ? Math.min(100, Math.round((tr.transferredBytes / tr.totalBytes) * 100))
                : tr.status === "completed"
                  ? 100
                  : 0;

            const isActive = tr.status === "running" || tr.status === "pending";
            const statusText =
              tr.status === "completed"
                ? isZh
                  ? "已完成"
                  : "Done"
                : tr.status === "failed"
                  ? isZh
                    ? "失败"
                    : "Failed"
                  : tr.status === "cancelled"
                    ? isZh
                      ? "已取消"
                      : "Cancelled"
                    : `${pct}%`;

            return (
              <div
                key={tr.transferId}
                className="flex items-center gap-3 px-3.5 py-2.5 text-[12px] hover:bg-[var(--bg-surface-hover)] transition-colors"
                style={{
                  borderTop: idx > 0 ? "1px solid var(--border-subtle)" : undefined,
                }}
              >
                <span
                  className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0"
                  style={{
                    background:
                      tr.direction === "upload"
                        ? "var(--accent-soft)"
                        : "var(--status-info-soft)",
                    color:
                      tr.direction === "upload"
                        ? "var(--accent)"
                        : "var(--status-info)",
                  }}
                >
                  {tr.direction === "upload" ? (
                    <ArrowUpFromLine size={13} />
                  ) : (
                    <ArrowDownToLine size={13} />
                  )}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium" title={tr.remotePath}>
                      {tr.fileName}
                    </span>
                    <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono">
                      <span style={{ color: "var(--text-muted)" }}>
                        {tr.totalBytes > 0
                          ? `${formatBytes(tr.transferredBytes)} / ${formatBytes(tr.totalBytes)}`
                          : tr.status === "pending"
                            ? isZh
                              ? "准备中..."
                              : "Preparing..."
                            : formatBytes(tr.transferredBytes)}
                        {tr.status === "running" && tr.speedBytesPerSec > 0
                          ? ` · ${formatBytes(tr.speedBytesPerSec)}/s`
                          : ""}
                      </span>
                      <span
                        className="font-semibold min-w-[36px] text-right"
                        style={{
                          color:
                            tr.status === "completed"
                              ? "var(--status-success)"
                              : tr.status === "failed" || tr.status === "cancelled"
                                ? "var(--status-danger)"
                                : "var(--accent)",
                        }}
                      >
                        {statusText}
                      </span>
                    </div>
                  </div>
                  <div
                    className="mt-1.5 h-1.5 rounded-full overflow-hidden"
                    style={{ background: "var(--control-track-bg)" }}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-150 ${
                        tr.status === "pending" ? "w-1/4 animate-pulse" : ""
                      }`}
                      style={{
                        width: tr.status === "pending" ? undefined : `${pct}%`,
                        background:
                          tr.status === "failed" || tr.status === "cancelled"
                            ? "var(--status-danger)"
                            : tr.status === "completed"
                              ? "var(--status-success)"
                              : "linear-gradient(90deg, color-mix(in srgb, var(--accent) 82%, #38bdf8), var(--accent))",
                      }}
                    />
                  </div>
                  {tr.error && tr.status === "failed" && (
                    <div
                      className="text-[11px] mt-1 truncate"
                      style={{ color: "var(--status-danger)" }}
                      title={tr.error}
                    >
                      {tr.error}
                    </div>
                  )}
                </div>

                {isActive ? (
                  <button
                    type="button"
                    onClick={() => void cancelTransfer(tr.transferId)}
                    className="btn-ghost p-1 rounded shrink-0"
                    title={t.common.cancel}
                  >
                    <X size={13} />
                  </button>
                ) : tr.status === "completed" ? (
                  <CheckCircle2
                    size={15}
                    className="shrink-0"
                    style={{ color: "var(--status-success)" }}
                  />
                ) : (
                  <XCircle
                    size={15}
                    className="shrink-0"
                    style={{ color: "var(--status-danger)" }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
