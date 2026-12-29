import React, { useEffect, useRef, useState } from "react";
import { Radio } from "lucide-react";
import { useAppStore } from "../../store/useAppStore";
import { useSessionStore } from "../../store/useSessionStore";
import {
  formatHostDisplayAddress,
  isHostIpRevealed,
  resolveHostIpKey,
} from "../../utils/hostDisplay";
import { registerEscapeHandler } from "../../utils/overlayStack";

interface Props {
  sourceId: string;
  peerId: string | null;
  isZh: boolean;
  onDone: () => void;
}

export const BroadcastControl: React.FC<Props> = ({
  sourceId,
  peerId,
  isZh,
  onDone,
}) => {
  const sessions = useSessionStore((s) => s.sessions);
  const targets = useSessionStore((s) => s.broadcastIds);
  const setTargets = useSessionStore((s) => s.setBroadcastIds);
  const hostIpsVisible = useAppStore((s) => s.hostIpsVisible);
  const hostIpOverrides = useAppStore((s) => s.hostIpOverrides);
  const connected = sessions.filter((s) => s.status === "connected");
  const [selection, setSelection] = useState<string[] | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const enabled = targets.includes(sourceId);
  const selected = connected.filter((s) => selection?.includes(s.id));
  const canEnable =
    connected.length >= 2 && connected.some((s) => s.id === sourceId);
  const open = selection !== null && canEnable;

  useEffect(() => {
    if (!open) return;
    const close = () => setSelection(null);
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close();
    };
    const unregister = registerEscapeHandler(close);
    window.addEventListener("pointerdown", outside);
    return () => {
      unregister();
      window.removeEventListener("pointerdown", outside);
    };
  }, [open]);

  return (
    <div ref={root} className="@2xl:relative">
      <button
        type="button"
        disabled={!canEnable}
        aria-expanded={open}
        aria-pressed={enabled}
        aria-label={
          enabled
            ? isZh
              ? "关闭广播"
              : "Disable broadcast"
            : isZh
              ? "选择广播会话"
              : "Select broadcast sessions"
        }
        className="btn-ghost p-1.5 rounded-lg"
        title={
          enabled
            ? isZh
              ? "关闭广播"
              : "Disable broadcast"
            : canEnable
              ? isZh
                ? "选择广播会话"
                : "Select broadcast sessions"
              : isZh
                ? "广播需要至少两个已连接会话"
                : "Broadcast requires two connected sessions"
        }
        style={
          enabled
            ? {
                color: "var(--status-warning)",
                background: "var(--status-warning-soft)",
              }
            : undefined
        }
        onClick={() => {
          if (enabled) {
            setTargets([]);
            onDone();
          } else
            setSelection(open ? null : [sourceId, ...(peerId ? [peerId] : [])]);
        }}
      >
        <Radio size={14} />
        <span className="hidden @4xl:inline text-xs">
          {isZh ? "广播" : "Broadcast"}
        </span>
      </button>
      {selection && open && (
        <div className="absolute right-2 @2xl:right-0 top-full mt-1.5 w-64 max-w-[85vw] z-50 rounded-lg liquid-popover shadow-xl p-2 text-xs">
          <div className="flex items-center justify-between px-1 py-1.5 font-medium">
            {isZh ? "广播输入" : "Broadcast input"}
            <button
              type="button"
              className="btn-ghost text-xs px-2"
              onClick={() =>
                setSelection(
                  selected.length === connected.length
                    ? [sourceId]
                    : connected.map((s) => s.id),
                )
              }
            >
              {selected.length === connected.length
                ? isZh
                  ? "取消全选"
                  : "Clear"
                : isZh
                  ? "全选"
                  : "Select all"}
            </button>
          </div>
          <div className="overflow-y-auto max-h-[40vh]">
            {connected.map((s) => (
              <label
                key={s.id}
                className="flex gap-2 items-center px-2 py-1.5 cursor-pointer rounded hover:bg-[var(--bg-surface-hover)]"
              >
                <input
                  type="checkbox"
                  className="accent-[var(--accent)]"
                  disabled={s.id === sourceId}
                  checked={selection.includes(s.id)}
                  onChange={(e) =>
                    setSelection(
                      e.target.checked
                        ? [...selection, s.id]
                        : selection.filter((id) => id !== s.id),
                    )
                  }
                />
                <span className="min-w-0">
                  <span className="block truncate">{s.label}</span>
                  <span className="block truncate font-mono text-[11px] text-[var(--text-muted)]">
                    {formatHostDisplayAddress({
                      username: s.username,
                      hostname: s.hostname,
                      port: s.port,
                      showIp: isHostIpRevealed(
                        resolveHostIpKey(s),
                        hostIpsVisible,
                        hostIpOverrides,
                      ),
                    })}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <button
            type="button"
            className="btn-primary w-full mt-2 py-1.5 text-xs"
            disabled={selected.length < 2}
            onClick={() => {
              setTargets(selected.map((s) => s.id));
              setSelection(null);
              onDone();
            }}
          >
            {isZh
              ? `开启广播 (${selected.length})`
              : `Start broadcast (${selected.length})`}
          </button>
        </div>
      )}
    </div>
  );
};
