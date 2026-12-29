import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Network, Plus, RefreshCw, Square, X } from "lucide-react";
import { apiBridge, isTauriRuntime } from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import type { TunnelDirection, TunnelInfo } from "../../types/api";
import { formatBytes } from "../../utils/formatters";

interface TunnelsDrawerProps {
  sessionId: string;
  connected: boolean;
  onClose?: () => void;
}

export const TunnelsDrawer: React.FC<TunnelsDrawerProps> = ({
  sessionId,
  connected,
  onClose,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const pushToast = useAppStore((s) => s.pushToast);
  const isZh = locale === "zh-CN";

  const [tunnels, setTunnels] = useState<TunnelInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [stopping, setStopping] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const reqSeqRef = useRef(0);
  const refreshing = useRef(false);

  const [direction, setDirection] = useState<TunnelDirection>("local");
  const [label, setLabel] = useState("");
  const [bindHost, setBindHost] = useState("127.0.0.1");
  const [bindPort, setBindPort] = useState("8080");
  const [targetHost, setTargetHost] = useState("127.0.0.1");
  const [targetPort, setTargetPort] = useState("80");

  const refresh = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!connected || !isTauriRuntime() || refreshing.current) return;
      refreshing.current = true;
      const seq = ++reqSeqRef.current;
      if (!opts?.silent) setLoading(true);
      try {
        const list = await apiBridge.listTunnels(sessionId);
        if (seq === reqSeqRef.current) {
          setTunnels(list);
          setLoadError("");
        }
      } catch (err) {
        if (seq === reqSeqRef.current) {
          setLoadError(String(err));
        }
      } finally {
        if (seq === reqSeqRef.current) {
          refreshing.current = false;
          setLoading(false);
        }
      }
    },
    [sessionId, connected],
  );

  const invalidateRefresh = useCallback(() => {
    reqSeqRef.current++;
    refreshing.current = false;
    setLoading(false);
    setLoadError("");
  }, []);

  useEffect(() => {
    setTunnels([]);
    invalidateRefresh();
    if (!connected) {
      setShowForm(false);
      return;
    }
    void refresh();
    const timer = setInterval(() => {
      void refresh({ silent: true });
    }, 3000);
    return () => {
      reqSeqRef.current++;
      clearInterval(timer);
    };
  }, [refresh, connected, invalidateRefresh]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connected || creating) return;
    const parsedBindPort = Number(bindPort.trim());
    const parsedTargetPort = Number(targetPort.trim());
    if (
      !Number.isInteger(parsedBindPort) ||
      parsedBindPort < 1 ||
      parsedBindPort > 65535
    ) {
      pushToast("warning", isZh ? "请输入有效监听端口 (1-65535)" : "Enter a valid bind port (1-65535)");
      return;
    }
    if (
      direction !== "dynamic" &&
      (!Number.isInteger(parsedTargetPort) ||
        parsedTargetPort < 1 ||
        parsedTargetPort > 65535)
    ) {
      pushToast("warning", isZh ? "请输入有效目标端口 (1-65535)" : "Enter a valid target port (1-65535)");
      return;
    }

    const activeSid = sessionId;
    setCreating(true);
    try {
      const info = await apiBridge.startTunnel({
        sessionId: activeSid,
        direction,
        bindHost: bindHost.trim() || "127.0.0.1",
        bindPort: parsedBindPort,
        targetHost: direction === "dynamic" ? undefined : targetHost.trim() || "127.0.0.1",
        targetPort: direction === "dynamic" ? undefined : parsedTargetPort,
        label: label.trim() || undefined,
      });
      invalidateRefresh();
      setTunnels((prev) => [...prev.filter((t) => t.id !== info.id), info]);
      setLabel("");
      setShowForm(false);
      pushToast(
        "success",
        isZh ? `隧道 ${info.label} 已启动` : `Tunnel ${info.label} started`,
      );
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setCreating(false);
    }
  };

  const handleStop = async (tunnelId: string) => {
    if (!connected || stopping) return;
    setStopping(tunnelId);
    try {
      const stopped = await apiBridge.stopTunnel(tunnelId);
      invalidateRefresh();
      setTunnels((prev) => prev.filter((item) => item.id !== tunnelId));
      pushToast("info", stopped ? (isZh ? "端口转发已停止" : "Tunnel stopped")
        : (isZh ? "隧道已不存在" : "Tunnel no longer exists"));
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setStopping(null);
    }
  };

  const dirBadge = (dir: TunnelDirection) => {
    if (dir === "local") return { tag: "-L", name: isZh ? "本地" : "Local", color: "#38bdf8" };
    if (dir === "remote") return { tag: "-R", name: isZh ? "远程" : "Remote", color: "#a78bfa" };
    return { tag: "-D", name: "SOCKS5", color: "#34d399" };
  };

  return (
    <div className="h-full flex flex-col overflow-hidden p-3 gap-3">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Network size={15} style={{ color: "var(--accent)" }} />
          <h2 className="text-[13.5px] font-semibold truncate">
            {isZh ? "端口转发隧道" : "Port Forwarding"}
          </h2>
          <span
            className="text-[10.5px] font-mono px-1.5 py-0.25 rounded-full"
            style={{ background: "var(--bg-surface-active)", color: "var(--text-secondary)" }}
          >
            {tunnels.length}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={!connected || loading}
            className="btn-ghost p-1.5 rounded-[8px]"
            title={isZh ? "刷新" : "Refresh"}
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          </button>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            disabled={!connected || creating}
            className="btn-subtle py-1 px-2 text-[11.5px]"
          >
            <Plus size={12.5} />
            <span>{isZh ? "新建" : "New"}</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title={isZh ? "关闭" : "Close"}
              className="btn-ghost p-1.5 rounded-[8px]"
            >
              <X size={13.5} />
            </button>
          )}
        </div>
      </div>

      {/* Create Tunnel Form */}
      {showForm && (
        <form
          onSubmit={handleCreate}
          className="p-1 space-y-2.5 overflow-y-auto max-h-[80%] shrink-0"
        >
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { id: "local" as TunnelDirection, label: isZh ? "-L 本地" : "-L Local" },
                { id: "remote" as TunnelDirection, label: isZh ? "-R 远程" : "-R Remote" },
                { id: "dynamic" as TunnelDirection, label: "-D SOCKS5" },
              ]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setDirection(opt.id);
                  if (opt.id === "dynamic" && bindPort === "8080") setBindPort("1080");
                  if (direction === "dynamic" && opt.id !== "dynamic" && bindPort === "1080") setBindPort("8080");
                }}
                aria-pressed={direction === opt.id}
                className="py-1.5 rounded-lg text-[11.5px] font-medium cursor-pointer transition-colors"
                style={{
                  background:
                    direction === opt.id ? "var(--accent-soft)" : "var(--bg-input)",
                  color: direction === opt.id ? "var(--accent)" : "var(--text-secondary)",
                  border: `1px solid ${
                    direction === opt.id ? "var(--accent-border)" : "var(--border-subtle)"
                  }`,
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <input
            className="aether-input text-[12px]"
            placeholder={isZh ? "备注名称（可选，如 MySQL 调试）" : "Label (optional, e.g. MySQL Debug)"}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />

          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="block text-[11px] mb-1" style={{ color: "var(--text-muted)" }}>
                {direction === "remote"
                  ? isZh
                    ? "远端监听地址"
                    : "Remote Bind"
                  : isZh
                    ? "本地监听地址"
                    : "Local Bind"}
              </label>
              <input
                className="aether-input text-[12px] font-mono"
                value={bindHost}
                onChange={(e) => setBindHost(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-[11px] mb-1" style={{ color: "var(--text-muted)" }}>
                {isZh ? "端口" : "Port"}
              </label>
              <input
                type="number"
                min={1}
                max={65535}
                className="aether-input text-[12px] font-mono"
                value={bindPort}
                onChange={(e) => setBindPort(e.target.value)}
              />
            </div>
          </div>

          {direction !== "dynamic" && (
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block text-[11px] mb-1" style={{ color: "var(--text-muted)" }}>
                  {direction === "remote"
                    ? isZh
                      ? "本地目标地址"
                      : "Local Target"
                    : isZh
                      ? "远端目标地址"
                      : "Remote Target"}
                </label>
                <input
                  className="aether-input text-[12px] font-mono"
                  value={targetHost}
                  onChange={(e) => setTargetHost(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-[11px] mb-1" style={{ color: "var(--text-muted)" }}>
                  {isZh ? "目标端口" : "Port"}
                </label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  className="aether-input text-[12px] font-mono"
                  value={targetPort}
                  onChange={(e) => setTargetPort(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="btn-ghost py-1 px-2.5 text-[12px]"
            >
              {isZh ? "取消" : "Cancel"}
            </button>
            <button
              type="submit"
              disabled={!connected || creating}
              className="btn-primary py-1 px-3 text-[12px]"
            >
              {creating ? (isZh ? "启动中..." : "Starting...") : isZh ? "启动隧道" : "Start"}
            </button>
          </div>
        </form>
      )}

      {/* Active Tunnels List */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-2">
        {loadError && <div role="alert" className="text-xs text-[var(--status-danger)] break-words">{loadError}</div>}
        {!connected ? (
          <div className="text-xs text-center py-5 text-[var(--text-muted)]">{isZh ? "会话已断开" : "Session disconnected"}</div>
        ) : tunnels.length === 0 ? (loading || loadError || showForm ? null :
          <div
            className="surface-card p-6 text-center text-[12px] space-y-1.5"
            style={{ color: "var(--text-muted)" }}
          >
            <Network size={20} className="mx-auto opacity-40" />
            <div>
              {isZh
                ? "当前会话暂无运行中的端口转发"
                : "No active port forwards on this session"}
            </div>
            <div className="text-[11px] opacity-80">
              {isZh
                ? "支持 -L 本地转发、-R 远程映射与 -D 动态 SOCKS5 代理"
                : "Supports -L local, -R remote, and -D dynamic SOCKS5 proxy"}
            </div>
          </div>
        ) : (
          tunnels.map((item) => {
            const meta = dirBadge(item.direction);
            return (
              <div
                key={item.id}
                className="surface-card p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="px-1.5 py-0.5 rounded font-mono text-[10.5px] font-semibold shrink-0"
                      style={{
                        background: `color-mix(in srgb, ${meta.color} 16%, transparent)`,
                        color: meta.color,
                      }}
                    >
                      {meta.tag}
                    </span>
                    <span className="text-[12.5px] font-semibold truncate">
                      {item.label}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={!!stopping}
                    onClick={() => void handleStop(item.id)}
                    className="btn-ghost p-1 rounded hover:text-rose-400 shrink-0"
                    title={isZh ? "停止转发" : "Stop tunnel"}
                  >
                    {stopping === item.id ? <RefreshCw className="animate-spin" size={12} /> : <Square size={12} />}
                  </button>
                </div>

                <div
                  className="text-[11.5px] font-mono flex items-center gap-1.5 flex-wrap break-all"
                  style={{ color: "var(--text-secondary)" }}
                >
                  <span>
                    {item.bindHost}:{item.bindPort}
                  </span>
                  {item.direction !== "dynamic" ? (
                    <>
                      <ArrowRight size={11} style={{ color: "var(--text-muted)" }} />
                      <span>
                        {item.targetHost}:{item.targetPort}
                      </span>
                    </>
                  ) : (
                    <span
                      className="text-[10.5px] px-1.5 py-0.25 rounded"
                      style={{ background: "var(--bg-surface-active)" }}
                    >
                      SOCKS5
                    </span>
                  )}
                </div>

                <div
                  className="flex items-center justify-between text-[11px] font-mono pt-1"
                  style={{
                    color: "var(--text-muted)",
                    borderTop: "1px solid var(--border-subtle)",
                  }}
                >
                  <span>
                    {isZh ? "活跃连接" : "Conns"}: {item.activeConnections}
                  </span>
                  <span>
                    {isZh ? "已转发" : "Traffic"}: {formatBytes(item.bytesForwarded)}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
