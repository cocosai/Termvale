import React, { useEffect, useRef, useState } from "react";
import { Edit3, FolderPlus, Shield } from "lucide-react";
import { getDictionary } from "../../i18n";
import { useAppStore } from "../../store/useAppStore";
import type { FileEntry } from "../../types/api";
import { GlassCheckbox } from "../common/GlassControls";
import { Modal } from "../common/Modal";

function isValidEntryName(name: string): boolean {
  return name.length > 0 && name !== "." && name !== ".." && !/[\\/\0]/.test(name);
}

/* ============================================================================
   1. ChmodModal — Interactive 3x3 POSIX Permission Matrix + Octal Sync
   ============================================================================ */

interface ChmodModalProps {
  entry: FileEntry | null;
  onClose: () => void;
  onApply: (entry: FileEntry, modeOctal: number) => Promise<void>;
}

const CHMOD_PRESETS = [
  { mode: 0o644, label: "644", hintZh: "文件默认", hintEn: "Default file" },
  { mode: 0o755, label: "755", hintZh: "目录/可执行", hintEn: "Dir / Exec" },
  { mode: 0o600, label: "600", hintZh: "仅所有者读写", hintEn: "Private key" },
  { mode: 0o700, label: "700", hintZh: "私有目录", hintEn: "Private dir" },
  { mode: 0o777, label: "777", hintZh: "全员可读写执行", hintEn: "Full access" },
];

function formatSymbolic(mode: number, isDir: boolean): string {
  const prefix = isDir ? "d" : "-";
  let out = prefix;
  for (const shift of [6, 3, 0]) {
    const bits = (mode >> shift) & 7;
    out += bits & 4 ? "r" : "-";
    out += bits & 2 ? "w" : "-";
    out += bits & 1 ? "x" : "-";
  }
  return out;
}

export const ChmodModal: React.FC<ChmodModalProps> = ({
  entry,
  onClose,
  onApply,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const t = getDictionary(locale);
  const isZh = locale === "zh-CN";

  const [mode, setMode] = useState<number>(0o644);
  const [octalText, setOctalText] = useState("644");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!entry) return;
    const initial =
      entry.permissions !== null && entry.permissions !== undefined
        ? entry.permissions & 0o777
        : entry.isDir
          ? 0o755
          : 0o644;
    setMode(initial);
    setOctalText(initial.toString(8).padStart(3, "0"));
  }, [entry]);

  const setModeClean = (next: number) => {
    const masked = next & 0o777;
    setMode(masked);
    setOctalText(masked.toString(8).padStart(3, "0"));
  };

  const toggleBit = (bit: number) => {
    setModeClean(mode ^ bit);
  };

  const handleOctalChange = (raw: string) => {
    const clean = raw.replace(/[^0-7]/g, "").slice(0, 3);
    setOctalText(clean);
    if (clean.length > 0) {
      const parsed = parseInt(clean, 8);
      if (!Number.isNaN(parsed)) {
        setMode(parsed & 0o777);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entry || octalText.length !== 3) return;
    setSaving(true);
    try {
      await onApply(entry, mode);
      onClose();
    } catch {
      // Keep modal open on failure so user can adjust permissions; error toast already displayed.
    } finally {
      setSaving(false);
    }
  };

  const rows = [
    { label: isZh ? "所有者 (Owner)" : "Owner", shift: 6 },
    { label: isZh ? "所属组 (Group)" : "Group", shift: 3 },
    { label: isZh ? "其他人 (Others)" : "Others", shift: 0 },
  ];

  const cols = [
    { label: isZh ? "读取 (R)" : "Read (4)", mask: 4 },
    { label: isZh ? "写入 (W)" : "Write (2)", mask: 2 },
    { label: isZh ? "执行 (X)" : "Exec (1)", mask: 1 },
  ];

  return (
    <Modal
      open={entry !== null}
      title={t.sftp.chmod}
      onClose={onClose}
      maxWidth={440}
    >
      {entry && (
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Target File Summary */}
          <div
            className="px-3 py-2 rounded-xl flex items-center justify-between gap-3"
            style={{
              background: "var(--bg-input)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Shield
                size={15}
                className="shrink-0"
                style={{ color: "var(--accent)" }}
              />
              <span className="text-[12.5px] font-mono truncate" title={entry.path}>
                {entry.name}
              </span>
            </div>
            <span
              className="px-2 py-0.5 rounded-md font-mono text-[11.5px] font-semibold shrink-0"
              style={{
                background: "var(--accent-soft)",
                color: "var(--accent)",
              }}
            >
              {formatSymbolic(mode, entry.isDir)}
            </span>
          </div>

          {/* Interactive 3x3 Permission Matrix */}
          <div
            className="rounded-xl overflow-hidden"
            style={{
              background: "var(--bg-input)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div
              className="grid grid-cols-4 px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider"
              style={{
                color: "var(--text-muted)",
                borderBottom: "1px solid var(--border-subtle)",
              }}
            >
              <span>{isZh ? "角色" : "Scope"}</span>
              {cols.map((c) => (
                <span key={c.mask} className="text-center">
                  {c.label}
                </span>
              ))}
            </div>

            {rows.map((row, idx) => (
              <div
                key={row.shift}
                className="grid grid-cols-4 items-center px-3.5 py-2.5 text-[12.5px]"
                style={{
                  borderTop: idx > 0 ? "1px solid var(--border-subtle)" : undefined,
                }}
              >
                <span
                  className="font-medium truncate"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {row.label}
                </span>
                {cols.map((col) => {
                  const bit = col.mask << row.shift;
                  const checked = (mode & bit) !== 0;
                  return (
                    <div key={col.mask} className="flex justify-center">
                      <GlassCheckbox
                        checked={checked}
                        onChange={() => toggleBit(bit)}
                      />
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          {/* Octal Input + One-Click Presets */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <label
                className="text-[12px] font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                {isZh ? "八进制数值" : "Octal Mode"}
              </label>
              <input
                className="aether-input font-mono text-center w-24 py-1.5 text-[13.5px] font-semibold tracking-widest"
                value={octalText}
                maxLength={3}
                onChange={(e) => handleOctalChange(e.target.value)}
                placeholder="755"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {CHMOD_PRESETS.map((p) => {
                const active = mode === p.mode;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setModeClean(p.mode)}
                    className="px-2.5 py-1 rounded-lg text-[11.5px] font-mono cursor-pointer transition-colors"
                    style={{
                      background: active ? "var(--accent-soft)" : "var(--bg-input)",
                      color: active ? "var(--accent)" : "var(--text-secondary)",
                      border: `1px solid ${
                        active ? "var(--accent-border)" : "var(--border-subtle)"
                      }`,
                    }}
                    title={isZh ? p.hintZh : p.hintEn}
                  >
                    {p.label} · {isZh ? p.hintZh : p.hintEn}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="btn-ghost">
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={saving || octalText.length !== 3}
              className="btn-primary"
            >
              <Shield size={13.5} />
              {saving ? t.common.loading : t.common.confirm}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
};

/* ============================================================================
   2. NewFolderModal — Liquid Glass Folder Creation Modal
   ============================================================================ */

interface NewFolderModalProps {
  open: boolean;
  parentPath: string;
  onClose: () => void;
  onCreate: (folderName: string) => Promise<void>;
}

export const NewFolderModal: React.FC<NewFolderModalProps> = ({
  open,
  parentPath,
  onClose,
  onCreate,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const t = getDictionary(locale);
  const isZh = locale === "zh-CN";
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const trimmed = name.trim();
  const invalidName = trimmed.length > 0 && !isValidEntryName(trimmed);

  useEffect(() => {
    if (open) setName("");
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidEntryName(trimmed)) return;
    setSaving(true);
    try {
      await onCreate(trimmed);
      onClose();
    } catch {
      // Keep modal open so user preserves input on server error.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t.sftp.newFolder}
      onClose={onClose}
      maxWidth={400}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div
          className="text-[11.5px] font-mono truncate px-2.5 py-1.5 rounded-lg"
          style={{
            background: "var(--bg-input)",
            color: "var(--text-muted)",
            border: "1px solid var(--border-subtle)",
          }}
          title={parentPath}
        >
          {parentPath}
        </div>
        <div className="space-y-1">
          <input
            autoFocus
            className="aether-input"
            placeholder={t.sftp.folderNamePrompt}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {invalidName && (
            <p className="text-[11.5px]" style={{ color: "var(--status-danger)" }}>
              {isZh
                ? "名称不能包含路径分隔符（/ 或 \\），也不能为 . 或 .."
                : 'Name cannot contain "/" or "\\", nor be "." or "..".'}
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-ghost">
            {t.common.cancel}
          </button>
          <button
            type="submit"
            disabled={saving || !isValidEntryName(trimmed)}
            className="btn-primary"
          >
            <FolderPlus size={14} />
            {saving ? t.common.loading : t.common.confirm}
          </button>
        </div>
      </form>
    </Modal>
  );
};

/* ============================================================================
   3. RenameModal — Liquid Glass File/Folder Rename Modal
   ============================================================================ */

interface RenameModalProps {
  entry: FileEntry | null;
  onClose: () => void;
  onRename: (entry: FileEntry, newName: string) => Promise<void>;
}

export const RenameModal: React.FC<RenameModalProps> = ({
  entry,
  onClose,
  onRename,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const t = getDictionary(locale);
  const isZh = locale === "zh-CN";
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const trimmed = name.trim();
  const invalidName = trimmed.length > 0 && !isValidEntryName(trimmed);

  useEffect(() => {
    if (!entry) return;
    setName(entry.name);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      const dot = entry.isDir ? -1 : entry.name.lastIndexOf(".");
      el.setSelectionRange(0, dot > 0 ? dot : entry.name.length);
    });
  }, [entry]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entry || !isValidEntryName(trimmed)) return;
    if (trimmed === entry.name) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      await onRename(entry, trimmed);
      onClose();
    } catch {
      // Keep modal open so user preserves input on server error.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={entry !== null}
      title={t.sftp.rename}
      onClose={onClose}
      maxWidth={400}
    >
      {entry && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <input
              ref={inputRef}
              className="aether-input font-mono"
              placeholder={t.sftp.renamePrompt}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            {invalidName && (
              <p className="text-[11.5px]" style={{ color: "var(--status-danger)" }}>
                {isZh
                  ? "名称不能包含路径分隔符（/ 或 \\），也不能为 . 或 .."
                  : 'Name cannot contain "/" or "\\", nor be "." or "..".'}
              </p>
            )}
          </div>
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-ghost">
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={saving || !isValidEntryName(trimmed)}
              className="btn-primary"
            >
              <Edit3 size={13.5} />
              {saving ? t.common.loading : t.common.confirm}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
};
