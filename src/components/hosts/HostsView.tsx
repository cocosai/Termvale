import React, { useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  LayoutGrid,
  List,
  Lock,
  Pencil,
  Play,
  Plus,
  Search,
  Server,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { formatMessage, getDictionary } from "../../i18n";
import { clipboardBridge, isDesktopRuntime } from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import { useHostStore } from "../../store/useHostStore";
import type { HostProfile } from "../../types/api";
import { detectHostBadges, hostMatchesQuery } from "../../utils/hostBadges";
import {
  formatHostDisplayAddress,
  isHostIpRevealed,
} from "../../utils/hostDisplay";
import { OsIconBadge, ProviderBadge } from "../common/BrandIcons";
import { requestConfirm } from "../common/ConfirmDialog";
import { useContextMenu } from "../common/ContextMenu";
import { GlassSelect } from "../common/GlassControls";
import { HostIpToggle } from "../common/HostIpToggle";
import { MarqueeText } from "../common/MarqueeText";
import { startGuidedConnect } from "./ConnectFlowModal";
import { ExportHostsModal } from "./ExportHostsModal";
import { HostFormModal } from "./HostFormModal";
import { ImportHostsModal } from "./ImportHostsModal";

type ViewMode = "grid" | "list";
type SortMode = "recent" | "name" | "group" | "newest";
type PageSizeOption = "12" | "18" | "36" | "all";

/** Refined macOS Finder-style color tag dot (replaces harsh AI-style top colored border stripe). */
const ColorTagDot: React.FC<{ color: string; size?: number }> = ({
  color,
  size = 8,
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

export const HostsView: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const pushToast = useAppStore((s) => s.pushToast);
  const hostIpsVisible = useAppStore((s) => s.hostIpsVisible);
  const hostIpOverrides = useAppStore((s) => s.hostIpOverrides);
  const toggleAllHostIps = useAppStore((s) => s.toggleAllHostIps);
  const toggleHostIp = useAppStore((s) => s.toggleHostIp);
  const { show: showContextMenu } = useContextMenu();

  const hosts = useHostStore((s) => s.hosts);
  const selectedGroup = useHostStore((s) => s.selectedGroup);
  const searchQuery = useHostStore((s) => s.searchQuery);
  const setSelectedGroup = useHostStore((s) => s.setSelectedGroup);
  const setSearchQuery = useHostStore((s) => s.setSearchQuery);
  const deleteHost = useHostStore((s) => s.deleteHost);

  const t = getDictionary(settings.locale);
  const isZh = settings.locale === "zh-CN";

  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [editing, setEditing] = useState<HostProfile | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [sortMode, setSortMode] = useState<SortMode>("recent");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [pageSize, setPageSize] = useState<PageSizeOption>("18");
  const [page, setPage] = useState(1);

  // Per-group counts for quick jumping across 50+ hosts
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
      if (selectedGroup !== "__all__" && (h.group || "General") !== selectedGroup) {
        return false;
      }
      if (selectedTag && !h.tags.includes(selectedTag)) {
        return false;
      }
      return hostMatchesQuery(h, searchQuery);
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortMode === "name") {
        return a.name.localeCompare(b.name);
      }
      if (sortMode === "group") {
        return a.group.localeCompare(b.group) || a.name.localeCompare(b.name);
      }
      if (sortMode === "newest") {
        return b.createdAt.localeCompare(a.createdAt);
      }
      // "recent": recently connected first, then newest updated
      const la = a.lastConnectedAt ?? "";
      const lb = b.lastConnectedAt ?? "";
      if (la !== lb) return lb.localeCompare(la);
      return b.updatedAt.localeCompare(a.updatedAt);
    });
    return sorted;
  }, [hosts, selectedGroup, selectedTag, searchQuery, sortMode]);

  // Reset selectedGroup if the last host in that group was deleted or moved away
  useEffect(() => {
    if (
      selectedGroup !== "__all__" &&
      !groupCounts.some(([grp]) => grp === selectedGroup)
    ) {
      setSelectedGroup("__all__");
    }
  }, [selectedGroup, groupCounts, setSelectedGroup]);

  // Reset to page 1 whenever filters or page size change
  useEffect(() => {
    setPage(1);
  }, [selectedGroup, selectedTag, searchQuery, pageSize, sortMode]);

  const numericPageSize =
    pageSize === "all" ? Math.max(filtered.length, 1) : Number(pageSize);
  const totalPages = Math.max(1, Math.ceil(filtered.length / numericPageSize));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * numericPageSize;
  const pageItems = filtered.slice(startIndex, startIndex + numericPageSize);

  const handleConnect = (host: HostProfile) => {
    startGuidedConnect({
      host,
      purpose: "terminal",
    });
  };

  const openHostContextMenu = (event: React.MouseEvent, host: HostProfile) => {
    const address = `${host.username || "?"}@${host.hostname}:${host.port}`;
    showContextMenu(event, [
      { label: t.common.connect, icon: Play, onSelect: () => handleConnect(host) },
      { label: t.common.edit, icon: Pencil, onSelect: () => { setEditing(host); setFormOpen(true); } },
      { label: t.common.delete, icon: Trash2, onSelect: () => void handleDelete(host) },
      { separator: true },
      {
        label: t.contextMenu.copyAddress,
        icon: Copy,
        onSelect: async () => {
          try {
            await clipboardBridge.writeText(address);
            pushToast("success", t.contextMenu.copiedAddress);
          } catch (error) {
            pushToast("error", String(error));
          }
        },
      },
    ], t.contextMenu.actions);
  };

  const handleOpenImport = () => {
    setImportOpen(true);
  };

  const handleDelete = async (host: HostProfile) => {
    const msg = formatMessage(t.hosts.deleteConfirm, { name: host.name });
    const ok = await requestConfirm({
      title: t.common.delete,
      highlightTarget: host.name,
      message: msg,
      confirmLabel: t.common.delete,
      variant: "delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteHost(host.id);
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const hasHosts = hosts.length > 0;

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

  // Build compact page number list (e.g. [1, 2, 3] or [1, '...', 4, 5, 6, '...', 10])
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

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-4 @md:px-6 pt-4 pb-3 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <h1 className="text-[18px] @md:text-[20px] font-semibold tracking-tight">
            {t.hosts.title}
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

        {hasHosts && (
          <div className="flex items-center gap-2 shrink-0">
            {/* Grid / Compact List View Toggle */}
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

            <button
              type="button"
              onClick={handleOpenImport}
              className="btn-subtle whitespace-nowrap"
              title={t.hosts.importConfig}
            >
              <Download size={14} />
              <span className="hidden @md:inline">{t.hosts.importConfig}</span>
            </button>
            <button
              type="button"
              onClick={() => setExportOpen(true)}
              className="btn-subtle whitespace-nowrap"
              title={t.hosts.exportConfig}
            >
              <Upload size={14} />
              <span className="hidden @md:inline">{t.hosts.exportConfig}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
              className="btn-primary whitespace-nowrap"
            >
              <Plus size={15} />
              <span>{t.hosts.newHost}</span>
            </button>
          </div>
        )}
      </div>

      {/* Search + Sort + Group Quick-Jump Toolbar */}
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
                placeholder={t.hosts.searchPlaceholder}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <div className="aether-input-end right-2">
                  <button
                    type="button"
                    aria-label={t.common.clear}
                    onClick={() => setSearchQuery("")}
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

          {/* Group Quick-Jump Pills with per-group counts */}
          <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-0.5">
            <button
              type="button"
              onClick={() => setSelectedGroup("__all__")}
              className="px-3 py-1 rounded-full text-[12px] font-medium transition-all cursor-pointer whitespace-nowrap shrink-0"
              style={{
                background:
                  selectedGroup === "__all__"
                    ? "var(--accent-soft)"
                    : "var(--bg-surface-hover)",
                color:
                  selectedGroup === "__all__"
                    ? "var(--accent)"
                    : "var(--text-secondary)",
                border: `1px solid ${
                  selectedGroup === "__all__"
                    ? "var(--accent-border)"
                    : "transparent"
                }`,
              }}
            >
              {t.hosts.allGroups} · {hosts.length}
            </button>
            {groupCounts.map(([grp, count]) => (
              <button
                key={grp}
                type="button"
                onClick={() => setSelectedGroup(grp)}
                className="px-3 py-1 rounded-full text-[12px] font-medium transition-all cursor-pointer whitespace-nowrap shrink-0"
                style={{
                  background:
                    selectedGroup === grp
                      ? "var(--accent-soft)"
                      : "var(--bg-surface-hover)",
                  color:
                    selectedGroup === grp ? "var(--accent)" : "var(--text-secondary)",
                  border: `1px solid ${
                    selectedGroup === grp ? "var(--accent-border)" : "transparent"
                  }`,
                }}
              >
                {grp} · {count}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div
        className={`mobile-dock-safe flex-1 min-h-0 overflow-y-auto px-4 @md:px-6 flex flex-col ${
          hasHosts && filtered.length > 12 ? "pb-4" : "pb-20 md:pb-4"
        }`}
      >
        {!hasHosts ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="surface-card w-full max-w-sm p-7 text-center">
              <div
                className="w-11 h-11 mx-auto rounded-2xl flex items-center justify-center mb-3"
                style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
              >
                <Server size={20} />
              </div>
              <h3 className="text-[14.5px] font-semibold">{t.hosts.emptyTitle}</h3>
              <p className="text-[12.5px] mt-1" style={{ color: "var(--text-muted)" }}>
                {isDesktopRuntime()
                  ? t.hosts.emptyDesc
                  : isZh
                    ? "新建主机或从配置文件导入。"
                    : "Create a host or import from a config file."}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(null);
                    setFormOpen(true);
                  }}
                  className="btn-primary"
                >
                  <Plus size={14} />
                  {t.hosts.newHost}
                </button>
                <button
                  type="button"
                  onClick={handleOpenImport}
                  className="btn-subtle"
                >
                  <Download size={14} />
                  {t.hosts.importConfig}
                </button>
              </div>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div
            className="py-16 text-center text-[13px]"
            style={{ color: "var(--text-muted)" }}
          >
            {t.common.empty}
          </div>
        ) : viewMode === "grid" ? (
          /* Refined 2-Tier Apple-Grade Host Cards: Unified Provider+OS Anchor, Hover Actions, Calm Connect CTA */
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
                  onDoubleClick={() => handleConnect(host)}
                  onContextMenu={(event) => openHostContextMenu(event, host)}
                  className="surface-card group p-4 transition-all hover:-translate-y-[1px] cursor-default min-w-0 flex flex-col"
                >
                  {/* Tier 1: Unified Identity Header + Hover-Revealed Edit/Delete */}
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

                    <div
                      onDoubleClick={(e) => e.stopPropagation()}
                      className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(host);
                          setFormOpen(true);
                        }}
                        className="btn-ghost p-1.5 rounded-lg"
                        title={t.common.edit}
                      >
                        <Pencil size={12.5} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(host)}
                        className="btn-ghost p-1.5 rounded-lg hover:text-rose-400"
                        title={t.common.delete}
                      >
                        <Trash2 size={12.5} />
                      </button>
                    </div>
                  </div>

                  {/* Optional Quiet 1-Line Note */}
                  {host.notes ? (
                    <p
                      className="mt-2.5 mb-2.5 text-[11.5px] truncate leading-snug"
                      style={{ color: "var(--text-muted)" }}
                      title={host.notes}
                    >
                      {host.notes}
                    </p>
                  ) : (
                    <div className="h-2.5" />
                  )}

                  {/* Tier 2: Cohesive Metadata Strip + Refined Connect CTA */}
                  <div
                    onDoubleClick={(e) => e.stopPropagation()}
                    className="mt-auto pt-2.5 flex items-center justify-between gap-2"
                    style={{ borderTop: "1px solid var(--border-subtle)" }}
                  >
                    <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setSelectedGroup(host.group || "General")}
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
                        title={authLabel}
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
                              selectedTag === tag
                                ? "var(--accent)"
                                : "var(--text-muted)",
                          }}
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleConnect(host)}
                      className="host-connect-btn shrink-0"
                    >
                      <Play size={10.5} fill="currentColor" />
                      <span>{t.common.connect}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* High-Density Compact List View (single unified card, hairline dividers, zero card-in-card!) */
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
                  onDoubleClick={() => handleConnect(host)}
                  onContextMenu={(event) => openHostContextMenu(event, host)}
                  className="group px-4 py-2.5 flex items-center gap-3 hover:bg-[var(--bg-surface-hover)] transition-colors cursor-default"
                  style={{
                    borderTop: idx > 0 ? "1px solid var(--border-subtle)" : undefined,
                  }}
                >
                  <ProviderBadge provider={badges.provider} size="sm" isZh={isZh} />

                  <div className="w-24 @md:w-36 @lg:w-44 min-w-0 shrink-0">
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
                    className="hidden @xl:flex items-center gap-1.5 shrink-0 max-w-[240px] overflow-hidden"
                  >
                    {badges.os && (
                      <OsIconBadge
                        os={badges.os}
                        active={Boolean(
                          badges.osTagSource && selectedTag === badges.osTagSource,
                        )}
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
                      onClick={() => setSelectedGroup(host.group || "General")}
                      className="text-[11px] px-2 py-0.5 rounded-md font-medium cursor-pointer shrink-0"
                      style={{
                        background: "var(--bg-surface-active)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      {host.group}
                    </button>
                    {badges.customTags.slice(0, 2).map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() =>
                          setSelectedTag((cur) => (cur === tag ? null : tag))
                        }
                        className="text-[11px] px-1.5 py-0.5 rounded-md cursor-pointer truncate"
                        style={{
                          background: "var(--bg-surface-hover)",
                          color: "var(--text-muted)",
                        }}
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>

                  <div className="hidden @md:block shrink-0">
                    {renderAuthBadge(host)}
                  </div>

                  <div
                    onDoubleClick={(e) => e.stopPropagation()}
                    className="flex items-center gap-1 shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(host);
                        setFormOpen(true);
                      }}
                      className="btn-ghost p-1.5 rounded-md opacity-70 group-hover:opacity-100"
                      title={t.common.edit}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(host)}
                      className="btn-ghost p-1.5 rounded-md opacity-70 group-hover:opacity-100 hover:text-rose-400"
                      title={t.common.delete}
                    >
                      <Trash2 size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConnect(host)}
                      className="btn-subtle py-1 px-1.5 @md:px-2.5 text-[11.5px] whitespace-nowrap shrink-0"
                    >
                      <Play
                        size={11}
                        fill="currentColor"
                        style={{ color: "var(--accent)" }}
                      />
                      <span className="hidden @md:inline">{t.common.connect}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Clean Pagination Bar (appears when managing 12+ hosts) */}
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

      <HostFormModal
        open={formOpen}
        editing={editing}
        onClose={() => setFormOpen(false)}
      />

      <ImportHostsModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
      />

      <ExportHostsModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        allHosts={hosts}
        filteredHosts={filtered}
        hasActiveFilter={
          selectedGroup !== "__all__" ||
          selectedTag !== null ||
          searchQuery.trim().length > 0
        }
      />
    </div>
  );
};
