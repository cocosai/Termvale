import React, { useEffect, useRef, useState } from "react";
import { Download, RefreshCw, Search, Trash2 } from "lucide-react";
import { getDictionary } from "../../i18n";
import { dialogBridge, hasAndroidDocumentBridge, isTauriRuntime } from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import { useLogStore } from "../../store/useLogStore";
import type { LogCategory, LogLevel } from "../../types/api";
import { requestConfirm } from "../common/ConfirmDialog";
import { GlassCheckbox, GlassSelect } from "../common/GlassControls";

const DEFAULT_VISIBLE_LOGS = 250;

const LEVELS: (LogLevel | "all")[] = ["all", "info", "warn", "error", "debug"];
const CATEGORIES: (LogCategory | "all")[] = [
  "all",
  "ssh",
  "sftp",
  "keys",
  "hosts",
  "system",
];

function levelStyle(level: LogLevel): { bg: string; fg: string } {
  switch (level) {
    case "error":
      return { bg: "var(--status-danger-soft)", fg: "var(--status-danger)" };
    case "warn":
      return { bg: "var(--status-warning-soft)", fg: "var(--status-warning)" };
    case "debug":
      return { bg: "var(--bg-surface-active)", fg: "var(--text-muted)" };
    default:
      return { bg: "var(--status-info-soft)", fg: "var(--status-info)" };
  }
}

export const LogsView: React.FC = () => {
  const locale = useAppStore((s) => s.settings.locale);
  const pushToast = useAppStore((s) => s.pushToast);

  const logs = useLogStore((s) => s.logs);
  const loading = useLogStore((s) => s.loading);
  const levelFilter = useLogStore((s) => s.levelFilter);
  const categoryFilter = useLogStore((s) => s.categoryFilter);
  const searchQuery = useLogStore((s) => s.searchQuery);
  const autoScroll = useLogStore((s) => s.autoScroll);
  const loadLogs = useLogStore((s) => s.loadLogs);
  const clearLogs = useLogStore((s) => s.clearLogs);
  const exportLogs = useLogStore((s) => s.exportLogs);
  const setLevelFilter = useLogStore((s) => s.setLevelFilter);
  const setCategoryFilter = useLogStore((s) => s.setCategoryFilter);
  const setSearchQuery = useLogStore((s) => s.setSearchQuery);
  const setAutoScroll = useLogStore((s) => s.setAutoScroll);

  const t = getDictionary(locale);
  const isZh = locale === "zh-CN";
  const listRef = useRef<HTMLDivElement | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(DEFAULT_VISIBLE_LOGS);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    setVisibleLimit(DEFAULT_VISIBLE_LOGS);
  }, [levelFilter, categoryFilter, searchQuery]);

  useEffect(() => {
    if (autoScroll && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [logs, autoScroll]);

  const handleExport = async (format: "json" | "text") => {
    const ext = format === "json" ? "json" : "log";
    try {
      if (hasAndroidDocumentBridge() || !isTauriRuntime()) {
        const content =
          format === "json"
            ? `${JSON.stringify(logs, null, 2)}\n`
            : `${logs
                .map(
                  (l) =>
                    `[${l.timestamp}] [${l.level.toUpperCase()}] [${l.category}] ${l.message}`,
                )
                .join("\n")}\n`;
        const status = await dialogBridge.saveTextDocument(
          `termvale-logs.${ext}`,
          content,
          { extension: ext, mimeType: format === "json" ? "application/json" : "text/plain" },
        );
        if (status === "saved") pushToast("success", t.logs.exported);
        return;
      }
      const target = await dialogBridge.pickSavePath(`termvale-logs.${ext}`, ext);
      if (!target) return;
      await exportLogs(target, format);
      pushToast("success", t.logs.exported);
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const handleClear = async () => {
    const ok = await requestConfirm({
      title: t.common.clear,
      message: isZh
        ? "确认清空全部本地运行日志记录？此操作不可恢复。"
        : "Clear all local activity logs? This action cannot be undone.",
      confirmLabel: t.common.clear,
      danger: true,
    });
    if (!ok) return;
    try {
      await clearLogs();
      pushToast("info", t.logs.cleared);
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const hiddenCount = Math.max(0, logs.length - visibleLimit);
  const visibleLogs = hiddenCount > 0 ? logs.slice(hiddenCount) : logs;

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="px-4 @md:px-6 pt-4 pb-3 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[18px] @md:text-[20px] font-semibold tracking-tight">
            {t.logs.title}
          </h1>
          <span
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium"
            style={{
              background: "var(--status-success-soft)",
              color: "var(--status-success)",
            }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full animate-pulse"
              style={{ background: "var(--status-success)" }}
            />
            {isZh ? "实时流" : "Live"}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => void loadLogs()}
            className="btn-subtle whitespace-nowrap"
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            <span className="hidden @sm:inline">{t.common.refresh}</span>
          </button>
          <button
            type="button"
            disabled={logs.length === 0}
            onClick={() => void handleExport("text")}
            className="btn-subtle whitespace-nowrap"
          >
            <Download size={13} />
            <span>{t.logs.exportText}</span>
          </button>
          <button
            type="button"
            disabled={logs.length === 0}
            onClick={() => void handleExport("json")}
            className="btn-subtle whitespace-nowrap"
          >
            <Download size={13} />
            <span>{t.logs.exportJson}</span>
          </button>
          <button
            type="button"
            disabled={logs.length === 0}
            onClick={() => void handleClear()}
            className="btn-danger whitespace-nowrap"
          >
            <Trash2 size={13} />
            <span className="hidden @sm:inline">{t.common.clear}</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="px-4 @md:px-6 pb-3 flex flex-wrap items-center gap-2 shrink-0">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <span
            className="aether-input-icon left-3 text-[var(--text-muted)]"
            aria-hidden="true"
          >
            <Search size={14} />
          </span>
          <input
            className="aether-input pl-9"
            placeholder={t.logs.searchPlaceholder}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto max-w-full">
          {LEVELS.map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setLevelFilter(lvl)}
              className="px-2.5 py-1 rounded-md text-[11.5px] font-medium uppercase cursor-pointer transition-colors whitespace-nowrap shrink-0"
              style={{
                background:
                  levelFilter === lvl ? "var(--accent-soft)" : "var(--bg-surface-hover)",
                color: levelFilter === lvl ? "var(--accent)" : "var(--text-secondary)",
                border: `1px solid ${
                  levelFilter === lvl ? "var(--accent-border)" : "transparent"
                }`,
              }}
            >
              {lvl === "all" ? t.logs.allLevels : lvl}
            </button>
          ))}
        </div>

        <GlassSelect
          size="sm"
          className="w-36"
          value={categoryFilter}
          onChange={(val) => setCategoryFilter(val)}
          options={CATEGORIES.map((cat) => ({
            value: cat,
            label: cat === "all" ? t.logs.allCategories : cat.toUpperCase(),
          }))}
          ariaLabel={t.logs.allCategories}
        />

        <div className="ml-auto">
          <GlassCheckbox
            checked={autoScroll}
            onChange={setAutoScroll}
            label={t.logs.autoScroll}
          />
        </div>
      </div>

      {/* Log Stream Table */}
      <div className="mobile-dock-safe flex-1 min-h-0 px-4 @md:px-6 pb-20 md:pb-6">
        <div className="surface-card h-full flex flex-col overflow-hidden">
          <div
            ref={listRef}
            className="flex-1 min-h-0 overflow-y-auto py-1 font-mono text-[12px] selectable"
          >
            {visibleLogs.length === 0 ? (
              <div
                className="py-16 text-center font-sans text-[13px]"
                style={{ color: "var(--text-muted)" }}
              >
                {t.logs.empty}
              </div>
            ) : (
              <>
                {hiddenCount > 0 && (
                  <div className="px-3.5 py-2 text-center">
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((n) => n + 500)}
                      className="btn-subtle py-1 px-3 text-[11.5px] font-sans"
                    >
                      {isZh
                        ? `加载更早日志（还有 ${hiddenCount} 条）`
                        : `Load older entries (${hiddenCount} hidden)`}
                    </button>
                  </div>
                )}
                {visibleLogs.map((entry, idx) => {
                const badge = levelStyle(entry.level);
                const ts = entry.timestamp.replace("T", " ").slice(0, 19);
                return (
                  <div
                    key={entry.id}
                    className="px-3.5 py-2 flex flex-col @md:flex-row @md:items-start gap-1.5 @md:gap-3 hover:bg-[var(--bg-surface-hover)] transition-colors"
                    style={{
                      borderTop:
                        idx > 0 ? "1px solid var(--border-subtle)" : undefined,
                    }}
                  >
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className="text-[11px]"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {ts}
                      </span>
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase"
                        style={{ background: badge.bg, color: badge.fg }}
                      >
                        {entry.level}
                      </span>
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase"
                        style={{
                          background: "var(--bg-surface-active)",
                          color: "var(--text-secondary)",
                        }}
                      >
                        {entry.category}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0 break-words">
                      <div style={{ color: "var(--text-primary)" }}>
                        {entry.message}
                      </div>
                      {entry.details && (
                        <div
                          className="text-[11px] mt-0.5 break-all"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {entry.details}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
