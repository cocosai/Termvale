import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Download,
  Eye,
  EyeOff,
  Fingerprint,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import {
  apiBridge,
  dialogBridge,
  hasAndroidDocumentBridge,
  isTauriRuntime,
} from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import { useHostStore } from "../../store/useHostStore";
import { useKeyStore } from "../../store/useKeyStore";
import { useSnippetStore } from "../../store/useSnippetStore";
import type { KnownHostEntry } from "../../types/api";
import { requestConfirm } from "../common/ConfirmDialog";

export const SecurityBackupSection: React.FC = () => {
  const locale = useAppStore((s) => s.settings.locale);
  const pushToast = useAppStore((s) => s.pushToast);
  const isZh = locale === "zh-CN";

  const [knownHosts, setKnownHosts] = useState<KnownHostEntry[]>([]);
  const [loadingHosts, setLoadingHosts] = useState(false);
  const [query, setQuery] = useState("");

  const [passphrase, setPassphrase] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [busyBackup, setBusyBackup] = useState<"export" | "import" | null>(null);

  const loadKnownHosts = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoadingHosts(true);
    try {
      const list = await apiBridge.listKnownHosts();
      setKnownHosts(list);
    } catch {
      // ignore in preview
    } finally {
      setLoadingHosts(false);
    }
  }, []);

  useEffect(() => {
    void loadKnownHosts();
  }, [loadKnownHosts]);

  const filteredKnownHosts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return knownHosts;
    return knownHosts.filter(
      (k) =>
        k.host.toLowerCase().includes(q) ||
        k.algorithm.toLowerCase().includes(q) ||
        k.fingerprint.toLowerCase().includes(q),
    );
  }, [knownHosts, query]);

  const handleForgetHost = async (entry: KnownHostEntry) => {
    const ok = await requestConfirm({
      title: isZh ? "移除主机指纹" : "Forget Host Fingerprint",
      message: isZh
        ? `确认移除 ${entry.host} (${entry.algorithm}) 的信任记录？下次连接该服务器时将重新提示核对指纹。`
        : `Remove trusted fingerprint for ${entry.host} (${entry.algorithm})? You will be prompted to verify it on next connect.`,
      confirmLabel: isZh ? "移除" : "Forget",
      danger: true,
    });
    if (!ok) return;
    try {
      await apiBridge.forgetKnownHost(entry.id);
      setKnownHosts((prev) => prev.filter((item) => item.id !== entry.id));
      pushToast("info", isZh ? "已移除该主机指纹" : "Host fingerprint removed");
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const handleExportBackup = async () => {
    if (passphrase.trim().length < 6) {
      pushToast(
        "warning",
        isZh
          ? "请设置至少 6 位备份加密口令"
          : "Please enter a backup passphrase of at least 6 characters",
      );
      return;
    }

    setBusyBackup("export");
    try {
      if (hasAndroidDocumentBridge() || !isTauriRuntime()) {
        const blob = await apiBridge.exportEncryptedBackupBlob(passphrase);
        const status = await dialogBridge.saveTextDocument(
          "termvale-vault-backup.aether",
          blob,
          { extension: "aether", mimeType: "application/octet-stream" },
        );
        if (status === "cancelled") return;
      } else {
        const target = await dialogBridge.pickSavePath(
          "termvale-vault-backup.aether",
          "aether",
        );
        if (!target) return;
        await apiBridge.exportEncryptedBackup(target, passphrase);
      }
      setPassphrase("");
      pushToast(
        "success",
        isZh
          ? "已导出 Argon2id + AES-256-GCM 加密备份"
          : "Encrypted vault backup exported successfully",
      );
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setBusyBackup(null);
    }
  };

  const handleImportBackup = async () => {
    if (!passphrase.trim()) {
      pushToast(
        "warning",
        isZh
          ? "请输入该备份文件的解密口令"
          : "Enter the backup passphrase to decrypt",
      );
      return;
    }

    setBusyBackup("import");
    try {
      let summary;
      if (hasAndroidDocumentBridge() || !isTauriRuntime()) {
        const picked = await dialogBridge.openTextDocument({ accept: ".aether,.json" });
        if (!picked) return;
        summary = await apiBridge.importEncryptedBackupBlob(
          passphrase,
          picked.content,
        );
      } else {
        const file = await dialogBridge.pickBackupFile();
        if (!file) return;
        summary = await apiBridge.importEncryptedBackup(file, passphrase);
      }
      setPassphrase("");
      await Promise.all([
        useHostStore.getState().loadHosts(),
        useKeyStore.getState().loadKeys(),
        useSnippetStore.getState().loadSnippets(),
      ]);
      pushToast(
        "success",
        isZh
          ? `恢复完成：${summary.hostsImported} 台主机 · ${summary.keysImported} 个密钥 · ${summary.snippetsImported} 条片段`
          : `Restored ${summary.hostsImported} hosts, ${summary.keysImported} keys, and ${summary.snippetsImported} snippets`,
      );
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setBusyBackup(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Encrypted Vault Backup & Restore */}
      <div className="surface-card p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
          >
            <Lock size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-[14px] font-semibold">
              {isZh ? "加密保险库备份与跨设备恢复" : "Encrypted Vault Backup & Restore"}
            </h3>
            <p className="text-[12px] mt-0.5 leading-relaxed" style={{ color: "var(--text-muted)" }}>
              {isZh
                ? "使用 Argon2id 密钥派生 + AES-256-GCM 端到端加密打包所有主机、凭据、私钥与命令片段。本机存储默认由系统级加密（Windows DPAPI / 0600 权限）保护。"
                : "Export and restore all hosts, credentials, private keys, and snippets encrypted with Argon2id + AES-256-GCM. Local storage is protected by OS-level encryption (Windows DPAPI / 0600 permissions)."}
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <input
              type={showPass ? "text" : "password"}
              className="aether-input pr-9"
              placeholder={
                isZh
                  ? "输入备份加密 / 解密口令（至少 6 位）"
                  : "Backup encryption / decryption passphrase (min 6 chars)"
              }
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
            />
            <div className="aether-input-end right-1.5">
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="btn-ghost p-1.5 rounded"
                aria-label={showPass ? "Hide passphrase" : "Show passphrase"}
              >
                {showPass ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busyBackup !== null}
              onClick={() => void handleExportBackup()}
              className="btn-primary whitespace-nowrap"
            >
              <Download size={14} />
              <span>
                {busyBackup === "export"
                  ? isZh
                    ? "导出中..."
                    : "Exporting..."
                  : isZh
                    ? "导出加密备份"
                    : "Export Backup"}
              </span>
            </button>
            <button
              type="button"
              disabled={busyBackup !== null}
              onClick={() => void handleImportBackup()}
              className="btn-subtle whitespace-nowrap"
            >
              <Upload size={14} />
              <span>
                {busyBackup === "import"
                  ? isZh
                    ? "恢复中..."
                    : "Restoring..."
                  : isZh
                    ? "从备份恢复"
                    : "Restore"}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Known Hosts Manager (Interactive TOFU) */}
      <div className="surface-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck size={16} style={{ color: "var(--status-success)" }} />
            <h3 className="text-[14px] font-semibold truncate">
              {isZh ? "已知主机指纹 (Known Hosts)" : "Known Hosts Fingerprints"}
            </h3>
            <span
              className="text-[11px] font-mono px-2 py-0.25 rounded-full"
              style={{
                background: "var(--bg-surface-active)",
                color: "var(--text-secondary)",
              }}
            >
              {knownHosts.length}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="relative w-44 sm:w-56">
              <span
                className="aether-input-icon left-2.5 text-[var(--text-muted)]"
                aria-hidden="true"
              >
                <Search size={13} />
              </span>
              <input
                className="aether-input pl-8 py-1 text-[12px]"
                placeholder={isZh ? "搜索主机或指纹..." : "Filter host or fingerprint..."}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <button
              type="button"
              onClick={() => void loadKnownHosts()}
              className="btn-ghost p-1.5 rounded-lg"
              title={isZh ? "刷新" : "Refresh"}
            >
              <RefreshCw size={13.5} className={loadingHosts ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        <div
          className="rounded-xl overflow-hidden max-h-80 overflow-y-auto"
          style={{ border: "1px solid var(--border-subtle)" }}
        >
          {filteredKnownHosts.length === 0 ? (
            <div
              className="py-10 px-4 text-center text-[12.5px] space-y-1"
              style={{ color: "var(--text-muted)" }}
            >
              <Fingerprint size={20} className="mx-auto opacity-40" />
              <div>
                {isZh
                  ? "暂无已信任的 SSH 主机指纹记录"
                  : "No trusted SSH host fingerprints recorded yet"}
              </div>
            </div>
          ) : (
            filteredKnownHosts.map((entry, idx) => (
              <div
                key={entry.id}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--bg-surface-hover)] transition-colors"
                style={{
                  borderTop:
                    idx > 0 ? "1px solid var(--border-subtle)" : undefined,
                }}
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-[12.5px] font-semibold truncate">
                      {entry.host}
                    </span>
                    <span
                      className="text-[10.5px] font-mono px-1.5 py-0.25 rounded shrink-0"
                      style={{
                        background: "var(--bg-surface-active)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      {entry.algorithm}
                    </span>
                  </div>
                  <div
                    className="font-mono text-[11px] truncate selectable"
                    style={{ color: "var(--text-muted)" }}
                    title={entry.fingerprint}
                  >
                    {entry.fingerprint}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className="text-[10.5px] hidden sm:inline"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {new Date(entry.lastSeenAt).toLocaleDateString(locale)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleForgetHost(entry)}
                    className="btn-ghost p-1.5 rounded hover:text-rose-400"
                    title={isZh ? "移除信任" : "Forget host"}
                  >
                    <Trash2 size={13.5} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
