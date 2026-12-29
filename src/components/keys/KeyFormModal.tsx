import React, { useEffect, useState } from "react";
import {
  FileKey2,
  Info,
  Pencil,
  RefreshCw,
  Save,
  Sparkles,
  Upload,
} from "lucide-react";
import { getDictionary } from "../../i18n";
import { dialogBridge, isTauriRuntime } from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import { useKeyStore } from "../../store/useKeyStore";
import type { KeyAlgorithm, KeyUpdateMode, SshKeyMeta } from "../../types/api";
import { GlassCheckbox } from "../common/GlassControls";
import { Modal } from "../common/Modal";

interface KeyFormModalProps {
  open: boolean;
  mode: "generate" | "import" | "edit";
  editing?: SshKeyMeta | null;
  onClose: () => void;
  onCreated?: (key: SshKeyMeta) => void;
  initialFilePath?: string | null;
}

const ALGORITHMS: { id: KeyAlgorithm; label: string }[] = [
  { id: "ed25519", label: "Ed25519" },
  { id: "ecdsaP256", label: "ECDSA P-256" },
  { id: "ecdsaP384", label: "ECDSA P-384" },
  { id: "ecdsaP521", label: "ECDSA P-521" },
  { id: "rsa2048", label: "RSA 2048" },
  { id: "rsa4096", label: "RSA 4096" },
];

export const KeyFormModal: React.FC<KeyFormModalProps> = ({
  open,
  mode,
  editing = null,
  onClose,
  onCreated,
  initialFilePath = null,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const pushToast = useAppStore((s) => s.pushToast);
  const generateKey = useKeyStore((s) => s.generateKey);
  const importKey = useKeyStore((s) => s.importKey);
  const importKeyFromFile = useKeyStore((s) => s.importKeyFromFile);
  const updateKey = useKeyStore((s) => s.updateKey);

  const t = getDictionary(locale);
  const isZh = locale === "zh-CN";
  const isEdit = mode === "edit" && editing !== null;

  const [name, setName] = useState("");
  const [algorithm, setAlgorithm] = useState<KeyAlgorithm>("ed25519");
  const [comment, setComment] = useState("user@termvale");
  const [passphrase, setPassphrase] = useState("");
  const [updatePassphrase, setUpdatePassphrase] = useState(false);
  const [editAction, setEditAction] = useState<KeyUpdateMode>("metadataOnly");
  const [privateKeyPem, setPrivateKeyPem] = useState("");
  const [filePath, setFilePath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (mode === "edit" && editing) {
      setName(editing.name);
      setAlgorithm(editing.algorithm === "other" ? "ed25519" : editing.algorithm);
      setComment(editing.comment || "");
      setPassphrase("");
      setUpdatePassphrase(false);
      setEditAction("metadataOnly");
      setPrivateKeyPem("");
      setFilePath(null);
    } else {
      const baseName = initialFilePath
        ? initialFilePath.split(/[\\/]/).pop() ?? ""
        : "";
      setName(baseName);
      setAlgorithm("ed25519");
      setComment("user@termvale");
      setPassphrase("");
      setUpdatePassphrase(false);
      setEditAction("metadataOnly");
      setPrivateKeyPem("");
      setFilePath(initialFilePath);
    }
  }, [open, mode, editing, initialFilePath]);

  const handlePickFile = async () => {
    const picked = await dialogBridge.pickKeyFile();
    if (picked) {
      setFilePath(picked);
      if (!name.trim()) {
        const base = picked.split(/[\\/]/).pop() ?? "Imported Key";
        setName(base);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Prevent React portal submit bubbling into parent host/connect forms
    e.stopPropagation();
    setBusy(true);
    try {
      let result: SshKeyMeta;
      if (isEdit && editing) {
        result = await updateKey({
          id: editing.id,
          name: name.trim(),
          comment: comment.trim(),
          mode: editAction,
          algorithm: editAction === "regenerate" ? algorithm : null,
          privateKeyPem:
            editAction === "replacePem" && privateKeyPem.trim()
              ? privateKeyPem
              : null,
          filePath:
            editAction === "replacePem" && !privateKeyPem.trim()
              ? filePath
              : null,
          passphrase:
            editAction === "metadataOnly"
              ? updatePassphrase
                ? passphrase || null
                : null
              : passphrase || null,
          updatePassphrase: editAction === "metadataOnly" ? updatePassphrase : true,
        });
        pushToast(
          "success",
          isZh
            ? editAction === "metadataOnly"
              ? `已更新密钥「${result.name}」`
              : `已更新密钥「${result.name}」（新指纹：${result.fingerprint.slice(0, 22)}）`
            : `Updated key "${result.name}"`,
        );
      } else if (mode === "generate") {
        result = await generateKey({
          name: name.trim(),
          algorithm,
          passphrase: passphrase || null,
          comment: comment.trim() || null,
        });
      } else if (filePath && !privateKeyPem.trim()) {
        result = await importKeyFromFile(name.trim(), filePath, passphrase || null);
      } else {
        result = await importKey({
          name: name.trim(),
          privateKeyPem,
          passphrase: passphrase || null,
        });
      }
      onCreated?.(result);
      onClose();
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setBusy(false);
    }
  };

  const modalTitle = isEdit
    ? isZh
      ? "编辑 SSH 密钥"
      : "Edit SSH Key"
    : mode === "generate"
      ? t.keys.generateKey
      : t.keys.importKey;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={modalTitle}
      subtitle={
        isEdit && editing
          ? `${editing.algorithm.toUpperCase()} · ${editing.fingerprint.slice(0, 28)}`
          : undefined
      }
      maxWidth={530}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              className="block text-[12px] font-medium mb-1"
              style={{ color: "var(--text-secondary)" }}
            >
              {t.keys.form.name}
            </label>
            <input
              autoFocus
              required
              className="aether-input"
              placeholder={t.keys.form.namePlaceholder}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          {(mode === "generate" || isEdit) && (
            <div>
              <label
                className="block text-[12px] font-medium mb-1"
                style={{ color: "var(--text-secondary)" }}
              >
                {t.keys.form.comment}
              </label>
              <input
                className="aether-input font-mono"
                placeholder={t.keys.form.commentPlaceholder}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            </div>
          )}
        </div>

        {/* Edit Mode Selector: Metadata Only vs Change Algorithm & Regenerate vs Replace PEM/File */}
        {isEdit && (
          <div>
            <label
              className="block text-[12px] font-medium mb-1.5"
              style={{ color: "var(--text-secondary)" }}
            >
              {isZh ? "编辑范围" : "Update Scope"}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  {
                    id: "metadataOnly" as const,
                    label: isZh ? "仅改信息/口令" : "Info / Passphrase",
                    icon: Pencil,
                  },
                  {
                    id: "regenerate" as const,
                    label: isZh ? "更换类型重生成" : "Change Algorithm",
                    icon: RefreshCw,
                  },
                  {
                    id: "replacePem" as const,
                    label: isZh ? "替换私钥内容" : "Replace Key",
                    icon: Upload,
                  },
                ]
              ).map((tab) => {
                const Icon = tab.icon;
                const active = editAction === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setEditAction(tab.id)}
                    className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-[12px] font-medium cursor-pointer transition-all"
                    style={{
                      background: active ? "var(--accent-soft)" : "var(--bg-input)",
                      border: `1px solid ${
                        active ? "var(--accent-border)" : "var(--border-subtle)"
                      }`,
                      color: active ? "var(--text-primary)" : "var(--text-secondary)",
                    }}
                  >
                    <Icon
                      size={13}
                      style={{ color: active ? "var(--accent)" : undefined }}
                    />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Algorithm Picker (Generate OR Edit -> Change Algorithm) */}
        {(mode === "generate" || (isEdit && editAction === "regenerate")) && (
          <div className="space-y-2.5">
            <div>
              <label
                className="block text-[12px] font-medium mb-1.5"
                style={{ color: "var(--text-secondary)" }}
              >
                {t.keys.form.algorithm}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {ALGORITHMS.map((alg) => (
                  <button
                    key={alg.id}
                    type="button"
                    onClick={() => setAlgorithm(alg.id)}
                    className="py-2 px-2 rounded-xl text-[12px] font-medium cursor-pointer transition-all"
                    style={{
                      background:
                        algorithm === alg.id ? "var(--accent-soft)" : "var(--bg-input)",
                      border: `1px solid ${
                        algorithm === alg.id
                          ? "var(--accent-border)"
                          : "var(--border-subtle)"
                      }`,
                      color:
                        algorithm === alg.id
                          ? "var(--text-primary)"
                          : "var(--text-secondary)",
                    }}
                  >
                    {alg.label}
                  </button>
                ))}
              </div>
            </div>

            {isEdit && (
              <div
                className="flex items-start gap-2 px-3 py-2 rounded-xl text-[12px]"
                style={{
                  background: "var(--accent-soft)",
                  color: "var(--text-primary)",
                  border: "1px solid var(--accent-border)",
                }}
              >
                <Info
                  size={14}
                  className="shrink-0 mt-0.5"
                  style={{ color: "var(--accent)" }}
                />
                <span>
                  {isZh
                    ? "将以新算法重新生成公私钥对，但保留原密钥关联（已绑定的主机无需重新选择），生成后记得复制新公钥到服务器。"
                    : "Generates a new keypair with this algorithm while preserving host links. Copy the updated public key to your servers afterward."}
                </span>
              </div>
            )}
          </div>
        )}

        {/* PEM / File Picker (Import OR Edit -> Replace Key) */}
        {(mode === "import" || (isEdit && editAction === "replacePem")) && (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                className="text-[12px] font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                {t.keys.form.privateKeyPem}
              </label>
              {isTauriRuntime() && (
                <button
                  type="button"
                  onClick={() => void handlePickFile()}
                  className="btn-ghost py-1 px-2 text-[12px]"
                  style={{ color: "var(--accent)" }}
                >
                  <FileKey2 size={13} />
                  {t.keys.form.loadFromFile}
                </button>
              )}
            </div>
            {filePath && (
              <div
                className="mb-2 px-2.5 py-1.5 rounded-md text-[11.5px] font-mono truncate"
                style={{
                  background: "var(--accent-soft)",
                  color: "var(--accent)",
                }}
              >
                {filePath}
              </div>
            )}
            <textarea
              rows={5}
              className="aether-input font-mono text-[11.5px]"
              placeholder="-----BEGIN OPENSSH PRIVATE KEY-----&#10;..."
              value={privateKeyPem}
              onChange={(e) => {
                setPrivateKeyPem(e.target.value);
                if (e.target.value.trim()) setFilePath(null);
              }}
              required={!filePath}
            />
          </div>
        )}

        {/* Passphrase Section */}
        {isEdit && editAction === "metadataOnly" ? (
          <div className="space-y-2.5">
            <GlassCheckbox
              checked={updatePassphrase}
              onChange={setUpdatePassphrase}
              label={
                isZh
                  ? "同时修改 / 清除私钥保护口令"
                  : "Change or clear key passphrase"
              }
            />
            {updatePassphrase && (
              <input
                type="password"
                className="aether-input"
                placeholder={
                  isZh
                    ? "输入新口令（留空表示移除口令保护）"
                    : "New passphrase (leave blank to remove passphrase)"
                }
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
              />
            )}
          </div>
        ) : (
          <div>
            <label
              className="block text-[12px] font-medium mb-1"
              style={{ color: "var(--text-secondary)" }}
            >
              {t.keys.form.passphrase}
            </label>
            <input
              type="password"
              className="aether-input"
              placeholder={t.keys.form.passphrasePlaceholder}
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
            />
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn-ghost">
            {t.common.cancel}
          </button>
          <button type="submit" className="btn-primary" disabled={busy}>
            {isEdit ? (
              <Save size={14} />
            ) : mode === "generate" ? (
              <Sparkles size={14} />
            ) : (
              <Upload size={14} />
            )}
            {busy
              ? t.common.loading
              : isEdit
                ? t.common.save
                : mode === "generate"
                  ? t.keys.generateKey
                  : t.keys.importKey}
          </button>
        </div>
      </form>
    </Modal>
  );
};
