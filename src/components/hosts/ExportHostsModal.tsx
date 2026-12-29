import React, { useEffect, useMemo, useState } from "react";
import { Check, Copy, Download, ShieldCheck } from "lucide-react";
import { clipboardBridge, dialogBridge, isTauriRuntime } from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import type { HostProfile } from "../../types/api";
import { formatHostsExport, type HostExportFormat } from "../../utils/hostExport";
import { Modal } from "../common/Modal";

interface ExportHostsModalProps {
  open: boolean;
  onClose: () => void;
  allHosts: HostProfile[];
  filteredHosts: HostProfile[];
  hasActiveFilter: boolean;
}

const FORMAT_OPTIONS: {
  id: HostExportFormat;
  label: string;
  zhDesc: string;
  enDesc: string;
}[] = [
  { id: "json", label: "JSON (.json)", zhDesc: "结构完整，可无损重导", enDesc: "Structured metadata" },
  { id: "ssh", label: "OpenSSH (config)", zhDesc: "兼容 ~/.ssh/config", enDesc: "Standard ~/.ssh/config" },
  { id: "csv", label: "CSV (.csv)", zhDesc: "表格兼容格式", enDesc: "Spreadsheet table" },
  { id: "yaml", label: "YAML (.yaml)", zhDesc: "Tabby 兼容结构", enDesc: "YAML profile list" },
];

export const ExportHostsModal: React.FC<ExportHostsModalProps> = ({
  open,
  onClose,
  allHosts,
  filteredHosts,
  hasActiveFilter,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const pushToast = useAppStore((s) => s.pushToast);
  const openSettingsTab = useAppStore((s) => s.openSettingsTab);
  const isZh = locale === "zh-CN";

  const [format, setFormat] = useState<HostExportFormat>("json");
  const [scope, setScope] = useState<"all" | "filtered">(
    hasActiveFilter ? "filtered" : "all",
  );
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setScope(hasActiveFilter ? "filtered" : "all");
    setCopied(false);
  }, [open, hasActiveFilter]);

  const targetHosts = scope === "filtered" && hasActiveFilter ? filteredHosts : allHosts;

  const artifact = useMemo(
    () => formatHostsExport(targetHosts, format, allHosts),
    [targetHosts, format, allHosts],
  );

  const handleCopy = async () => {
    try {
      await clipboardBridge.writeText(artifact.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      pushToast(
        "success",
        isZh
          ? `已复制 ${targetHosts.length} 台主机配置`
          : `Copied ${targetHosts.length} hosts`,
      );
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const result = await dialogBridge.saveTextDocument(
        artifact.filename,
        artifact.content,
        {
          extension: artifact.extension,
          mimeType: artifact.mimeType,
        },
      );
      if (result === "saved") {
        pushToast(
          "success",
          isZh
            ? `已导出 ${targetHosts.length} 台主机配置 (${artifact.filename})`
            : `Exported ${targetHosts.length} hosts to ${artifact.filename}`,
        );
        onClose();
      }
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleJumpToVaultBackup = () => {
    onClose();
    openSettingsTab("security");
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isZh ? "导出主机配置" : "Export Host Config"}
      maxWidth={620}
    >
      <div className="space-y-4">
        {hasActiveFilter && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-medium" style={{ color: "var(--text-secondary)" }}>
              {isZh ? "导出范围" : "Scope"}:
            </span>
            <button
              type="button"
              onClick={() => setScope("filtered")}
              className="px-2.5 py-1 rounded-md text-[12px] font-medium cursor-pointer border"
              style={{
                background: scope === "filtered" ? "var(--accent-soft)" : "var(--bg-input)",
                borderColor: scope === "filtered" ? "var(--accent-border)" : "var(--border-subtle)",
                color: scope === "filtered" ? "var(--accent)" : "var(--text-secondary)",
              }}
            >
              {isZh ? `当前筛选 (${filteredHosts.length})` : `Filtered (${filteredHosts.length})`}
            </button>
            <button
              type="button"
              onClick={() => setScope("all")}
              className="px-2.5 py-1 rounded-md text-[12px] font-medium cursor-pointer border"
              style={{
                background: scope === "all" ? "var(--accent-soft)" : "var(--bg-input)",
                borderColor: scope === "all" ? "var(--accent-border)" : "var(--border-subtle)",
                color: scope === "all" ? "var(--accent)" : "var(--text-secondary)",
              }}
            >
              {isZh ? `全部主机 (${allHosts.length})` : `All hosts (${allHosts.length})`}
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {FORMAT_OPTIONS.map((opt) => {
            const active = format === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFormat(opt.id)}
                className="p-2.5 rounded-[10px] text-left cursor-pointer border transition-colors"
                style={{
                  background: active ? "var(--accent-soft)" : "var(--bg-input)",
                  borderColor: active ? "var(--accent-border)" : "var(--border-subtle)",
                }}
              >
                <div
                  className="text-[12.5px] font-semibold"
                  style={{ color: active ? "var(--accent)" : "var(--text-primary)" }}
                >
                  {opt.label}
                </div>
                <div className="text-[11px] mt-0.5 truncate" style={{ color: "var(--text-muted)" }}>
                  {isZh ? opt.zhDesc : opt.enDesc}
                </div>
              </button>
            );
          })}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11.5px]" style={{ color: "var(--text-muted)" }}>
            <span>
              {isZh
                ? `预览内容 · 共 ${targetHosts.length} 台主机`
                : `Preview · ${targetHosts.length} hosts`}
            </span>
            <span className="font-mono">{artifact.filename}</span>
          </div>
          <textarea
            readOnly
            rows={10}
            value={artifact.content}
            className="aether-input font-mono text-[11.5px] leading-relaxed resize-none"
          />
        </div>

        <div
          className="px-3 py-2.5 rounded-[10px] flex flex-wrap items-center justify-between gap-2 text-[11.5px]"
          style={{
            background: "var(--bg-input)",
            border: "1px solid var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <ShieldCheck size={15} style={{ color: "var(--status-success)" }} className="shrink-0" />
            <span>
              {isZh
                ? "常规配置导出不含明文密码与私钥；若需含密码与密钥的完整迁移，请使用加密备份。"
                : "Plain config exports omit passwords and private keys. Use Encrypted Backup for full secret migration."}
            </span>
          </div>
          {isTauriRuntime() && (
            <button
              type="button"
              onClick={handleJumpToVaultBackup}
              className="text-[11.5px] font-medium cursor-pointer shrink-0 hover:underline"
              style={{ color: "var(--accent)" }}
            >
              {isZh ? "前往加密备份 →" : "Encrypted Backup →"}
            </button>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost"
          >
            {isZh ? "取消" : "Cancel"}
          </button>
          <button
            type="button"
            disabled={targetHosts.length === 0}
            onClick={() => void handleCopy()}
            className="btn-subtle"
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            <span>{isZh ? (copied ? "已复制" : "复制内容") : copied ? "Copied" : "Copy"}</span>
          </button>
          <button
            type="button"
            disabled={targetHosts.length === 0 || saving}
            onClick={() => void handleSave()}
            className="btn-primary"
          >
            <Download size={14} />
            <span>
              {saving
                ? isZh
                  ? "保存中..."
                  : "Saving..."
                : isZh
                  ? "导出文件"
                  : "Export File"}
            </span>
          </button>
        </div>
      </div>
    </Modal>
  );
};
