import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpFromLine,
  Check,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  File,
  FileCode2,
  Folder,
  FolderPlus,
  FolderOpen,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { formatMessage, getDictionary } from "../../i18n";
import { clipboardBridge, isMobilePlatform } from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import type { DirListing, FileEntry } from "../../types/api";
import { formatBytes } from "../../utils/formatters";
import { requestConfirm } from "../common/ConfirmDialog";
import { useContextMenu } from "../common/ContextMenu";
import { ROW_HEIGHT, useFileSelection } from "./useFileSelection";

type SortColumn = "name" | "size" | "permissions";

const VIRTUAL_THRESHOLD = 100;
const OVERSCAN = 12;

interface FilePaneProps {
  kind: "local" | "remote";
  sessionKey?: string;
  title: string;
  listing: DirListing | null;
  loading: boolean;
  showHidden: boolean;
  compact?: boolean;
  /** Highlight pane with Liquid Glass drop overlay during OS Explorer file drag */
  externalDragOver?: boolean;
  /** Optional ref to measure remote pane bounds for OS drag-drop hit testing */
  paneRef?: React.RefObject<HTMLDivElement | null>;
  onToggleHidden: () => void;
  onNavigate: (path: string) => void;
  onRefresh: () => void;
  onTransferAction?: (entry: FileEntry) => void;
  onBatchTransfer?: (entries: FileEntry[]) => void;
  onBatchDelete?: (entries: FileEntry[]) => void;
  onUploadPickedFiles?: () => void;
  onPasteFiles?: () => void;
  onMkdir?: () => void;
  onRename?: (entry: FileEntry) => void;
  onChmod?: (entry: FileEntry) => void;
  onDelete?: (entry: FileEntry) => void;
  onPreview?: (entry: FileEntry) => void;
  onDropEntry?: (payload: { source: "local" | "remote"; entry: FileEntry }) => void;
}

interface Crumb {
  label: string;
  path: string;
}

function buildBreadcrumbs(
  kind: "local" | "remote",
  currentPath: string,
  drivesLabel: string,
): Crumb[] {
  if (!currentPath) return [];
  if (currentPath === "__roots__") {
    return [{ label: drivesLabel, path: "__roots__" }];
  }

  if (kind === "remote") {
    if (currentPath === "/") return [{ label: "/", path: "/" }];
    const parts = currentPath.split("/").filter(Boolean);
    const crumbs: Crumb[] = [{ label: "/", path: "/" }];
    let acc = "";
    for (const part of parts) {
      acc += `/${part}`;
      crumbs.push({ label: part, path: acc });
    }
    return crumbs;
  }

  // Windows or POSIX local path
  if (currentPath.includes("\\")) {
    const parts = currentPath.split("\\").filter(Boolean);
    const crumbs: Crumb[] = [];
    let acc = "";
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (i === 0 && part.endsWith(":")) {
        acc = `${part}\\`;
        crumbs.push({ label: acc, path: acc });
      } else {
        acc = acc.endsWith("\\") ? `${acc}${part}` : `${acc}\\${part}`;
        crumbs.push({ label: part, path: acc });
      }
    }
    return crumbs;
  }

  const parts = currentPath.split("/").filter(Boolean);
  const crumbs: Crumb[] = [{ label: "/", path: "/" }];
  let acc = "";
  for (const part of parts) {
    acc += `/${part}`;
    crumbs.push({ label: part, path: acc });
  }
  return crumbs;
}

interface FileRowProps {
  entry: FileEntry;
  showDivider: boolean;
  kind: "local" | "remote";
  isDriveRoot: boolean;
  compact: boolean;
  selected: boolean;
  onToggleSelect: (path: string, toggle: boolean, extend: boolean) => void;
  uploadLabel: string;
  downloadLabel: string;
  previewLabel: string;
  renameLabel: string;
  chmodLabel: string;
  deleteLabel: string;
  deleteConfirmTpl: string;
  onNavigate: (path: string) => void;
  onTransferAction?: (entry: FileEntry) => void;
  onPreview?: (entry: FileEntry) => void;
  onRename?: (entry: FileEntry) => void;
  onChmod?: (entry: FileEntry) => void;
  onDelete?: (entry: FileEntry) => void;
}

const FileRow = memo<FileRowProps>(
  ({
    entry,
    showDivider,
    kind,
    isDriveRoot,
    compact,
    selected,
    onToggleSelect,
    uploadLabel,
    downloadLabel,
    previewLabel,
    renameLabel,
    chmodLabel,
    deleteLabel,
    deleteConfirmTpl,
    onNavigate,
    onTransferAction,
    onPreview,
    onRename,
    onChmod,
    onDelete,
  }) => {
    return (
      <div
        data-file-row={entry.path}
        onDragStart={(e) => {
          if (isDriveRoot) {
            e.preventDefault();
            return;
          }
          e.dataTransfer.setData(
            "application/x-aether-sftp",
            JSON.stringify({ source: kind, entry }),
          );
          e.dataTransfer.effectAllowed = "copy";
        }}
        onDoubleClick={() => {
          if (entry.isDir) {
            onNavigate(entry.path);
          } else if (kind === "remote" && onPreview) {
            onPreview(entry);
          } else if (onTransferAction && !isDriveRoot) {
            onTransferAction(entry);
          }
        }}
        className="group relative flex items-center gap-2 px-3 text-[12.5px] hover:bg-[var(--bg-surface-hover)] cursor-default select-none"
        style={{
          height: ROW_HEIGHT,
          background: selected ? "var(--accent-soft)" : undefined,
          borderTop: showDivider ? "1px solid var(--border-subtle)" : undefined,
        }}
      >
        {isDriveRoot ? (
          <span className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <button
            type="button"
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleSelect(entry.path, true, e.shiftKey);
            }}
            className="w-3.5 h-3.5 rounded-[4px] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            style={{
              background: selected ? "var(--accent)" : "transparent",
              border: `1px solid ${selected ? "var(--accent)" : "var(--border-default)"}`,
              color: "#ffffff",
            }}
            aria-label={`Select ${entry.name}`}
            aria-pressed={selected}
          >
            {selected && <Check size={9} strokeWidth={3} />}
          </button>
        )}

        <span
          draggable={!isDriveRoot}
          className={isDriveRoot ? "shrink-0" : "shrink-0 cursor-grab active:cursor-grabbing"}
          title={isDriveRoot ? undefined : kind === "local" ? uploadLabel : downloadLabel}
          style={{
            color: entry.isDir ? "var(--status-warning)" : "var(--text-secondary)",
          }}
        >
          {entry.isDir ? <Folder size={15} /> : <File size={14} />}
        </span>

        <span className="flex-1 min-w-0 truncate font-medium" title={entry.name}>
          {entry.name}
        </span>

        {!compact && (
          <span
            className="text-[11px] font-mono w-16 text-right shrink-0 hidden @sm:inline"
            style={{ color: "var(--text-muted)" }}
          >
            {entry.isDir ? "—" : formatBytes(entry.size)}
          </span>
        )}

        {!compact && (
          <span
            className="text-[11px] font-mono w-20 text-right shrink-0 hidden @lg:inline"
            style={{ color: "var(--text-muted)" }}
          >
            {entry.permissionsDisplay}
          </span>
        )}

        {/* Row quick hover/focus/touch actions */}
        <div
          onDoubleClick={(e) => e.stopPropagation()}
          className={`flex items-center justify-end gap-0.5 pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100 shrink-0 transition-opacity ${
            kind === "remote" ? "w-[116px] [@media(hover:hover)]:@max-sm:absolute [@media(hover:hover)]:@max-sm:right-2 [@media(hover:hover)]:@max-sm:bg-[var(--bg-surface-solid)] [@media(hover:hover)]:@max-sm:rounded-md" : "w-6"
          }`}
        >
          {onTransferAction && !isDriveRoot && (
            <button
              type="button"
              onClick={() => onTransferAction(entry)}
              className="btn-ghost p-1 rounded"
              title={kind === "local" ? uploadLabel : downloadLabel}
            >
              {kind === "local" ? (
                <ArrowUpFromLine size={13} style={{ color: "var(--accent)" }} />
              ) : (
                <ArrowDownToLine size={13} style={{ color: "var(--status-info)" }} />
              )}
            </button>
          )}

          {kind === "remote" && !entry.isDir && onPreview && (
            <button
              type="button"
              onClick={() => onPreview(entry)}
              className="btn-ghost p-1 rounded"
              title={previewLabel}
            >
              <FileCode2 size={13} />
            </button>
          )}

          {kind === "remote" && onRename && (
            <button
              type="button"
              onClick={() => onRename(entry)}
              className="btn-ghost p-1 rounded"
              title={renameLabel}
            >
              <Edit3 size={13} />
            </button>
          )}

          {kind === "remote" && onChmod && (
            <button
              type="button"
              onClick={() => onChmod(entry)}
              className="btn-ghost p-1 rounded"
              title={chmodLabel}
            >
              <Shield size={13} />
            </button>
          )}

          {kind === "remote" && onDelete && (
            <button
              type="button"
              onClick={() => {
                const msg = formatMessage(deleteConfirmTpl, { name: entry.name });
                void requestConfirm({
                  title: deleteLabel,
                  highlightTarget: entry.name,
                  message: msg,
                  confirmLabel: deleteLabel,
                  variant: "delete",
                  danger: true,
                }).then((ok) => {
                  if (ok) onDelete(entry);
                });
              }}
              className="btn-ghost p-1 rounded hover:text-rose-400"
              title={deleteLabel}
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>
    );
  },
);

export const FilePane: React.FC<FilePaneProps> = memo(
  ({
    kind,
    sessionKey,
    title,
    listing,
    loading,
    showHidden,
    compact = false,
    externalDragOver = false,
    paneRef,
    onToggleHidden,
    onNavigate,
    onRefresh,
    onTransferAction,
    onBatchTransfer,
    onBatchDelete,
    onUploadPickedFiles,
    onPasteFiles,
    onMkdir,
    onRename,
    onChmod,
    onDelete,
    onPreview,
    onDropEntry,
  }) => {
    const locale = useAppStore((s) => s.settings.locale);
    const t = getDictionary(locale);
    const isZh = locale === "zh-CN";
    const { show: showContextMenu } = useContextMenu();

    const [pathDraft, setPathDraft] = useState<string | null>(null);
    const [filter, setFilter] = useState("");
    const [dragOver, setDragOver] = useState(false);
    const [sortCol, setSortCol] = useState<SortColumn>("name");
    const [sortDesc, setSortDesc] = useState(false);

    // Lightweight virtualized scroll window for large directories (>100 rows)
    const [scrollTop, setScrollTop] = useState(0);
    const [viewportHeight, setViewportHeight] = useState(480);

    const listRef = useRef<HTMLDivElement | null>(null);
    const currentPath = listing?.path ?? "";

    // Reset scroll, filter & selection when entering a new directory or switching sessions
    useEffect(() => {
      if (listRef.current) {
        listRef.current.scrollTop = 0;
      }
      setScrollTop(0);
      setFilter("");
    }, [currentPath, sessionKey]);

    // Track viewport height for windowed slicing
    useEffect(() => {
      const el = listRef.current;
      if (!el) return;
      const updateHeight = () => {
        if (el.clientHeight > 0) setViewportHeight(el.clientHeight);
      };
      updateHeight();
      const ro = new ResizeObserver(updateHeight);
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    const crumbs = useMemo(
      () => buildBreadcrumbs(kind, currentPath, isZh ? "磁盘驱动器" : "Drives"),
      [kind, currentPath, isZh],
    );

    const entries = useMemo(() => {
      const raw = listing?.entries ?? [];
      const q = filter.trim().toLowerCase();
      const filtered = raw.filter((entry) => {
        if (!showHidden && entry.name.startsWith(".")) return false;
        if (q && !entry.name.toLowerCase().includes(q)) return false;
        return true;
      });
      return [...filtered].sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        let cmp = 0;
        if (sortCol === "size") {
          cmp = a.size - b.size;
        } else if (sortCol === "permissions") {
          cmp = (a.permissions ?? 0) - (b.permissions ?? 0);
        } else {
          cmp = a.name.toLowerCase().localeCompare(b.name.toLowerCase());
        }
        return sortDesc ? -cmp : cmp;
      });
    }, [listing, showHidden, filter, sortCol, sortDesc]);

    const toggleSort = (col: SortColumn) => {
      if (sortCol === col) {
        setSortDesc((v) => !v);
      } else {
        setSortCol(col);
        setSortDesc(col !== "name");
      }
    };

    const isDriveRoot = kind === "local" && currentPath === "__roots__";
    const selection = useFileSelection(entries, isDriveRoot, currentPath, sessionKey);
    const selectedPaths = selection.selected;

    const selectedEntries = useMemo(
      () => entries.filter((e) => selectedPaths.has(e.path)),
      [entries, selectedPaths],
    );

    const openContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement;
      const row = target.closest<HTMLElement>("[data-file-row]");
      const entry = row ? entries.find((item) => item.path === row.dataset.fileRow) : undefined;
      if (!entry && isMobilePlatform()) {
        event.preventDefault();
        return;
      }
      const activeEntries = entry && selectedPaths.has(entry.path) && selectedEntries.length > 0
        ? selectedEntries
        : entry
          ? [entry]
          : selectedEntries;
      const items = [] as Parameters<typeof showContextMenu>[1];
      if (entry) {
        if (entry.isDir) {
          items.push({ label: t.contextMenu.openFolder, icon: FolderOpen, onSelect: () => onNavigate(entry.path) });
        } else if (kind === "remote" && onPreview) {
          items.push({ label: t.contextMenu.openFile, icon: FileCode2, onSelect: () => onPreview(entry) });
        }
        if (onTransferAction && !isDriveRoot) {
          items.push({
            label: kind === "local" ? t.sftp.upload : t.sftp.download,
            icon: kind === "local" ? ArrowUpFromLine : ArrowDownToLine,
            onSelect: () => onTransferAction(entry),
          });
        }
        items.push({
          label: t.contextMenu.copyPath,
          icon: Copy,
          onSelect: async () => {
            try {
              await clipboardBridge.writeText(entry.path);
              useAppStore.getState().pushToast("success", t.contextMenu.copiedPath);
            } catch (error) {
              useAppStore.getState().pushToast("error", String(error));
            }
          },
        });
      }
      if (onPasteFiles && kind === "remote") {
        items.push({ separator: true });
        items.push({ label: t.contextMenu.pasteFiles, icon: ClipboardPaste, shortcut: "Ctrl+V", onSelect: onPasteFiles });
      }
      if (activeEntries.length > 1 && onBatchTransfer) {
        items.push({ separator: true });
        items.push({ label: kind === "local" ? t.sftp.upload : t.sftp.download, icon: kind === "local" ? ArrowUpFromLine : ArrowDownToLine, onSelect: () => onBatchTransfer(activeEntries) });
      }
      if (onBatchDelete && kind === "remote" && activeEntries.length > 0) {
        items.push({ label: t.common.delete, icon: Trash2, onSelect: () => {
          void requestConfirm({
            title: t.common.delete,
            message: isZh
              ? `确认删除选中的 ${activeEntries.length} 个远程项目？此操作不可撤销。`
              : `Delete ${activeEntries.length} selected remote items? This cannot be undone.`,
            confirmLabel: t.common.delete,
            variant: "delete",
            danger: true,
          }).then((ok) => { if (ok) onBatchDelete(activeEntries); });
        } });
      }
      items.push({ separator: true });
      items.push({ label: t.contextMenu.selectAllFiles, icon: Check, onSelect: selection.selectAll });
      if (onToggleHidden) {
        items.push({ label: showHidden ? t.contextMenu.hideHidden : t.contextMenu.showHidden, icon: showHidden ? EyeOff : Eye, onSelect: onToggleHidden });
      }
      items.push({ label: t.common.refresh, icon: RefreshCw, onSelect: onRefresh });
      showContextMenu(event, items, t.contextMenu.actions);
    };

    const handlePathKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter" && pathDraft !== null) {
        const next = pathDraft.trim();
        setPathDraft(null);
        if (next) onNavigate(next);
      } else if (e.key === "Escape") {
        setPathDraft(null);
      }
    };

    const isVirtualized = entries.length > VIRTUAL_THRESHOLD;

    useEffect(() => {
      if (listRef.current) {
        listRef.current.scrollTop = 0;
      }
      setScrollTop(0);
    }, [filter, showHidden, sortCol, sortDesc, isVirtualized]);

    const startIdx = isVirtualized
      ? Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN)
      : 0;
    const endIdx = isVirtualized
      ? Math.min(
          entries.length,
          Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN,
        )
      : entries.length;
    const visibleEntries = entries.slice(startIdx, endIdx);
    const padTop = isVirtualized ? startIdx * ROW_HEIGHT : 0;
    const padBottom = isVirtualized
      ? Math.max(0, (entries.length - endIdx) * ROW_HEIGHT)
      : 0;

    const isDragHighlighted = dragOver || externalDragOver;

    return (
      <div
        ref={paneRef}
        data-sftp-pane={kind}
        data-session={sessionKey}
        onKeyDown={(e) => {
          if (!onPasteFiles || (e.target as Element).closest("input,textarea,select,[contenteditable]")) return;
          if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "v") {
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat) onPasteFiles();
          }
        }}
        onPaste={(e) => {
          if (!onPasteFiles || (e.target as Element).closest("input,textarea,select,[contenteditable]")) return;
          if (!e.clipboardData.types.includes("Files")) return;
          e.preventDefault();
          e.stopPropagation();
          onPasteFiles();
        }}
        className="@container relative flex flex-col h-full min-h-0 surface-card overflow-hidden"
        style={{
          outline: isDragHighlighted ? "2px dashed var(--accent)" : "none",
          outlineOffset: "-2px",
        }}
        onDragOver={(e) => {
          if (!onDropEntry) return;
          e.preventDefault();
          if (!dragOver) setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDragOver(false);
          }
        }}
        onDrop={(e) => {
          setDragOver(false);
          if (!onDropEntry) return;
          e.preventDefault();
          const raw = e.dataTransfer.getData("application/x-aether-sftp");
          if (!raw) return;
          try {
            const parsed = JSON.parse(raw) as {
              source: "local" | "remote";
              entry: FileEntry;
            };
            if (parsed.source !== kind) {
              onDropEntry(parsed);
            }
          } catch {
            // ignore malformed payload
          }
        }}
        onContextMenu={openContextMenu}
      >
        {/* Pane Header */}
        <div
          className="px-3 py-2 flex items-center justify-between gap-2 shrink-0"
          style={{ borderBottom: "1px solid var(--border-subtle)" }}
        >
          <span className="text-[12.5px] font-semibold tracking-tight truncate">
            {title}
          </span>

          <div className="flex items-center gap-0.5 shrink-0">
            {onPasteFiles && (
              <button
                type="button"
                onClick={onPasteFiles}
                disabled={!listing || loading}
                className="btn-ghost p-1.5 rounded"
                title={`${t.sftp.pasteFiles} (Ctrl+V)`}
                aria-label={t.sftp.pasteFiles}
              >
                <ClipboardPaste size={14} />
              </button>
            )}
            {kind === "remote" && onUploadPickedFiles && (
              <button
                type="button"
                onClick={onUploadPickedFiles}
                className="btn-ghost p-1.5 rounded"
                title={t.sftp.upload}
              >
                <ArrowUpFromLine size={14} style={{ color: "var(--accent)" }} />
              </button>
            )}
            {kind === "remote" && onMkdir && (
              <button
                type="button"
                onClick={onMkdir}
                className="btn-ghost p-1.5 rounded"
                title={t.sftp.newFolder}
              >
                <FolderPlus size={14} />
              </button>
            )}
            <button
              type="button"
              onClick={onToggleHidden}
              className="btn-ghost p-1.5 rounded"
              title={t.sftp.showHidden}
            >
              {showHidden ? <Eye size={14} /> : <EyeOff size={14} />}
            </button>
            <button
              type="button"
              onClick={onRefresh}
              className="btn-ghost p-1.5 rounded"
              title={t.common.refresh}
            >
              <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        {/* Clickable Breadcrumb + Editable Path Bar + Inline Search */}
        <div
          className="relative px-2.5 py-2 flex items-center gap-1.5 shrink-0"
          style={{
            borderBottom: "1px solid var(--border-subtle)",
            background: "var(--bg-surface-hover)",
          }}
        >
          <button
            type="button"
            disabled={!listing?.parent}
            onClick={() => listing?.parent && onNavigate(listing.parent)}
            className="btn-ghost p-1.5 rounded shrink-0"
            title={isZh ? "上级目录" : "Parent directory"}
          >
            <ArrowUp size={13} />
          </button>

          {pathDraft !== null ? (
            <input
              autoFocus
              className="aether-input py-1 px-2 text-[12px] font-mono flex-1 min-w-0"
              value={pathDraft}
              onBlur={() => setPathDraft(null)}
              onChange={(e) => setPathDraft(e.target.value)}
              onKeyDown={handlePathKey}
            />
          ) : (
            <div
              onClick={() =>
                setPathDraft(currentPath === "__roots__" ? "" : currentPath)
              }
              className="aether-input py-1 px-2 text-[12px] font-mono flex-1 min-w-0 flex items-center gap-0.5 overflow-x-auto whitespace-nowrap cursor-text"
              title={currentPath}
            >
              {crumbs.length === 0 ? (
                <span style={{ color: "var(--text-muted)" }}>—</span>
              ) : (
                crumbs.map((c, idx) => {
                  const isLast = idx === crumbs.length - 1;
                  return (
                    <React.Fragment key={c.path}>
                      {idx > 0 && (
                        <ChevronRight
                          size={11}
                          className="shrink-0 opacity-45"
                        />
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!isLast) onNavigate(c.path);
                        }}
                        className={`px-1 rounded transition-colors cursor-pointer ${
                          isLast ? "font-semibold" : "hover:bg-[var(--bg-surface-hover)]"
                        }`}
                        style={{
                          color: isLast
                            ? "var(--text-primary)"
                            : "var(--text-secondary)",
                        }}
                      >
                        {c.label}
                      </button>
                    </React.Fragment>
                  );
                })
              )}
            </div>
          )}

          {!compact && (
            <div className="relative w-28 @md:w-36 shrink-0 hidden @sm:block">
              <span
                className="aether-input-icon left-2 text-[var(--text-muted)]"
                aria-hidden="true"
              >
                <Search size={12} />
              </span>
              <input
                className="aether-input py-1 pl-7 pr-2 text-[11.5px]"
                placeholder={t.common.search}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </div>
          )}

          {loading && (
            <div
              className="absolute left-0 right-0 bottom-0 h-[2px] overflow-hidden pointer-events-none"
              style={{ background: "transparent" }}
            >
              <div
                className="h-full w-1/3 rounded-full animate-pulse"
                style={{
                  background: "var(--accent)",
                  boxShadow: "0 0 8px var(--accent)",
                }}
              />
            </div>
          )}
        </div>

        {/* Column Sort Bar / Multi-select Batch Bar */}
        {selectedEntries.length > 0 ? (
          <div
            className="h-8 px-3 flex items-center justify-between gap-2 text-[11.5px] shrink-0"
            style={{
              background: "var(--accent-soft)",
              borderBottom: "1px solid var(--accent-border)",
            }}
          >
            <span className="font-medium" style={{ color: "var(--accent)" }}>
              {isZh
                ? `已选择 ${selectedEntries.length} 项`
                : `${selectedEntries.length} selected`}
            </span>
            <div className="flex items-center gap-1.5">
              {onBatchTransfer && (
                <button
                  type="button"
                  onClick={() => {
                    onBatchTransfer(selectedEntries);
                    selection.clear();
                  }}
                  className="btn-subtle py-0.5 px-2 text-[11px]"
                >
                  {kind === "local" ? (
                    <ArrowUpFromLine size={11.5} />
                  ) : (
                    <ArrowDownToLine size={11.5} />
                  )}
                  <span>{kind === "local" ? t.sftp.upload : t.sftp.download}</span>
                </button>
              )}
              {kind === "remote" && onBatchDelete && (
                <button
                  type="button"
                  onClick={() => {
                    void requestConfirm({
                      title: t.common.delete,
                      message: isZh
                        ? `确认删除选中的 ${selectedEntries.length} 个远程项目？此操作不可撤销。`
                        : `Delete ${selectedEntries.length} selected remote items? This cannot be undone.`,
                      confirmLabel: t.common.delete,
                      variant: "delete",
                      danger: true,
                    }).then((ok) => {
                      if (ok) {
                        onBatchDelete(selectedEntries);
                        selection.clear();
                      }
                    });
                  }}
                  className="btn-danger py-0.5 px-2 text-[11px]"
                >
                  <Trash2 size={11.5} />
                  <span>{t.common.delete}</span>
                </button>
              )}
              <button
                type="button"
                onClick={selection.clear}
                className="btn-ghost p-0.5 rounded"
                title={t.common.cancel}
              >
                <X size={12} />
              </button>
            </div>
          </div>
        ) : (
          <div
            className="h-8 px-3 flex items-center gap-2 text-[10.5px] font-medium uppercase shrink-0"
            style={{
              color: "var(--text-muted)",
              borderBottom: "1px solid var(--border-subtle)",
            }}
          >
            <span className="w-3.5 shrink-0" aria-hidden="true" />
            <span className="w-[15px] shrink-0" aria-hidden="true" />
            <button
              type="button"
              onClick={() => toggleSort("name")}
              className="flex-1 min-w-0 text-left inline-flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]"
            >
              <span>{t.sftp.name}</span>
              {sortCol === "name" &&
                (sortDesc ? <ArrowDown size={10} /> : <ArrowUp size={10} />)}
            </button>
            {!compact && (
              <button
                type="button"
                onClick={() => toggleSort("size")}
                className="w-16 text-right hidden @sm:inline-flex items-center justify-end gap-1 cursor-pointer hover:text-[var(--text-primary)] shrink-0"
              >
                <span>{t.sftp.size}</span>
                {sortCol === "size" &&
                  (sortDesc ? <ArrowDown size={10} /> : <ArrowUp size={10} />)}
              </button>
            )}
            {!compact && (
              <button
                type="button"
                onClick={() => toggleSort("permissions")}
                className="w-20 text-right hidden @lg:inline-flex items-center justify-end gap-1 cursor-pointer hover:text-[var(--text-primary)] shrink-0"
              >
                <span>{t.sftp.permissions}</span>
                {sortCol === "permissions" &&
                  (sortDesc ? <ArrowDown size={10} /> : <ArrowUp size={10} />)}
              </button>
            )}
            {!compact && (
              <span
                className={`shrink-0 ${kind === "remote" ? "w-[116px] [@media(hover:hover)]:@max-sm:hidden" : "w-6"}`}
                aria-hidden="true"
              />
            )}
          </div>
        )}

        {/* File Rows (Virtualized when >100 items) */}
        <div
          ref={listRef}
          data-file-list
          {...selection.listEvents}
          tabIndex={0}
          role="group"
          aria-label={title}
          onScroll={(e) => {
            if (isVirtualized) {
              setScrollTop(e.currentTarget.scrollTop);
            }
          }}
          className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-[var(--accent)]"
        >
          {selection.box && (
            <div
              aria-hidden
              className="pointer-events-none absolute z-10 border border-[var(--accent)] bg-[var(--accent-soft)]"
              style={selection.box}
            />
          )}
          {!listing && loading ? (
            <div
              className="py-10 text-center text-[12.5px]"
              style={{ color: "var(--text-muted)" }}
            >
              {t.common.loading}
            </div>
          ) : entries.length === 0 ? (
            <div
              className="py-14 px-4 flex flex-col items-center justify-center gap-2 text-center text-[12.5px]"
              style={{ color: "var(--text-muted)" }}
            >
              <Folder size={22} strokeWidth={1.5} className="opacity-35" />
              <span>{t.common.empty}</span>
            </div>
          ) : (
            <div
              style={{
                paddingTop: padTop,
                paddingBottom: padBottom,
              }}
            >
              {visibleEntries.map((entry, idx) => (
                <FileRow
                  key={entry.path}
                  entry={entry}
                  showDivider={startIdx + idx > 0}
                  kind={kind}
                  isDriveRoot={isDriveRoot}
                  compact={compact}
                  selected={selectedPaths.has(entry.path)}
                  onToggleSelect={selection.select}
                  uploadLabel={t.sftp.upload}
                  downloadLabel={t.sftp.download}
                  previewLabel={t.sftp.previewEdit}
                  renameLabel={t.sftp.rename}
                  chmodLabel={t.sftp.chmod}
                  deleteLabel={t.common.delete}
                  deleteConfirmTpl={t.sftp.deleteConfirm}
                  onNavigate={onNavigate}
                  onTransferAction={onTransferAction}
                  onPreview={onPreview}
                  onRename={onRename}
                  onChmod={onChmod}
                  onDelete={onDelete}
                />
              ))}
            </div>
          )}
        </div>

        {/* Luminous Liquid Glass Drop Overlay (ONLY appears while actively dragging files over pane) */}
        {isDragHighlighted && kind === "remote" && (
          <div
            className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2.5 p-6 text-center pointer-events-none"
            style={{
              background: "var(--bg-elevated)",
              opacity: 0.96,
            }}
          >
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center"
              style={{
                background: "var(--accent-soft)",
                color: "var(--accent)",
                border: "1px solid var(--accent-border)",
              }}
            >
              <UploadCloud size={22} />
            </div>
            <div className="text-[13.5px] font-semibold">
              {isZh ? "松开鼠标即可上传" : "Drop to upload"}
            </div>
            <div
              className="text-[11.5px] font-mono max-w-full truncate px-2.5 py-0.5 rounded-md"
              style={{
                background: "var(--bg-input)",
                color: "var(--text-secondary)",
              }}
            >
              {currentPath || "/"}
            </div>
          </div>
        )}
      </div>
    );
  },
);
