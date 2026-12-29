import React, { useEffect, useState } from "react";
import { FolderOpen, KeyRound, Laptop, Lock, Plus, RefreshCw, Sparkles, Upload } from "lucide-react";
import { dialogBridge, isTauriRuntime } from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import { useKeyStore } from "../../store/useKeyStore";
import { GlassSelect } from "../common/GlassControls";
import { KeyFormModal } from "./KeyFormModal";

/* ============================================================================
   1. InlineKeyPicker — Vault SSH Key Picker with Inline Import & Generate
   Eliminates the "密钥库暂无密钥" dead-end anywhere keys are selected.
   ============================================================================ */

interface InlineKeyPickerProps {
  value: string;
  onChange: (keyId: string) => void;
  allowEmpty?: boolean;
  emptyLabel?: string;
}

export const InlineKeyPicker: React.FC<InlineKeyPickerProps> = ({
  value,
  onChange,
  allowEmpty = false,
  emptyLabel,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const pushToast = useAppStore((s) => s.pushToast);
  const keys = useKeyStore((s) => s.keys);
  const importKeyFromFile = useKeyStore((s) => s.importKeyFromFile);
  const isZh = locale === "zh-CN";

  const [keyModalMode, setKeyModalMode] = useState<"generate" | "import" | null>(null);
  const [pendingFilePath, setPendingFilePath] = useState<string | null>(null);
  const [importingFile, setImportingFile] = useState(false);

  const handleQuickFileImport = async () => {
    const picked = await dialogBridge.pickKeyFile();
    if (!picked) return;
    const baseName = picked.split(/[\\/]/).pop() ?? "SSH Key";
    setImportingFile(true);
    try {
      const created = await importKeyFromFile(baseName, picked, null);
      onChange(created.id);
      pushToast(
        "success",
        isZh ? `已导入密钥「${created.name}」` : `Imported key "${created.name}"`,
      );
    } catch (err) {
      // If the private key file is encrypted with a passphrase, seamlessly open import modal pre-filled
      const msg = String(err);
      if (/encrypt|passphrase|password|cipher|decrypt/i.test(msg)) {
        setPendingFilePath(picked);
        setKeyModalMode("import");
      } else {
        pushToast("error", msg);
      }
    } finally {
      setImportingFile(false);
    }
  };

  return (
    <div className="space-y-2">
      {keys.length === 0 ? (
        <div
          className="p-3 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
          style={{
            background: "var(--bg-input)",
            border: "1px dashed var(--border-strong)",
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <KeyRound
              size={15}
              className="shrink-0"
              style={{ color: "var(--accent)" }}
            />
            <span
              className="text-[12px] leading-snug"
              style={{ color: "var(--text-secondary)" }}
            >
              {isZh
                ? "密钥库暂无密钥，可在此直接导入或生成"
                : "No keys in vault yet — import or generate inline"}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {isTauriRuntime() ? (
              <button
                type="button"
                disabled={importingFile}
                onClick={() => void handleQuickFileImport()}
                className="btn-subtle py-1 px-2.5 text-[11.5px]"
              >
                <Upload size={12} />
                <span>{isZh ? "导入文件" : "Import File"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setPendingFilePath(null);
                  setKeyModalMode("import");
                }}
                className="btn-subtle py-1 px-2.5 text-[11.5px]"
              >
                <Plus size={12} />
                <span>{isZh ? "粘贴私钥" : "Paste Key"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setPendingFilePath(null);
                setKeyModalMode("generate");
              }}
              className="btn-primary py-1 px-2.5 text-[11.5px]"
            >
              <Sparkles size={12} />
              <span>{isZh ? "新建密钥" : "New Key"}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <GlassSelect
            className="w-full"
            value={value}
            onChange={onChange}
            placeholder={emptyLabel ?? (isZh ? "选择加密密钥库中的密钥" : "Select a vault key")}
            options={[
              ...(allowEmpty
                ? [{ value: "", label: emptyLabel ?? (isZh ? "-- 暂不选择 --" : "-- None --") }]
                : []),
              ...keys.map((k) => ({
                value: k.id,
                label: k.name,
                description: `${k.algorithm.toUpperCase()} · ${k.fingerprint.slice(0, 22)}`,
              })),
            ]}
          />

          <div className="flex flex-wrap items-center gap-1.5">
            {isTauriRuntime() && (
              <button
                type="button"
                disabled={importingFile}
                onClick={() => void handleQuickFileImport()}
                className="btn-ghost py-1 px-2 text-[11.5px]"
              >
                <Upload size={12} />
                <span>{isZh ? "导入私钥文件" : "Import File"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setPendingFilePath(null);
                setKeyModalMode("import");
              }}
              className="btn-ghost py-1 px-2 text-[11.5px]"
            >
              <Plus size={12} />
              <span>{isZh ? "粘贴私钥" : "Paste Key"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPendingFilePath(null);
                setKeyModalMode("generate");
              }}
              className="btn-ghost py-1 px-2 text-[11.5px]"
            >
              <Sparkles size={12} />
              <span>{isZh ? "生成新密钥" : "Generate Key"}</span>
            </button>
          </div>
        </div>
      )}

      <KeyFormModal
        open={keyModalMode !== null}
        mode={keyModalMode ?? "generate"}
        initialFilePath={pendingFilePath}
        onClose={() => {
          setKeyModalMode(null);
          setPendingFilePath(null);
        }}
        onCreated={(created) => {
          onChange(created.id);
        }}
      />
    </div>
  );
};

/* ============================================================================
   2. LocalSshIdentityPicker — Auto-discover & associate local ~/.ssh keys
   ============================================================================ */

interface LocalSshIdentityPickerProps {
  value: string;
  onChange: (identityFilePath: string) => void;
}

export const LocalSshIdentityPicker: React.FC<LocalSshIdentityPickerProps> = ({
  value,
  onChange,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const localKeys = useKeyStore((s) => s.localKeys);
  const loadLocalKeys = useKeyStore((s) => s.loadLocalKeys);
  const isZh = locale === "zh-CN";
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    setScanning(true);
    void loadLocalKeys().finally(() => setScanning(false));
  }, [loadLocalKeys]);

  const handleBrowse = async () => {
    const picked = await dialogBridge.pickKeyFile();
    if (picked) onChange(picked);
  };

  const options = [
    {
      value: "",
      label: isZh
        ? `自动尝试本机 ~/.ssh 密钥（已发现 ${localKeys.length} 把）`
        : `Auto-try local ~/.ssh keys (${localKeys.length} found)`,
      description: isZh
        ? "按 id_ed25519 / id_ecdsa / id_rsa 顺序自动匹配免密关联"
        : "Tries id_ed25519, id_ecdsa, id_rsa automatically",
    },
    ...localKeys.map((k) => ({
      value: k.path,
      label: `${k.name}${k.encrypted ? (isZh ? " · 需口令" : " · Passphrase") : ""}`,
      description: `${k.algorithm} · ${k.path}`,
    })),
    ...(value && !localKeys.some((k) => k.path === value)
      ? [
          {
            value,
            label: value.split(/[\\/]/).pop() ?? value,
            description: value,
          },
        ]
      : []),
  ];

  const selectedLocal = localKeys.find((k) => k.path === value);

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <GlassSelect
            className="w-full"
            value={value}
            onChange={onChange}
            options={options}
          />
        </div>
        <button
          type="button"
          onClick={() => void handleBrowse()}
          className="btn-subtle px-2.5 py-2 text-[12px] shrink-0"
          title={isZh ? "浏览本机私钥文件" : "Browse key file"}
        >
          <FolderOpen size={13.5} />
        </button>
        <button
          type="button"
          onClick={() => {
            setScanning(true);
            void loadLocalKeys().finally(() => setScanning(false));
          }}
          className="btn-ghost p-2 rounded-[10px] shrink-0"
          title={isZh ? "重新扫描 ~/.ssh" : "Rescan ~/.ssh"}
        >
          <RefreshCw size={13} className={scanning ? "animate-spin" : ""} />
        </button>
      </div>

      <div
        className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[11.5px]"
        style={{
          background: "var(--bg-input)",
          color: "var(--text-muted)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        {selectedLocal?.encrypted ? (
          <Lock size={12.5} className="shrink-0" style={{ color: "var(--status-warning)" }} />
        ) : (
          <Laptop size={12.5} className="shrink-0" style={{ color: "var(--accent)" }} />
        )}
        <span className="truncate">
          {selectedLocal?.encrypted
            ? isZh
              ? "此本机私钥受口令保护，连接过程中会自动弹出解锁步骤。"
              : "This local key is encrypted; you'll be prompted for its passphrase while connecting."
            : localKeys.length > 0
              ? isZh
                ? "直接复用本机 ~/.ssh 免密关联关系，无需重复导入密钥。"
                : "Reuses your existing ~/.ssh machine keys directly without duplicating them."
              : isZh
                ? "未在 ~/.ssh 目录检测到私钥，可点击右侧按钮手动选择或改用密码/密钥库。"
                : "No keys detected in ~/.ssh — browse a key file or switch to Password / Vault Key."}
        </span>
      </div>
    </div>
  );
};
