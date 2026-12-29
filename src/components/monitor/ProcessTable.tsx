import React, { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Search, Skull, XOctagon } from "lucide-react";
import { formatMessage, getDictionary } from "../../i18n";
import { useAppStore } from "../../store/useAppStore";
import type { ProcessInfo } from "../../types/api";
import { formatRssKb } from "../../utils/formatters";
import { requestConfirm } from "../common/ConfirmDialog";

type SortKey = "cpuPercent" | "memPercent" | "rssKb" | "pid";

interface ProcessTableProps {
  processes: ProcessInfo[];
  compact?: boolean;
  /** When true, omits outer `.surface-card` shell for seamless embedding inside ServiceWorkbench */
  frameless?: boolean;
  onKill: (pid: number, command: string, force: boolean) => void;
}

const SortIcon: React.FC<{ active: boolean; desc: boolean }> = ({
  active,
  desc,
}) =>
  active ? (
    desc ? (
      <ArrowDown size={11} className="inline ml-0.5" />
    ) : (
      <ArrowUp size={11} className="inline ml-0.5" />
    )
  ) : null;

export const ProcessTable: React.FC<ProcessTableProps> = ({
  processes,
  compact = false,
  frameless = false,
  onKill,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const t = getDictionary(locale);

  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("cpuPercent");
  const [desc, setDesc] = useState(true);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setDesc((v) => !v);
    } else {
      setSortKey(key);
      setDesc(key !== "pid");
    }
  };

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? processes.filter(
          (p) =>
            String(p.pid).includes(q) ||
            p.user.toLowerCase().includes(q) ||
            p.command.toLowerCase().includes(q),
        )
      : processes;

    return [...filtered].sort((a, b) => {
      const diff = a[sortKey] - b[sortKey];
      return desc ? -diff : diff;
    });
  }, [processes, query, sortKey, desc]);

  return (
    <div
      className={`${
        frameless ? "h-full" : "surface-card h-full"
      } flex flex-col min-h-0 overflow-hidden`}
    >
      <div
        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0"
        style={{ borderBottom: "1px solid var(--border-subtle)" }}
      >
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-semibold">{t.monitor.processes}</span>
          <span
            className="text-[11px] font-mono px-2 py-0.5 rounded-full"
            style={{
              background: "var(--bg-surface-active)",
              color: "var(--text-secondary)",
            }}
          >
            {rows.length}
          </span>
        </div>

        <div className="relative w-44 sm:w-56">
          <span
            className="aether-input-icon left-2.5 text-[var(--text-muted)]"
            aria-hidden="true"
          >
            <Search size={13} />
          </span>
          <input
            className="aether-input py-1 pl-8 pr-2.5 text-[12px]"
            placeholder={t.monitor.searchProc}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Table Header */}
      <div
        className="px-3.5 py-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider shrink-0"
        style={{
          color: "var(--text-muted)",
          borderBottom: "1px solid var(--border-subtle)",
          background: "var(--bg-surface-hover)",
        }}
      >
        <button
          type="button"
          onClick={() => toggleSort("pid")}
          className="w-14 text-left cursor-pointer shrink-0"
        >
          {t.monitor.pid}
          <SortIcon active={sortKey === "pid"} desc={desc} />
        </button>
        {!compact && (
          <span className="w-20 truncate shrink-0 hidden @md:inline">
            {t.monitor.user}
          </span>
        )}
        <button
          type="button"
          onClick={() => toggleSort("cpuPercent")}
          className="w-16 text-right cursor-pointer shrink-0"
        >
          CPU%
          <SortIcon active={sortKey === "cpuPercent"} desc={desc} />
        </button>
        <button
          type="button"
          onClick={() => toggleSort("memPercent")}
          className="w-16 text-right cursor-pointer shrink-0"
        >
          MEM%
          <SortIcon active={sortKey === "memPercent"} desc={desc} />
        </button>
        {!compact && (
          <button
            type="button"
            onClick={() => toggleSort("rssKb")}
            className="w-16 text-right cursor-pointer shrink-0 hidden @lg:inline"
          >
            {t.monitor.rss}
            <SortIcon active={sortKey === "rssKb"} desc={desc} />
          </button>
        )}
        <span className="flex-1 min-w-0 truncate">{t.monitor.command}</span>
        <span className="w-16 text-right shrink-0">{t.monitor.action}</span>
      </div>

      {/* Process Rows */}
      <div className="flex-1 min-h-0 overflow-y-auto text-[12px]">
        {rows.length === 0 ? (
          <div
            className="py-10 text-center text-[12.5px]"
            style={{ color: "var(--text-muted)" }}
          >
            {t.common.empty}
          </div>
        ) : (
          rows.map((proc, idx) => (
            <div
              key={proc.pid}
              className="group px-3.5 py-2 flex items-center gap-2 hover:bg-[var(--bg-surface-hover)] transition-colors"
              style={{
                borderTop: idx > 0 ? "1px solid var(--border-subtle)" : undefined,
              }}
            >
              <span
                className="w-14 font-mono text-[11.5px] shrink-0"
                style={{ color: "var(--text-muted)" }}
              >
                {proc.pid}
              </span>
              {!compact && (
                <span
                  className="w-20 truncate text-[11.5px] shrink-0 hidden @md:inline"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {proc.user}
                </span>
              )}
              <span
                className="w-16 text-right font-mono font-medium shrink-0"
                style={{
                  color:
                    proc.cpuPercent >= 50
                      ? "var(--status-danger)"
                      : proc.cpuPercent >= 15
                        ? "var(--status-warning)"
                        : "var(--text-primary)",
                }}
              >
                {proc.cpuPercent.toFixed(1)}%
              </span>
              <span
                className="w-16 text-right font-mono shrink-0"
                style={{
                  color:
                    proc.memPercent >= 30
                      ? "var(--status-warning)"
                      : "var(--text-secondary)",
                }}
              >
                {proc.memPercent.toFixed(1)}%
              </span>
              {!compact && (
                <span
                  className="w-16 text-right font-mono text-[11.5px] shrink-0 hidden @lg:inline"
                  style={{ color: "var(--text-muted)" }}
                >
                  {formatRssKb(proc.rssKb)}
                </span>
              )}
              <span
                className="flex-1 min-w-0 font-mono text-[11.5px] truncate selectable"
                style={{ color: "var(--text-primary)" }}
                title={proc.command}
              >
                {proc.command}
              </span>
              <div className="w-16 flex items-center justify-end gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const msg = formatMessage(t.monitor.killConfirm, {
                      pid: proc.pid,
                      cmd: proc.command.slice(0, 40),
                    });
                    void requestConfirm({
                      title: t.monitor.terminate,
                      message: msg,
                      confirmLabel: t.monitor.terminate,
                      variant: "danger",
                      danger: true,
                    }).then((ok) => {
                      if (ok) onKill(proc.pid, proc.command, false);
                    });
                  }}
                  className="btn-ghost p-1 rounded hover:text-amber-400"
                  title={t.monitor.terminate}
                >
                  <XOctagon size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const msg = formatMessage(t.monitor.forceKillConfirm, {
                      pid: proc.pid,
                      cmd: proc.command.slice(0, 40),
                    });
                    void requestConfirm({
                      title: t.monitor.forceKill,
                      message: msg,
                      confirmLabel: t.monitor.forceKill,
                      variant: "danger",
                      danger: true,
                    }).then((ok) => {
                      if (ok) onKill(proc.pid, proc.command, true);
                    });
                  }}
                  className="btn-ghost p-1 rounded hover:text-rose-400"
                  title={t.monitor.forceKill}
                >
                  <Skull size={13} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
