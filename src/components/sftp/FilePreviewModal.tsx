import React, { useCallback, useEffect, useRef, useState } from "react";
import { Save } from "lucide-react";
import { getDictionary } from "../../i18n";
import { apiBridge } from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import { requestConfirm } from "../common/ConfirmDialog";
import { Modal } from "../common/Modal";

interface FilePreviewModalProps {
  open: boolean;
  sessionId: string;
  filePath: string | null;
  onSaved?: () => void;
  onClose: () => void;
}

export const FilePreviewModal: React.FC<FilePreviewModalProps> = ({
  open,
  sessionId,
  filePath,
  onSaved,
  onClose,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const pushToast = useAppStore((s) => s.pushToast);
  const t = getDictionary(locale);
  const isZh = locale === "zh-CN";

  const [initialContent, setInitialContent] = useState("");
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const isDirty = !loading && content !== initialContent;
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const loadedTargetRef = useRef<{ sessionId: string; filePath: string } | null>(null);
  const confirmingCloseRef = useRef(false);

  useEffect(() => {
    if (!open || !filePath) {
      loadedTargetRef.current = null;
      confirmingCloseRef.current = false;
      return;
    }

    // Preserve unsaved edits if the session ID rotates in place during auto-reconnect
    const loaded = loadedTargetRef.current;
    if (loaded && loaded.filePath === filePath) {
      if (loaded.sessionId === sessionId || isDirtyRef.current) {
        loaded.sessionId = sessionId;
        return;
      }
    }

    let cancelled = false;
    setLoading(true);
    setContent("");
    setInitialContent("");

    void apiBridge
      .sftpReadText(sessionId, filePath)
      .then((text) => {
        if (cancelled) return;
        loadedTargetRef.current = { sessionId, filePath };
        setInitialContent(text);
        setContent(text);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        pushToast("error", String(err));
        setLoading(false);
        onCloseRef.current();
      });

    return () => {
      cancelled = true;
    };
  }, [open, sessionId, filePath, pushToast]);

  const handleSave = useCallback(async () => {
    if (!filePath || loading || saving) return;
    setSaving(true);
    try {
      await apiBridge.sftpWriteText(sessionId, filePath, content);
      setInitialContent(content);
      pushToast("success", t.sftp.fileSaved);
      onSaved?.();
      onCloseRef.current();
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setSaving(false);
    }
  }, [filePath, loading, saving, sessionId, content, pushToast, t.sftp.fileSaved, onSaved]);

  const handleRequestClose = useCallback(() => {
    if (!isDirty) {
      onCloseRef.current();
      return;
    }
    confirmingCloseRef.current = true;
    void requestConfirm({
      title: isZh ? "放弃未保存更改？" : "Discard unsaved changes?",
      message: isZh
        ? "当前文件存在未保存修改，关闭将丢失这些改动。"
        : "This file has unsaved modifications. Closing will discard them.",
      confirmLabel: isZh ? "放弃更改" : "Discard",
      danger: true,
    })
      .then((ok) => {
        if (ok) onCloseRef.current();
      })
      .finally(() => {
        confirmingCloseRef.current = false;
      });
  }, [isDirty, isZh]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (confirmingCloseRef.current) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, handleSave]);

  return (
    <Modal
      open={open}
      onClose={handleRequestClose}
      title={`${t.sftp.previewEdit}${isDirty ? " •" : ""}`}
      subtitle={filePath ?? ""}
      maxWidth={760}
      footer={
        <>
          <button type="button" onClick={handleRequestClose} className="btn-ghost">
            {t.common.cancel}
          </button>
          <button
            type="button"
            disabled={loading || saving}
            onClick={() => void handleSave()}
            className="btn-primary"
          >
            <Save size={14} />
            {saving ? t.common.loading : `${t.common.save} (Ctrl+S)`}
          </button>
        </>
      }
    >
      {loading ? (
        <div
          className="py-12 text-center text-[13px]"
          style={{ color: "var(--text-muted)" }}
        >
          {t.common.loading}
        </div>
      ) : (
        <textarea
          rows={18}
          className="aether-input font-mono text-[12.5px] leading-relaxed"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          spellCheck={false}
        />
      )}
    </Modal>
  );
};
