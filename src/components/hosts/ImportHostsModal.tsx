import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  Check,
  ClipboardPaste,
  FileCode2,
  FolderOpen,
  KeyRound,
  Laptop,
  Lock,
  Sparkles,
  Terminal,
  Upload,
} from "lucide-react";
import { formatMessage, getDictionary } from "../../i18n";
import {
  apiBridge,
  dialogBridge,
  hasAndroidDocumentBridge,
  isDesktopRuntime,
  isTauriRuntime,
} from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import { useHostStore } from "../../store/useHostStore";
import type { ImportHostCandidate } from "../../types/api";
import { detectHostBadges } from "../../utils/hostBadges";
import { formatHostDisplayAddress } from "../../utils/hostDisplay";
import { ProviderBadge } from "../common/BrandIcons";
import { GlassCheckbox } from "../common/GlassControls";
import { HostIpToggle } from "../common/HostIpToggle";
import { Modal } from "../common/Modal";

interface ImportHostsModalProps {
  open: boolean;
  onClose: () => void;
}

interface SupportedFileType {
  ext: string;
  labelZh: string;
  labelEn: string;
  tint: string;
}

const SUPPORTED_FILE_TYPES: SupportedFileType[] = [
  {
    ext: "config",
    labelZh: "SSH 配置文件",
    labelEn: "SSH Config",
    tint: "#f43f5e",
  },
  {
    ext: ".json",
    labelZh: "JSON 配置文件",
    labelEn: "JSON Config",
    tint: "#38bdf8",
  },
  {
    ext: ".csv",
    labelZh: "CSV 表格文件",
    labelEn: "CSV Table",
    tint: "#22c55e",
  },
  {
    ext: ".yaml / .yml",
    labelZh: "YAML 配置文件",
    labelEn: "YAML Config",
    tint: "#a78bfa",
  },
  {
    ext: ".xsh",
    labelZh: "XSH 会话文件",
    labelEn: "XSH Session",
    tint: "#60a5fa",
  },
  {
    ext: ".ini / .mxtsessions",
    labelZh: "INI / 会话书签",
    labelEn: "INI / Bookmarks",
    tint: "#f59e0b",
  },
  {
    ext: ".sessions / .nedb",
    labelZh: "会话数据文件",
    labelEn: "Session Data",
    tint: "#818cf8",
  },
  {
    ext: ".reg",
    labelZh: "REG 导出文件",
    labelEn: "Registry Export",
    tint: "#fb7185",
  },
];

const ALL_IMPORT_EXTENSIONS = [
  "config",
  "json",
  "csv",
  "yaml",
  "yml",
  "xsh",
  "mxtsessions",
  "ini",
  "sessions",
  "nedb",
  "reg",
  "txt",
];

function extractBaseName(path: string): string {
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

export const ImportHostsModal: React.FC<ImportHostsModalProps> = ({
  open,
  onClose,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const pushToast = useAppStore((s) => s.pushToast);
  const importSshConfig = useHostStore((s) => s.importSshConfig);
  const commitImportHosts = useHostStore((s) => s.commitImportHosts);
  const t = getDictionary(locale);
  const isZh = locale === "zh-CN";

  const [step, setStep] = useState<"source" | "paste" | "preview">("source");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [committing, setCommitting] = useState(false);

  const [pasteText, setPasteText] = useState("");
  const [candidates, setCandidates] = useState<ImportHostCandidate[]>([]);
  const [batchId, setBatchId] = useState<string>("");
  const [selectedIdx, setSelectedIdx] = useState<Set<number>>(new Set());
  const [overrideGroup, setOverrideGroup] = useState("");
  const [sourceSummary, setSourceSummary] = useState("");
  const [showPreviewIps, setShowPreviewIps] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep("source");
    setCandidates([]);
    setBatchId("");
    setSelectedIdx(new Set());
    setOverrideGroup("");
    setPasteText("");
    setShowPreviewIps(false);
  }, [open]);

  const applyPreview = (
    list: ImportHostCandidate[],
    label: string,
    warnings: string[],
    nextBatchId: string,
  ) => {
    if (list.length === 0) {
      pushToast(
        "warning",
        warnings[0] ||
          (isZh
            ? "未识别到可导入的 SSH 主机记录，请检查所选文件或内容。"
            : "No SSH hosts found in the selected file or text."),
      );
      return;
    }
    setCandidates(list);
    setBatchId(nextBatchId);
    const initial = new Set<number>();
    list.forEach((c, idx) => {
      if (!c.alreadyExists) initial.add(idx);
    });
    if (initial.size === 0) {
      list.forEach((_, idx) => initial.add(idx));
    }
    setSelectedIdx(initial);
    setSourceSummary(label);
    setStep("preview");
  };

  const handleQuickImportSshConfig = async () => {
    setCommitting(true);
    try {
      const added = await importSshConfig();
      pushToast(
        "success",
        formatMessage(t.hosts.importedCount, { count: added.length }),
      );
      onClose();
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setCommitting(false);
    }
  };

  const handlePickFiles = async () => {
    try {
      if (hasAndroidDocumentBridge() || !isTauriRuntime()) {
        const picked = await dialogBridge.openTextDocument();
        if (!picked) return;
        setLoadingPreview(true);
        const res = await apiBridge.previewImportText("auto", picked.content);
        applyPreview(res.candidates, picked.name, res.warnings, res.batchId);
        return;
      }
      const files = await dialogBridge.pickImportFiles(ALL_IMPORT_EXTENSIONS);
      if (files.length === 0) return;
      setLoadingPreview(true);
      const res = await apiBridge.previewImportPaths("auto", files);
      const label =
        files.length === 1
          ? extractBaseName(files[0])
          : isZh
            ? `${files.length} 个文件`
            : `${files.length} files`;
      applyPreview(res.candidates, label, res.warnings, res.batchId);
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setLoadingPreview(false);
    }
  };

  const handlePickDirectory = async () => {
    try {
      const dir = await dialogBridge.pickDirectory();
      if (!dir) return;
      setLoadingPreview(true);
      const res = await apiBridge.previewImportPaths("auto", [dir]);
      applyPreview(res.candidates, extractBaseName(dir), res.warnings, res.batchId);
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleParsePaste = async () => {
    if (!pasteText.trim()) return;
    setLoadingPreview(true);
    try {
      const res = await apiBridge.previewImportText("auto", pasteText);
      applyPreview(
        res.candidates,
        isZh ? "粘贴文本" : "Pasted Content",
        res.warnings,
        res.batchId,
      );
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setLoadingPreview(false);
    }
  };

  const toggleIndex = (idx: number) => {
    setSelectedIdx((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const handleSelectAll = (onlyNew: boolean) => {
    const next = new Set<number>();
    candidates.forEach((c, idx) => {
      if (!onlyNew || !c.alreadyExists) next.add(idx);
    });
    setSelectedIdx(next);
  };

  const handleCommit = async () => {
    const selectedIndices = candidates
      .map((_, idx) => idx)
      .filter((idx) => selectedIdx.has(idx));
    const chosen = selectedIndices.map((idx) => candidates[idx]);
    if (chosen.length === 0) return;
    setCommitting(true);
    try {
      const added = await commitImportHosts(
        chosen,
        overrideGroup.trim() || null,
        batchId || null,
        batchId ? selectedIndices : null,
      );
      pushToast(
        "success",
        isZh
          ? `已成功导入 ${added.length} 台主机`
          : `Successfully imported ${added.length} host(s)`,
      );
      onClose();
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setCommitting(false);
    }
  };

  const duplicateCount = candidates.filter((c) => c.alreadyExists).length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isZh ? "导入主机配置" : "Import Hosts"}
      subtitle={
        step === "source"
          ? isDesktopRuntime()
            ? isZh
              ? "选择配置文件、目录或粘贴文本，自动识别格式并在预览确认后导入"
              : "Choose config files, a folder, or paste text — auto-detected and previewed before import"
            : isZh
              ? "选择配置文件或粘贴文本，自动识别格式并在预览确认后导入"
              : "Choose a config file or paste text — auto-detected and previewed before import"
          : step === "paste"
            ? isZh
              ? "直接粘贴配置文本，自动识别格式并解析主机信息"
              : "Paste raw config text to auto-detect format and preview hosts"
            : `${sourceSummary} · ${
                isZh
                  ? `共识别 ${candidates.length} 台${duplicateCount > 0 ? `（${duplicateCount} 台已存在）` : ""}`
                  : `${candidates.length} detected${duplicateCount > 0 ? ` (${duplicateCount} existing)` : ""}`
              }`
      }
      maxWidth={580}
      footer={
        step === "preview" ? (
          <div className="w-full flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStep("source")}
              className="btn-ghost text-[12.5px]"
            >
              <ArrowLeft size={13.5} />
              <span>{isZh ? "重新选择" : "Back"}</span>
            </button>
            <div className="flex items-center gap-2">
              <span
                className="text-[12px] font-mono"
                style={{ color: "var(--text-muted)" }}
              >
                {isZh
                  ? `已选 ${selectedIdx.size} / ${candidates.length}`
                  : `${selectedIdx.size} / ${candidates.length} selected`}
              </span>
              <button
                type="button"
                disabled={selectedIdx.size === 0 || committing}
                onClick={() => void handleCommit()}
                className="btn-primary text-[12.5px]"
              >
                <Check size={14} />
                <span>
                  {committing
                    ? isZh
                      ? "导入中..."
                      : "Importing..."
                    : isZh
                      ? `确认导入 (${selectedIdx.size})`
                      : `Import (${selectedIdx.size})`}
                </span>
              </button>
            </div>
          </div>
        ) : step === "paste" ? (
          <div className="w-full flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setStep("source")}
              className="btn-ghost text-[12.5px]"
            >
              <ArrowLeft size={13.5} />
              <span>{isZh ? "返回" : "Back"}</span>
            </button>
            <button
              type="button"
              disabled={!pasteText.trim() || loadingPreview}
              onClick={() => void handleParsePaste()}
              className="btn-primary text-[12.5px]"
            >
              <Sparkles size={13.5} />
              <span>{isZh ? "解析并预览" : "Parse & Preview"}</span>
            </button>
          </div>
        ) : undefined
      }
    >
      {step === "source" && (
        <div className="space-y-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-[12px] font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                {isZh ? "支持的文件类型" : "Supported File Types"}
              </span>
              <span
                className="text-[11px]"
                style={{ color: "var(--text-muted)" }}
              >
                {isZh ? "按扩展名与内容自动识别" : "Auto-detected"}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {SUPPORTED_FILE_TYPES.map((item) => (
                <div
                  key={item.ext}
                  className="px-3 py-2 rounded-[10px] flex items-center justify-between gap-2.5"
                  style={{
                    background: "var(--bg-input)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ background: item.tint }}
                    />
                    <span className="font-mono text-[12px] font-semibold truncate">
                      {item.ext}
                    </span>
                  </div>
                  <span
                    className="text-[11.5px] shrink-0"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {isZh ? item.labelZh : item.labelEn}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div
            className="pt-3.5 flex flex-wrap items-center gap-2"
            style={{ borderTop: "1px solid var(--border-subtle)" }}
          >
            <button
              type="button"
              disabled={loadingPreview}
              onClick={() => void handlePickFiles()}
              className="btn-primary text-[12.5px]"
            >
              <Upload size={14} />
              <span>{isZh ? "选择文件" : "Choose File(s)"}</span>
            </button>

            {isDesktopRuntime() && (
              <>
                <button
                  type="button"
                  disabled={loadingPreview}
                  onClick={() => void handlePickDirectory()}
                  className="btn-subtle text-[12.5px]"
                >
                  <FolderOpen size={14} />
                  <span>{isZh ? "选择文件夹" : "Choose Folder"}</span>
                </button>

                <button
                  type="button"
                  disabled={committing}
                  onClick={() => void handleQuickImportSshConfig()}
                  className="btn-subtle text-[12.5px]"
                >
                  <Terminal size={14} />
                  <span>
                    {isZh ? "导入 ~/.ssh/config" : "Import ~/.ssh/config"}
                  </span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setStep("paste")}
              className="btn-ghost text-[12.5px] ml-auto"
            >
              <ClipboardPaste size={14} />
              <span>{isZh ? "粘贴文本" : "Paste Text"}</span>
            </button>
          </div>
        </div>
      )}

      {step === "paste" && (
        <div className="space-y-2.5">
          <div
            className="flex items-center gap-1.5 text-[12px]"
            style={{ color: "var(--text-muted)" }}
          >
            <FileCode2 size={13.5} />
            <span>
              {isZh
                ? "支持直接粘贴 SSH config、JSON、CSV、YAML、INI、XSH 或 REG 文本"
                : "Paste SSH config, JSON, CSV, YAML, INI, XSH, or REG text"}
            </span>
          </div>
          <textarea
            autoFocus
            rows={11}
            className="aether-input font-mono text-[12px] leading-relaxed resize-none"
            placeholder={
              isZh
                ? "Host prod-tokyo\n  HostName 54.248.10.22\n  User ubuntu\n  Port 22\n\n# 或粘贴 JSON / CSV / YAML / INI / REG 内容"
                : "Host prod-tokyo\n  HostName 54.248.10.22\n  User ubuntu\n  Port 22\n\n# Or paste JSON / CSV / YAML / INI / REG content"
            }
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
          />
        </div>
      )}

      {step === "preview" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleSelectAll(false)}
                className="btn-subtle py-1 px-2.5 text-[11.5px]"
              >
                {isZh ? "全选" : "Select All"}
              </button>
              {duplicateCount > 0 && (
                <button
                  type="button"
                  onClick={() => handleSelectAll(true)}
                  className="btn-subtle py-1 px-2.5 text-[11.5px]"
                >
                  {isZh ? "仅选未导入" : "Only New"}
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedIdx(new Set())}
                className="btn-ghost py-1 px-2 text-[11.5px]"
              >
                {isZh ? "清空" : "None"}
              </button>
            </div>

            <div className="flex items-center gap-2 min-w-[180px]">
              <HostIpToggle
                visible={showPreviewIps}
                onToggle={() => setShowPreviewIps((v) => !v)}
                size={14}
                title={
                  showPreviewIps
                    ? isZh
                      ? "隐藏预览 IP"
                      : "Hide preview IPs"
                    : isZh
                      ? "显示预览 IP"
                      : "Show preview IPs"
                }
              />
              <input
                className="aether-input py-1 px-2.5 text-[12px]"
                placeholder={
                  isZh
                    ? "统一分组（留空保留原分组）"
                    : "Override group (optional)"
                }
                value={overrideGroup}
                onChange={(e) => setOverrideGroup(e.target.value)}
              />
            </div>
          </div>

          <div
            className="rounded-xl overflow-hidden flex flex-col max-h-[340px]"
            style={{
              background: "var(--bg-input)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div className="flex-1 min-h-0 overflow-y-auto">
              {candidates.map((item, idx) => {
                const checked = selectedIdx.has(idx);
                const badges = detectHostBadges({
                  name: item.name,
                  group: overrideGroup.trim() || item.group,
                  hostname: item.hostname,
                  username: item.username,
                  tags: item.tags,
                  notes: item.notes,
                });
                const AuthIcon =
                  item.authType === "localSsh"
                    ? Laptop
                    : item.authType === "key"
                      ? KeyRound
                      : Lock;

                return (
                  <div
                    key={`${item.hostname}-${item.port}-${item.name}-${idx}`}
                    onClick={() => toggleIndex(idx)}
                    className="px-3.5 py-2.5 flex items-center gap-3 cursor-pointer hover:bg-[var(--bg-surface-hover)] transition-colors"
                    style={{
                      borderTop:
                        idx > 0 ? "1px solid var(--border-subtle)" : undefined,
                      opacity: item.alreadyExists && !checked ? 0.6 : 1,
                    }}
                  >
                    <div onClick={(e) => e.stopPropagation()}>
                      <GlassCheckbox
                        checked={checked}
                        onChange={() => toggleIndex(idx)}
                      />
                    </div>

                    <ProviderBadge
                      provider={badges.provider}
                      size="sm"
                      isZh={isZh}
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[13px] font-semibold truncate">
                          {item.name}
                        </span>
                        <span
                          className="text-[10.5px] px-1.5 py-0.25 rounded font-medium shrink-0"
                          style={{
                            background: "var(--bg-surface-active)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          {overrideGroup.trim() || item.group}
                        </span>
                        {item.alreadyExists && (
                          <span
                            className="text-[10px] px-1.5 py-0.25 rounded-full shrink-0"
                            style={{
                              background: "var(--status-warning-soft)",
                              color: "var(--status-warning)",
                            }}
                          >
                            {isZh ? "已存在" : "Exists"}
                          </span>
                        )}
                      </div>
                      <div
                        className="text-[11.5px] font-mono truncate flex items-center gap-1.5 mt-0.5"
                        style={{ color: "var(--text-muted)" }}
                      >
                        <AuthIcon size={10.5} className="shrink-0" />
                        <span className="truncate">
                          {formatHostDisplayAddress({
                            username: item.username || (isZh ? "连接时填用户" : "?"),
                            hostname: item.hostname,
                            port: item.port,
                            showIp: showPreviewIps,
                          })}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
