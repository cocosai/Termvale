import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  KeyRound,
  Lock,
  Pencil,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { formatMessage, getDictionary } from "../../i18n";
import { clipboardBridge } from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import { useHostStore } from "../../store/useHostStore";
import { useKeyStore } from "../../store/useKeyStore";
import type { SshKeyMeta } from "../../types/api";
import { requestConfirm } from "../common/ConfirmDialog";
import { KeyFormModal } from "./KeyFormModal";

export const KeysView: React.FC = () => {
  const locale = useAppStore((s) => s.settings.locale);
  const pushToast = useAppStore((s) => s.pushToast);
  const keys = useKeyStore((s) => s.keys);
  const deleteKey = useKeyStore((s) => s.deleteKey);

  const t = getDictionary(locale);

  const [modalMode, setModalMode] = useState<"generate" | "import" | "edit" | null>(
    null,
  );
  const [editingKey, setEditingKey] = useState<SshKeyMeta | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isZh = locale === "zh-CN";

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyPub = async (key: SshKeyMeta) => {
    try {
      await clipboardBridge.writeText(key.publicKey);
      setCopiedId(key.id);
      pushToast("success", t.common.copied);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(
        () => setCopiedId((cur) => (cur === key.id ? null : cur)),
        1800,
      );
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const handleDelete = async (key: SshKeyMeta) => {
    const refCount = useHostStore
      .getState()
      .hosts.filter((h) => h.keyId === key.id).length;
    const baseMsg = formatMessage(t.keys.deleteConfirm, { name: key.name });
    const msg =
      refCount > 0
        ? `${baseMsg}\n\n${
            isZh
              ? `注意：有 ${refCount} 台主机正在引用该密钥，删除后它们将解绑此密钥。`
              : `Warning: ${refCount} host(s) currently reference this key and will be unlinked.`
          }`
        : baseMsg;
    const ok = await requestConfirm({
      title: t.common.delete,
      highlightTarget: key.name,
      message: msg,
      confirmLabel: t.common.delete,
      variant: "delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteKey(key.id);
      if (refCount > 0) {
        void useHostStore.getState().loadHosts();
      }
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const hasKeys = keys.length > 0;

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="px-4 @md:px-6 pt-4 pb-3 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <h1 className="text-[18px] @md:text-[20px] font-semibold tracking-tight">
          {t.keys.title}
        </h1>

        {hasKeys && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setModalMode("import")}
              className="btn-subtle whitespace-nowrap"
            >
              <Upload size={14} />
              <span>{t.keys.importKey}</span>
            </button>
            <button
              type="button"
              onClick={() => setModalMode("generate")}
              className="btn-primary whitespace-nowrap"
            >
              <Sparkles size={14} />
              <span>{t.keys.generateKey}</span>
            </button>
          </div>
        )}
      </div>

      <div className="mobile-dock-safe flex-1 overflow-y-auto px-4 @md:px-6 pb-20 md:pb-6 flex flex-col">
        {!hasKeys ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="surface-card w-full max-w-sm p-7 text-center">
              <div
                className="w-11 h-11 mx-auto rounded-2xl flex items-center justify-center mb-3"
                style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
              >
                <KeyRound size={20} />
              </div>
              <h3 className="text-[14.5px] font-semibold">{t.keys.emptyTitle}</h3>
              <p className="text-[12.5px] mt-1" style={{ color: "var(--text-muted)" }}>
                {t.keys.emptyDesc}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setModalMode("generate")}
                  className="btn-primary"
                >
                  <Sparkles size={14} />
                  {t.keys.generateKey}
                </button>
                <button
                  type="button"
                  onClick={() => setModalMode("import")}
                  className="btn-subtle"
                >
                  <Upload size={14} />
                  {t.keys.importKey}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 @3xl:grid-cols-2 gap-3.5">
            {keys.map((key) => (
              <div
                key={key.id}
                className="surface-card p-4 flex flex-col gap-3 min-w-0 overflow-hidden"
              >
                <div className="flex items-start justify-between gap-2.5 min-w-0">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div
                      className="w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0"
                      style={{
                        background: "var(--accent-soft)",
                        color: "var(--accent)",
                        border: "1px solid var(--accent-border)",
                      }}
                    >
                      <KeyRound size={17} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-[14px] truncate">
                        {key.name}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px]">
                        <span
                          className="px-1.5 py-0.5 rounded font-mono font-medium uppercase"
                          style={{
                            background: "var(--bg-surface-active)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          {key.algorithm}
                        </span>
                        {key.hasPassphrase && (
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded"
                            style={{
                              background: "var(--status-success-soft)",
                              color: "var(--status-success)",
                            }}
                          >
                            <Lock size={10} />
                            {t.keys.encryptedBadge}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingKey(key);
                        setModalMode("edit");
                      }}
                      className="btn-ghost p-1.5 rounded-md"
                      title={t.common.edit}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(key)}
                      className="btn-ghost p-1.5 rounded-md hover:text-rose-400"
                      title={t.common.delete}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div
                  className="pt-2.5 text-[11.5px] font-mono min-w-0 overflow-hidden selectable"
                  style={{ borderTop: "1px solid var(--border-subtle)" }}
                >
                  <div
                    className="text-[10px] font-sans uppercase tracking-wider mb-0.5"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {t.keys.fingerprint}
                  </div>
                  <div
                    className="truncate"
                    style={{ color: "var(--text-secondary)" }}
                    title={key.fingerprint}
                  >
                    {key.fingerprint}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    {new Date(key.createdAt).toLocaleDateString(locale)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyPub(key)}
                    className="btn-subtle py-1.5 px-3 text-[12px] whitespace-nowrap"
                  >
                    {copiedId === key.id ? (
                      <>
                        <Check size={13} style={{ color: "var(--status-success)" }} />
                        {t.common.copied}
                      </>
                    ) : (
                      <>
                        <Copy size={13} />
                        {t.keys.copyPublic}
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <KeyFormModal
        open={modalMode !== null}
        mode={modalMode ?? "generate"}
        editing={modalMode === "edit" ? editingKey : null}
        onClose={() => {
          setModalMode(null);
          setEditingKey(null);
        }}
      />
    </div>
  );
};
