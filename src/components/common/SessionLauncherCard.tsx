import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FolderSync,
  KeyRound,
  Laptop,
  LayoutGrid,
  List,
  Lock,
  Play,
  Search,
  X,
  Zap,
} from "lucide-react";
import { useAppStore } from "../../store/useAppStore";
import { useHostStore } from "../../store/useHostStore";
import type { HostProfile } from "../../types/api";
import { detectHostBadges, hostMatchesQuery } from "../../utils/hostBadges";
import {
  formatHostDisplayAddress,
  isHostIpRevealed,
} from "../../utils/hostDisplay";
import { startGuidedConnect } from "../hosts/ConnectFlowModal";
import { OsIconBadge, ProviderBadge } from "./BrandIcons";
import { GlassSelect } from "./GlassControls";
import { HostIpToggle } from "./HostIpToggle";
import { MarqueeText } from "./MarqueeText";

interface SessionLauncherCardProps {
  purpose: "sftp" | "monitor";
  onConnected?: (sessionId: string) => void;
}

type ViewMode = "grid" | "list";
type SortMode = "recent" | "name" | "group" | "newest";
type PageSizeOption = "12" | "18" | "36" | "all";

const ColorTagDot: React.FC<{ color: string; size?: number }> = ({
  color,
  size = 7.5,
}) => {
  const c = color || "#6c72ff";
  return (
    <span
      className="rounded-full shrink-0 inline-block"
      style={{
        width: size,
        height: size,
        background: c,
        boxShadow: `0 0 0 2.5px color-mix(in srgb, ${c} 18%, transparent), inset 0 1px 1px rgba(255,255,255,0.45)`,
      }}
    />
  );
};

/**
 * Full-workspace host picker for SFTP & Monitor (zero nested card-inside-card!):
 * Mirrors HostsView's calm Apple-grade grid/list layout with always-visible search,
 * cloud provider & OS brand logos, group quick-jump pills, marquee overflow names,
 * and pagination designed for effortless navigation across 50–200+ servers.
 */
export const SessionLauncherCard: React.FC<SessionLauncherCardProps> = ({
  purpose,
  onConnected,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const hostIpsVisible = useAppStore((s) => s.hostIpsVisible);
  const hostIpOverrides = useAppStore((s) => s.hostIpOverrides);
  const toggleAllHostIps = useAppStore((s) => s.toggleAllHostIps);
  const toggleHostIp = useAppStore((s) => s.toggleHostIp);
  const hosts = useHostStore((s) => s.hosts);
  const isZh = locale === "zh-CN";

  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<string>("__all__");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [sortMode, setSortMode] = useState<SortMode>("recent");
  const [pageSize, setPageSize] = useState<PageSizeOption>("18");
  const [page, setPage] = useState(1);

  const groupCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const h of hosts) {
      const g = h.group || "General";
      map.set(g, (map.get(g) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [hosts]);

  const filtered = useMemo(() => {
    const list = hosts.filter((h) => {
      if (group !== "__all__" && (h.group || "General") !== group) return false;
      if (selectedTag && !h.tags.includes(selectedTag)) return false;
      return hostMatchesQuery(h, query);
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortMode === "name") return a.name.localeCompare(b.name);
      if (sortMode === "group") {
        return a.group.localeCompare(b.group) || a.name.localeCompare(b.name);
      }
      if (sortMode === "newest") return b.createdAt.localeCompare(a.createdAt);
      const la = a.lastConnectedAt ?? "";
      const lb = b.lastConnectedAt ?? "";
      if (la !== lb) return lb.localeCompare(la);
      return b.updatedAt.localeCompare(a.updatedAt);
    });
    return sorted;
  }, [hosts, group, selectedTag, query, sortMode]);

  useEffect(() => {
    if (group !== "__all__" && !groupCounts.some(([grp]) => grp === group)) {
      setGroup("__all__");
    }
  }, [group, groupCounts]);

  useEffect(() => {
    setPage(1);
  }, [query, group, selectedTag, pageSize, sortMode]);

  const numericPageSize =
    pageSize === "all" ? Math.max(filtered.length, 1) : Number(pageSize);
  const totalPages = Math.max(1, Math.ceil(filtered.length / numericPageSize));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * numericPageSize;
  const pageItems = filtered.slice(startIndex, startIndex + numericPageSize);

  const pageNumbers = useMemo(() => {
    const out: (number | "dots")[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) out.push(i);
      return out;
    }
    out.push(1);
    if (safePage > 3) out.push("dots");
    const from = Math.max(2, safePage - 1);
    const to = Math.min(totalPages - 1, safePage + 1);
    for (let i = from; i <= to; i++) out.push(i);
    if (safePage < totalPages - 2) out.push("dots");
    out.push(totalPages);
    return out;
  }, [totalPages, safePage]);

  const Icon = purpose === "sftp" ? FolderSync : Activity;
  const title =
    purpose === "sftp"
      ? isZh
        ? "SFTP 文件传输"
        : "SFTP File Transfer"
      : isZh
        ? "实时监控"
        : "Live Monitor";
  const actionLabel =
    purpose === "sftp"
      ? isZh
        ? "打开 SFTP"
        : "Open SFTP"
      : isZh
        ? "开启监控"
        : "Monitor";
  const emptyHint =
    purpose === "sftp"
      ? isZh
        ? "暂无主机，点击新建连接直接进入 SFTP 文件浏览。"
        : "No saved hosts yet. Click New Connect to start SFTP directly."
      : isZh
        ? "暂无主机，点击新建连接直接查看实时性能监控。"
        : "No saved hosts yet. Click New Connect to start live telemetry.";

  const connectHost = (host: HostProfile) => {
    startGuidedConnect({
      host,
      stayInCurrentView: true,
      purpose,
      onConnected: (info) => onConnected?.(info.sessionId),
    });
  };

  const launchNew = () => {
    startGuidedConnect({
      stayInCurrentView: true,
      purpose,
      onConnected: (info) => onConnected?.(info.sessionId),
    });
  };

  const renderAuthBadge = (host: HostProfile) => (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium shrink-0"
      style={{
        background: "var(--bg-surface-hover)",
        color: "var(--text-muted)",
        border: "1px solid var(--border-subtle)",
      }}
    >
      {host.authType === "localSsh" ? (
        <Laptop size={10} />
      ) : host.authType === "key" ? (
        <KeyRound size={10} />
      ) : (
        <Lock size={10} />
      )}
      {host.authType === "localSsh"
        ? "~/.ssh"
        : host.authType === "key"
          ? "KEY"
          : "PWD"}
    </span>
  );

  const hasHosts = hosts.length > 0;

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Workspace Header */}
      <div className="px-4 @md:px-6 pt-4 pb-3 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <h1 className="text-[18px] @md:text-[20px] font-semibold tracking-tight">
            {title}
          </h1>
          {hasHosts && (
            <span
              className="px-2 py-0.5 rounded-full text-[11px] font-mono font-medium"
              style={{
                background: "var(--bg-surface-hover)",
                color: "var(--text-muted)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              {filtered.length === hosts.length
                ? hosts.length
                : `${filtered.length} / ${hosts.length}`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasHosts && (
            <>
              <button
                type="button"
                onClick={toggleAllHostIps}
                className="btn-ghost p-1.5 rounded-[10px]"
                style={{ color: hostIpsVisible ? "var(--accent)" : undefined }}
                aria-pressed={hostIpsVisible}
                aria-label={
                  hostIpsVisible
                    ? isZh
                      ? "隐藏所有主机 IP"
                      : "Hide all host IPs"
                    : isZh
                      ? "显示所有主机 IP"
                      : "Show all host IPs"
                }
                title={
                  hostIpsVisible
                    ? isZh
                      ? "隐藏所有主机 IP"
                      : "Hide all host IPs"
                    : isZh
                      ? "显示所有主机 IP"
                      : "Show all host IPs"
                }
              >
                {hostIpsVisible ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
              <div
                className="inline-flex items-center p-0.5 rounded-[11px]"
              style={{
                background: "var(--bg-input)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                className="p-1.5 rounded-[8px] transition-colors cursor-pointer"
                style={{
                  background:
                    viewMode === "grid" ? "var(--accent-soft)" : "transparent",
                  color:
                    viewMode === "grid" ? "var(--accent)" : "var(--text-muted)",
                }}
                title={isZh ? "宫格卡片视图" : "Card Grid"}
              >
                <LayoutGrid size={14} />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className="p-1.5 rounded-[8px] transition-colors cursor-pointer"
                style={{
                  background:
                    viewMode === "list" ? "var(--accent-soft)" : "transparent",
                  color:
                    viewMode === "list" ? "var(--accent)" : "var(--text-muted)",
                }}
                title={isZh ? "紧凑列表视图" : "Compact List"}
              >
                <List size={14} />
              </button>
            </div>
            </>
          )}

          <button
            type="button"
            onClick={launchNew}
            className="btn-primary whitespace-nowrap"
          >
            <Zap size={14} />
            <span>{isZh ? "新建连接" : "New Connect"}</span>
          </button>
        </div>
      </div>

      {/* Persistent Search + Sort + Group Quick-Jump Toolbar */}
      {hasHosts && (
        <div className="px-4 @md:px-6 pb-3 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <span
                className="aether-input-icon left-3 text-[var(--text-muted)]"
                aria-hidden="true"
              >
                <Search size={14} />
              </span>
              <input
                className="aether-input pl-9 pr-8 py-1.5 text-[12.5px]"
                placeholder={
                  isZh
                    ? "搜索主机、IP、服务商、系统、分组..."
                    : "Search host, IP, provider, OS, group..."
                }
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <div className="aether-input-end right-2">
                  <button
                    type="button"
                    aria-label={isZh ? "清空搜索" : "Clear search"}
                    onClick={() => setQuery("")}
                    className="p-1 rounded-full hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                    style={{ color: "var(--text-muted)" }}
                  >
                    <X size={12} />
                  </button>
                </div>
              )}
            </div>

            <GlassSelect
              size="sm"
              className="w-32 shrink-0"
              value={sortMode}
              onChange={(val) => setSortMode(val as SortMode)}
              options={[
                { value: "recent", label: isZh ? "最近连接" : "Recent" },
                { value: "name", label: isZh ? "名称 A-Z" : "Name A-Z" },
                { value: "group", label: isZh ? "按分组" : "By Group" },
                { value: "newest", label: isZh ? "最新添加" : "Newest" },
              ]}
            />

            {selectedTag && (
              <button
                type="button"
                onClick={() => setSelectedTag(null)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer"
                style={{
                  background: "var(--accent-soft)",
                  color: "var(--accent)",
                  border: "1px solid var(--accent-border)",
                }}
              >
                <span>#{selectedTag}</span>
                <X size={11} />
              </button>
            )}
          </div>

          {/* Group Quick-Jump Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-0.5">
            <button
              type="button"
              onClick={() => setGroup("__all__")}
              className="px-3 py-1 rounded-full text-[12px] font-medium transition-all cursor-pointer whitespace-nowrap shrink-0"
              style={{
                background:
                  group === "__all__"
                    ? "var(--accent-soft)"
                    : "var(--bg-surface-hover)",
                color:
                  group === "__all__" ? "var(--accent)" : "var(--text-secondary)",
                border: `1px solid ${
                  group === "__all__" ? "var(--accent-border)" : "transparent"
                }`,
              }}
            >
              {isZh ? "全部" : "All"} · {hosts.length}
            </button>
            {groupCounts.map(([grp, count]) => (
              <button
                key={grp}
                type="button"
                onClick={() => setGroup(grp)}
                className="px-3 py-1 rounded-full text-[12px] font-medium transition-all cursor-pointer whitespace-nowrap shrink-0"
                style={{
                  background:
                    group === grp
                      ? "var(--accent-soft)"
                      : "var(--bg-surface-hover)",
                  color:
                    group === grp ? "var(--accent)" : "var(--text-secondary)",
                  border: `1px solid ${
                    group === grp ? "var(--accent-border)" : "transparent"
                  }`,
                }}
              >
                {grp} · {count}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Content Area (zero card-inside-card!) */}
      <div
        className={`flex-1 min-h-0 overflow-y-auto px-4 @md:px-6 flex flex-col ${
          hasHosts && filtered.length > 12 ? "pb-4" : "pb-20 md:pb-4"
        }`}
      >
        {!hasHosts ? (
          <div className="flex-1 flex items-center justify-center pb-14">
            <div className="surface-card w-full max-w-sm p-7 text-center">
              <div
                className="w-11 h-11 mx-auto rounded-2xl flex items-center justify-center mb-3"
                style={{
                  background: "var(--accent-soft)",
                  color: "var(--accent)",
                }}
              >
                <Icon size={20} />
              </div>
              <h3 className="text-[14.5px] font-semibold">{title}</h3>
              <p
                className="text-[12.5px] mt-1 leading-relaxed"
                style={{ color: "var(--text-muted)" }}
              >
                {emptyHint}
              </p>
              <div className="mt-5 flex justify-center">
                <button
                  type="button"
                  onClick={launchNew}
                  className="btn-primary"
                >
                  <Zap size={14} />
                  <span>{isZh ? "新建连接" : "New Connect"}</span>
                </button>
              </div>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div
            className="py-16 text-center text-[13px]"
            style={{ color: "var(--text-muted)" }}
          >
            {isZh ? "未找到匹配的主机" : "No matching hosts"}
          </div>
        ) : viewMode === "grid" ? (
          <div className="grid grid-cols-1 @xl:grid-cols-2 @4xl:grid-cols-3 @6xl:grid-cols-4 gap-3">
            {pageItems.map((host) => {
              const badges = detectHostBadges(host);
              const AuthIcon =
                host.authType === "localSsh"
                  ? Laptop
                  : host.authType === "key"
                    ? KeyRound
                    : Lock;
              const authLabel =
                host.authType === "localSsh"
                  ? "~/.ssh"
                  : host.authType === "key"
                    ? "KEY"
                    : "PWD";
              const ipVisible = isHostIpRevealed(
                host.id,
                hostIpsVisible,
                hostIpOverrides,
              );
              const addrText = formatHostDisplayAddress({
                username: host.username,
                hostname: host.hostname,
                port: host.port,
                showIp: ipVisible,
                omitDefaultPort: true,
              });

              return (
                <div
                  key={host.id}
                  onDoubleClick={() => connectHost(host)}
                  className="surface-card group p-4 transition-all hover:-translate-y-[1px] cursor-default min-w-0 flex flex-col"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <ProviderBadge
                      provider={badges.provider}
                      os={badges.os}
                      size="md"
                      isZh={isZh}
                    />
                    <div className="min-w-0 flex-1 pt-0.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <ColorTagDot color={host.color} size={6.5} />
                        <MarqueeText
                          text={host.name}
                          trigger="hover"
                          className="font-semibold text-[13.5px] leading-snug min-w-0 flex-1"
                        />
                      </div>
                      <div className="flex items-center gap-1 mt-0.5 min-w-0">
                        <MarqueeText
                          text={addrText}
                          trigger="hover"
                          className="text-[11.5px] font-mono leading-snug min-w-0"
                          style={{ color: "var(--text-muted)" }}
                        />
                        <HostIpToggle
                          visible={ipVisible}
                          onToggle={() => toggleHostIp(host.id)}
                          size={12}
                          title={
                            ipVisible
                              ? isZh
                                ? "隐藏 IP"
                                : "Hide IP"
                              : isZh
                                ? "显示 IP"
                                : "Show IP"
                          }
                        />
                      </div>
                    </div>
                  </div>

                  <div
                    onDoubleClick={(e) => e.stopPropagation()}
                    className="mt-3 pt-2.5 flex items-center justify-between gap-2"
                    style={{ borderTop: "1px solid var(--border-subtle)" }}
                  >
                    <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setGroup(host.group || "General")}
                        className="text-[11px] px-2 py-0.5 rounded-md font-medium cursor-pointer transition-colors hover:text-[var(--accent)] shrink-0"
                        style={{
                          background: "var(--bg-surface-active)",
                          color: "var(--text-secondary)",
                        }}
                      >
                        {host.group}
                      </button>
                      <span
                        className="inline-flex items-center gap-1 text-[10.5px] font-mono shrink-0"
                        style={{ color: "var(--text-muted)" }}
                      >
                        <AuthIcon size={10.5} />
                        <span>{authLabel}</span>
                      </span>
                      {badges.customTags.slice(0, 1).map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() =>
                            setSelectedTag((cur) => (cur === tag ? null : tag))
                          }
                          className="text-[10.5px] px-1.5 py-0.5 rounded-md cursor-pointer transition-colors hover:text-[var(--accent)] truncate"
                          style={{
                            background:
                              selectedTag === tag
                                ? "var(--accent-soft)"
                                : "var(--bg-surface-hover)",
                            color:
                              selectedTag === tag ? "var(--accent)" : "var(--text-muted)",
                          }}
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => connectHost(host)}
                      className="host-connect-btn shrink-0"
                    >
                      <Play size={10.5} fill="currentColor" />
                      <span>{actionLabel}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Single Unified Hairline-Divided List (ZERO card-inside-card!) */
          <div className="surface-card shrink-0 overflow-hidden">
            {pageItems.map((host, idx) => {
              const badges = detectHostBadges(host);
              const ipVisible = isHostIpRevealed(
                host.id,
                hostIpsVisible,
                hostIpOverrides,
              );
              const listAddrText = formatHostDisplayAddress({
                username: host.username,
                hostname: host.hostname,
                port: host.port,
                showIp: ipVisible,
              });
              return (
                <div
                  key={host.id}
                  onDoubleClick={() => connectHost(host)}
                  className="group px-4 py-2.5 flex items-center gap-3 hover:bg-[var(--bg-surface-hover)] transition-colors cursor-default"
                  style={{
                    borderTop:
                      idx > 0 ? "1px solid var(--border-subtle)" : undefined,
                  }}
                >
                  <ProviderBadge provider={badges.provider} size="sm" isZh={isZh} />

                  <div className="w-24 @md:w-36 @lg:w-48 min-w-0 shrink-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <ColorTagDot color={host.color} size={7.5} />
                      <MarqueeText
                        text={host.name}
                        trigger="hover"
                        className="text-[13px] font-semibold min-w-0"
                      />
                    </div>
                  </div>

                  <div className="hidden @md:flex flex-1 min-w-0 items-center gap-1">
                    <MarqueeText
                      text={listAddrText}
                      trigger="hover"
                      className="text-[12px] font-mono min-w-0"
                      style={{ color: "var(--text-secondary)" }}
                    />
                    <HostIpToggle
                      visible={ipVisible}
                      onToggle={() => toggleHostIp(host.id)}
                      size={12}
                      title={
                        ipVisible
                          ? isZh
                            ? "隐藏 IP"
                            : "Hide IP"
                          : isZh
                            ? "显示 IP"
                            : "Show IP"
                      }
                    />
                  </div>
                  <div className="@md:hidden flex items-center shrink-0">
                    <HostIpToggle
                      visible={ipVisible}
                      onToggle={() => toggleHostIp(host.id)}
                      size={12}
                      title={
                        ipVisible
                          ? isZh
                            ? "隐藏 IP"
                            : "Hide IP"
                          : isZh
                            ? "显示 IP"
                            : "Show IP"
                      }
                    />
                  </div>

                  <div
                    onDoubleClick={(e) => e.stopPropagation()}
                    className="hidden @lg:flex items-center gap-1.5 shrink-0"
                  >
                    {badges.os && (
                      <OsIconBadge
                        os={badges.os}
                        active={
                          Boolean(
                            badges.osTagSource && selectedTag === badges.osTagSource,
                          )
                        }
                        onClick={
                          badges.osTagSource
                            ? () =>
                                setSelectedTag((cur) =>
                                  cur === badges.osTagSource ? null : badges.osTagSource,
                                )
                            : undefined
                        }
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => setGroup(host.group || "General")}
                      className="text-[11px] px-2 py-0.5 rounded-md font-medium cursor-pointer shrink-0"
                      style={{
                        background: "var(--bg-surface-active)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      {host.group}
                    </button>
                  </div>

                  <div className="hidden @md:block shrink-0">
                    {renderAuthBadge(host)}
                  </div>

                  <button
                    type="button"
                    onDoubleClick={(e) => e.stopPropagation()}
                    onClick={() => connectHost(host)}
                    className="btn-subtle py-1 px-1.5 @md:px-2.5 text-[11.5px] whitespace-nowrap shrink-0"
                  >
                    <Play
                      size={11}
                      fill="currentColor"
                      style={{ color: "var(--accent)" }}
                    />
                    <span className="hidden @md:inline">{actionLabel}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Pagination Bar (activates cleanly when managing 12+ hosts) */}
      {hasHosts && filtered.length > 12 && (
        <div
          className="px-4 @md:px-6 py-2.5 pb-20 md:pb-3 flex flex-wrap items-center justify-between gap-2 shrink-0 text-[12px]"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2.5">
            <span style={{ color: "var(--text-muted)" }}>
              {isZh
                ? `显示 ${startIndex + 1}–${Math.min(startIndex + numericPageSize, filtered.length)}，共 ${filtered.length} 台`
                : `Showing ${startIndex + 1}–${Math.min(startIndex + numericPageSize, filtered.length)} of ${filtered.length}`}
            </span>
            <GlassSelect
              size="sm"
              className="w-24"
              value={pageSize}
              onChange={(v) => setPageSize(v as PageSizeOption)}
              options={[
                { value: "12", label: isZh ? "12 / 页" : "12 / page" },
                { value: "18", label: isZh ? "18 / 页" : "18 / page" },
                { value: "36", label: isZh ? "36 / 页" : "36 / page" },
                { value: "all", label: isZh ? "全部" : "All" },
              ]}
            />
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="btn-ghost p-1.5 rounded-lg"
                aria-label="Previous page"
              >
                <ChevronLeft size={14} />
              </button>

              {pageNumbers.map((item, idx) =>
                item === "dots" ? (
                  <span
                    key={`dots-${idx}`}
                    className="px-1.5 text-[11px]"
                    style={{ color: "var(--text-muted)" }}
                  >
                    …
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setPage(item)}
                    className="min-w-[28px] h-[28px] px-2 rounded-lg text-[12px] font-medium cursor-pointer transition-colors"
                    style={{
                      background:
                        item === safePage ? "var(--accent-soft)" : "transparent",
                      color:
                        item === safePage
                          ? "var(--accent)"
                          : "var(--text-secondary)",
                      border: `1px solid ${
                        item === safePage ? "var(--accent-border)" : "transparent"
                      }`,
                    }}
                  >
                    {item}
                  </button>
                ),
              )}

              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="btn-ghost p-1.5 rounded-lg"
                aria-label="Next page"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
