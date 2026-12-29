import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  Copy,
  FolderSync,
  Keyboard,
  Palette,
  Search,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { getDictionary } from "../../i18n";
import { getHelpSections } from "../../i18n/helpContent";
import { useAppStore } from "../../store/useAppStore";

const SECTION_ICONS: Record<string, React.ComponentType<{ size?: number }>> = {
  quickstart: Zap,
  shortcuts: Keyboard,
  sftp: FolderSync,
  security: ShieldCheck,
  diy: Palette,
};

export const HelpView: React.FC = () => {
  const locale = useAppStore((s) => s.settings.locale);
  const t = getDictionary(locale);
  const sections = useMemo(() => getHelpSections(locale), [locale]);

  const [activeId, setActiveId] = useState<string>("quickstart");
  const [query, setQuery] = useState("");
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const filteredSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sections;
    return sections.filter(
      (sec) =>
        sec.title.toLowerCase().includes(q) ||
        sec.summary.toLowerCase().includes(q) ||
        sec.blocks.some(
          (b) =>
            b.heading.toLowerCase().includes(q) ||
            b.body.toLowerCase().includes(q) ||
            b.bullets?.some((item) => item.toLowerCase().includes(q)) ||
            b.code?.toLowerCase().includes(q),
        ),
    );
  }, [sections, query]);

  const current =
    filteredSections.find((s) => s.id === activeId) ?? filteredSections[0] ?? null;

  const handleCopy = async (text: string) => {
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopiedCode(text);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(
      () => setCopiedCode((cur) => (cur === text ? null : cur)),
      1600,
    );
  };

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Compact Header */}
      <div className="px-4 @md:px-6 pt-4 pb-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <BookOpen size={18} style={{ color: "var(--accent)" }} className="shrink-0" />
          <h1 className="text-[18px] @md:text-[20px] font-semibold tracking-tight truncate">
            {t.help.title}
          </h1>
        </div>

        <div className="relative w-full sm:w-64">
          <span
            className="aether-input-icon left-3 text-[var(--text-muted)]"
            aria-hidden="true"
          >
            <Search size={14} />
          </span>
          <input
            className="aether-input pl-9"
            placeholder={t.help.searchPlaceholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Chapter Navigation Pills (Responsive horizontal scroll on compact, vertical TOC on wide) */}
      <div className="mobile-dock-safe flex-1 min-h-0 flex flex-col @3xl:flex-row gap-4 px-4 @md:px-6 pb-20 md:pb-6 overflow-hidden">
        <div className="flex @3xl:flex-col gap-1.5 overflow-x-auto @3xl:overflow-y-auto @3xl:w-52 shrink-0 pb-1 @3xl:pb-0">
          {filteredSections.map((sec) => {
            const Icon = SECTION_ICONS[sec.id] ?? BookOpen;
            const active = current?.id === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveId(sec.id)}
                className="flex items-center gap-2 px-3 py-2 rounded-[9px] text-[12.5px] font-medium whitespace-nowrap @3xl:whitespace-normal text-left cursor-pointer shrink-0 transition-all"
                style={{
                  background: active ? "var(--accent-soft)" : "var(--bg-surface-hover)",
                  color: active ? "var(--accent)" : "var(--text-secondary)",
                  border: `1px solid ${active ? "var(--accent-border)" : "transparent"}`,
                }}
              >
                <Icon size={14} />
                <span>{sec.title}</span>
              </button>
            );
          })}
        </div>

        {/* Documentation Article */}
        <div className="flex-1 min-w-0 overflow-y-auto pr-0.5">
          {!current ? (
            <div className="surface-card p-8 text-center text-[13px]" style={{ color: "var(--text-muted)" }}>
              {t.common.empty}
            </div>
          ) : (
            <div className="space-y-4 max-w-3xl">
              <div className="surface-card p-5">
                <h2 className="text-[16px] font-semibold tracking-tight">
                  {current.title}
                </h2>
                <p className="text-[13px] mt-1" style={{ color: "var(--text-secondary)" }}>
                  {current.summary}
                </p>
              </div>

              {current.blocks.map((block, idx) => (
                <div key={idx} className="surface-card p-5 space-y-3 selectable">
                  <h3 className="text-[14px] font-semibold">{block.heading}</h3>
                  <p
                    className="text-[13px] leading-relaxed"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {block.body}
                  </p>

                  {block.bullets && (
                    <ul className="space-y-1.5 pl-4 list-disc text-[12.5px] leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                      {block.bullets.map((line, i) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  )}

                  {block.code && (
                    <div
                      className="relative rounded-lg p-3 font-mono text-[12px] overflow-x-auto"
                      style={{
                        background: "var(--bg-input)",
                        border: "1px solid var(--border-subtle)",
                        color: "var(--text-primary)",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => void handleCopy(block.code!)}
                        className="btn-ghost p-1.5 rounded absolute top-2 right-2"
                        title={t.common.copy}
                      >
                        {copiedCode === block.code ? (
                          <Check size={13} style={{ color: "var(--status-success)" }} />
                        ) : (
                          <Copy size={13} />
                        )}
                      </button>
                      <pre className="m-0 pr-8 whitespace-pre">{block.code}</pre>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
