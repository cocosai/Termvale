import React, { useCallback, useEffect, useRef, useState } from "react";
import { eventToShortcutString } from "../../shortcuts/registry";
import { registerEscapeHandler } from "../../utils/overlayStack";

interface KeyRecorderProps {
  value: string;
  placeholder: string;
  onChange: (combo: string) => void;
}

/** Coordinator ensuring at most one KeyRecorder captures keys at any time. */
let activeRecorderCancel: (() => void) | null = null;

export const KeyRecorder: React.FC<KeyRecorderProps> = ({
  value,
  placeholder,
  onChange,
}) => {
  const [recording, setRecording] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const stopRecording = useCallback(() => {
    setRecording(false);
  }, []);

  useEffect(() => {
    if (!recording) return;

    if (activeRecorderCancel && activeRecorderCancel !== stopRecording) {
      activeRecorderCancel();
    }
    activeRecorderCancel = stopRecording;

    const unregisterEsc = registerEscapeHandler(stopRecording);

    const handleKeyDown = (ev: KeyboardEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();

      if (ev.key === "Escape" && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.shiftKey) {
        stopRecording();
        return;
      }

      const combo = eventToShortcutString(ev);
      if (!combo) return;
      onChangeRef.current(combo);
      stopRecording();
    };

    const handleMouseDown = (ev: MouseEvent) => {
      if (btnRef.current?.contains(ev.target as Node)) return;
      stopRecording();
    };

    const handleBlur = () => stopRecording();

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("mousedown", handleMouseDown, true);
    window.addEventListener("blur", handleBlur);
    return () => {
      unregisterEsc();
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("mousedown", handleMouseDown, true);
      window.removeEventListener("blur", handleBlur);
      if (activeRecorderCancel === stopRecording) {
        activeRecorderCancel = null;
      }
    };
  }, [recording, stopRecording]);

  const parts = value ? value.split("+") : [];

  return (
    <button
      ref={btnRef}
      type="button"
      onClick={() => {
        if (!recording && activeRecorderCancel && activeRecorderCancel !== stopRecording) {
          activeRecorderCancel();
        }
        setRecording((r) => !r);
      }}
      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[12px] font-mono transition-all cursor-pointer"
      style={{
        background: recording ? "var(--accent-soft)" : "var(--bg-input)",
        border: `1px solid ${recording ? "var(--accent)" : "var(--border-default)"}`,
        color: recording ? "var(--accent)" : "var(--text-primary)",
        minWidth: 124,
        justifyContent: "center",
      }}
    >
      {recording ? (
        <span className="animate-pulse font-sans text-[12px]">{placeholder}</span>
      ) : (
        parts.map((key, idx) => (
          <React.Fragment key={`${key}-${idx}`}>
            <kbd
              className="px-1.5 py-0.5 rounded text-[11px] font-medium"
              style={{
                background: "var(--bg-surface-active)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              {key}
            </kbd>
            {idx < parts.length - 1 && (
              <span style={{ color: "var(--text-muted)" }}>+</span>
            )}
          </React.Fragment>
        ))
      )}
    </button>
  );
};
