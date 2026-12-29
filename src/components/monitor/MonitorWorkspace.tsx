import React, { useEffect } from "react";
import {
  Clock,
  Cpu,
  Globe,
  HardDrive,
  Network,
  Pause,
  Play,
  RefreshCw,
  Shield,
  Wifi,
  WifiOff,
} from "lucide-react";
import { formatMessage, getDictionary } from "../../i18n";
import { useAppStore } from "../../store/useAppStore";
import { useMonitorStore } from "../../store/useMonitorStore";
import { useSessionStore } from "../../store/useSessionStore";
import {
  detectOsFromText,
  detectProviderFromFields,
} from "../../utils/hostBadges";
import {
  localizeGeoLocation,
  localizeIsp,
  localizeVirtType,
} from "../../utils/geoLocale";
import { OsLogo, ProviderLogo } from "../common/BrandIcons";
import { requestConfirm } from "../common/ConfirmDialog";
import { GlassSelect } from "../common/GlassControls";
import { HostIpToggle } from "../common/HostIpToggle";
import { SessionLauncherCard } from "../common/SessionLauncherCard";
import {
  formatDisplayHostname,
  formatMaskedIp,
  isHostIpRevealed,
  resolveHostIpKey,
} from "../../utils/hostDisplay";
import { formatBytes, formatSpeedBps } from "../../utils/formatters";
import { ServiceWorkbench } from "./ServiceWorkbench";
import { TelemetryChart } from "./TelemetryChart";

function formatUptime(secs: number, isZh: boolean): string {
  const days = Math.floor(secs / 86400);
  const hours = Math.floor((secs % 86400) / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  if (isZh) {
    if (days > 0) return `${days}天 ${hours}时 ${mins}分`;
    if (hours > 0) return `${hours}时 ${mins}分`;
    return `${mins}分`;
  }
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function formatGb(kb: number): string {
  return `${(kb / (1024 * 1024)).toFixed(1)} GB`;
}

function formatShortGb(kb: number): string {
  const gb = kb / (1024 * 1024);
  if (gb <= 0) return "0G";
  return gb >= 10 ? `${Math.round(gb)}G` : `${gb.toFixed(1)}G`;
}

function formatMbps(bytesPerSec: number): string {
  const mbps = (bytesPerSec * 8) / 1_000_000;
  if (mbps >= 100) return `${mbps.toFixed(0)} Mbps`;
  if (mbps >= 10) return `${mbps.toFixed(1)} Mbps`;
  return `${mbps.toFixed(2)} Mbps`;
}

function formatLinkSpeed(mbps: number | null | undefined): string | null {
  if (!mbps || mbps <= 0) return null;
  if (mbps >= 1000 && mbps % 1000 === 0) return `${mbps / 1000} Gbps`;
  return `${mbps} Mbps`;
}

interface MonitorWorkspaceProps {
  drawerMode?: boolean;
  forcedSessionId?: string | null;
}

export const MonitorWorkspace: React.FC<MonitorWorkspaceProps> = ({
  drawerMode = false,
  forcedSessionId = null,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const activeTab = useAppStore((s) => s.activeTab);
  const allowGeo = useAppStore((s) => s.settings.allowRemoteGeoLookup);
  const hostIpsVisible = useAppStore((s) => s.hostIpsVisible);
  const hostIpOverrides = useAppStore((s) => s.hostIpOverrides);
  const toggleHostIp = useAppStore((s) => s.toggleHostIp);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const pushToast = useAppStore((s) => s.pushToast);

  const sessions = useSessionStore((s) => s.sessions);

  const targetSessionId = useMonitorStore((s) => s.targetSessionId);
  const paused = useMonitorStore((s) => s.paused);
  const setTargetSession = useMonitorStore((s) => s.setTargetSession);
  const togglePaused = useMonitorStore((s) => s.togglePaused);
  const pollSession = useMonitorStore((s) => s.pollSession);
  const killProcess = useMonitorStore((s) => s.killProcess);

  const t = getDictionary(locale);
  const isZh = locale === "zh-CN";

  const effectiveSessionId =
    forcedSessionId ??
    (sessions.some((s) => s.id === targetSessionId) ? targetSessionId : null) ??
    (activeTab !== "vault" ? activeTab : null) ??
    sessions[0]?.id ??
    null;

  const effectiveSession =
    sessions.find((s) => s.id === effectiveSessionId) ?? null;
  const isConnected = effectiveSession?.status === "connected";

  // Narrow selector: only re-render when THIS session's telemetry updates
  const history = useMonitorStore((s) =>
    effectiveSessionId ? s.bySession[effectiveSessionId] : undefined,
  );

  useEffect(() => {
    if (!effectiveSessionId || !isConnected) return;
    const last = useMonitorStore.getState().bySession[effectiveSessionId]?.latest;
    const changedLookupMode = last && (last.geoStatus !== "offline") !== allowGeo;
    if (!paused || !last || changedLookupMode) {
      void pollSession(effectiveSessionId);
    }
    if (paused) return;
    const timer = setInterval(() => {
      void pollSession(effectiveSessionId);
    }, 2000);
    return () => clearInterval(timer);
  }, [effectiveSessionId, isConnected, paused, pollSession, allowGeo]);

  if (!effectiveSessionId) {
    return (
      <SessionLauncherCard
        purpose="monitor"
        onConnected={(sid) => {
          setTargetSession(sid);
          void pollSession(sid);
        }}
      />
    );
  }

  const snap = history?.latest ?? null;

  const handleKill = async (pid: number, _cmd: string, force: boolean) => {
    try {
      await killProcess(effectiveSessionId, pid, force);
      pushToast("success", formatMessage(t.monitor.killed, { pid }));
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const liveOs = snap ? detectOsFromText(snap.osName) : null;
  const liveProvider = snap
    ? detectProviderFromFields({
        name: snap.hostname,
        hostname: snap.publicIp,
        notes: snap.geoIsp,
      })
    : "generic";

  const specSummary = snap
    ? `${snap.cpuCores}C · ${formatShortGb(snap.memTotalKb)} · ${formatShortGb(snap.diskTotalKb)}`
    : "—";

  const geoStatus = snap?.geoStatus ?? "offline";
  const geoSource = {
    offline: isZh ? "离线" : "Offline",
    pending: isZh ? "查询中" : "Looking up",
    online: isZh ? "出口 IP" : "Egress IP",
    failed: isZh ? "查询失败" : "Failed",
    missingTool: isZh ? "缺少工具" : "No tool",
  }[geoStatus];
  const geoTip = {
    offline: isZh ? "按服务器 IP 离线匹配国家和地区。开启联网查询城市与运营商" : "Offline IP match. Enable online city and ISP lookup",
    pending: isZh ? "正在查询服务器出口 IP，可关闭联网查询" : "Checking the outbound IP. Disable online lookup",
    online: isZh ? "按服务器出口 IP 定位，可能与 SSH 地址不同。关闭联网查询" : "Based on outbound IP, which may differ from the SSH address. Disable online lookup",
    failed: isZh ? "联网查询失败，保留离线结果。监控运行时 1 分钟后重试" : "Online lookup failed. Offline results retained. Retrying after 1 minute while monitoring",
    missingTool: isZh ? "服务器缺少 curl 或 wget，监控运行时 10 分钟后重试" : "Server needs curl or wget. Retrying after 10 minutes while monitoring",
  }[geoStatus];
  const toggleGeo = async () => {
    if (!allowGeo && !await requestConfirm({
      title: isZh ? "开启联网地区查询？" : "Enable online lookup?",
      message: isZh
        ? "所有受监控的服务器会通过 HTTPS 访问 IPinfo，向其提供出口 IP 以查询城市和运营商。可在通用设置中关闭。"
        : "All monitored servers will share their outbound IP with IPinfo over HTTPS to look up city and ISP. You can disable this in General settings.",
      confirmLabel: isZh ? "开启" : "Enable",
    })) return;
    await updateSettings((prev) => ({ ...prev, allowRemoteGeoLookup: !allowGeo }));
  };
  const geoLabel = snap?.geoLocal
    ? (isZh ? "内网或本机地址" : "Private or local IP")
    : snap
    ? localizeGeoLocation(
        {
          countryCode: snap.geoCountryCode,
          country: snap.geoCountry,
          region: snap.geoRegion,
          city: snap.geoCity,
        },
        locale,
      )
    : "—";

  const localizedIsp = snap ? localizeIsp(snap.geoIsp, locale) : "";
  const localizedVirt = snap ? localizeVirtType(snap.virtType, locale) : "";
  const monitorIpKey = effectiveSession
    ? resolveHostIpKey(effectiveSession)
    : effectiveSessionId;
  const monitorIpVisible = isHostIpRevealed(
    monitorIpKey,
    hostIpsVisible,
    hostIpOverrides,
  );
  const displayPublicIp = formatMaskedIp(snap?.publicIp, monitorIpVisible);
  const displayPrivateIp = formatMaskedIp(snap?.privateIp, monitorIpVisible);
  const ipLineText = [displayPublicIp, localizedIsp].filter(Boolean).join(" · ") ||
    displayPrivateIp ||
    "—";

  const linkSpeedText = formatLinkSpeed(snap?.linkSpeedMbps);
  const hasLinkSpeed = Boolean(linkSpeedText);
  const netTitle = hasLinkSpeed
    ? isZh
      ? "网卡速率"
      : "NIC Speed"
    : isZh
      ? "实时网速"
      : "Live Net";
  const bandwidthHero = snap
    ? linkSpeedText ??
      `${formatMbps(snap.netRxBytesPerSec + snap.netTxBytesPerSec)}`
    : "—";
  const totalTrafficText = snap
    ? isZh
      ? `累计流量 入 ${formatBytes(snap.netRxTotalBytes)} · 出 ${formatBytes(snap.netTxTotalBytes)}`
      : `Total ↓${formatBytes(snap.netRxTotalBytes)} ↑${formatBytes(snap.netTxTotalBytes)}`
    : "—";
  const totalTrafficTip = snap
    ? isZh
      ? `网卡 ${snap.nicName || "default"} 自本次开机以来累计流量：入站(下行接收) ${formatBytes(snap.netRxTotalBytes)}，出站(上行发送) ${formatBytes(snap.netTxTotalBytes)}（云主机系统内通常不暴露购买的带宽上限）`
      : `Cumulative traffic on ${snap.nicName || "default"} since boot: RX (inbound) ${formatBytes(snap.netRxTotalBytes)}, TX (outbound) ${formatBytes(snap.netTxTotalBytes)}`
    : undefined;

  const runningServices = (snap?.services ?? []).filter(
    (s) => s.status === "running",
  );
  const runningContainers = (snap?.dockerContainers ?? []).filter(
    (c) => c.state === "running",
  ).length;

  return (
    <div
      className={`h-full flex flex-col overflow-hidden ${
        drawerMode ? "p-2.5 gap-2.5" : "pb-20 md:pb-0"
      }`}
    >
      {/* Header Bar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 shrink-0 ${
          drawerMode ? "px-1" : "px-4 @md:px-6 pt-4 pb-3"
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <h1
            className={`${
              drawerMode ? "text-[14px]" : "text-[18px] @md:text-[20px]"
            } font-semibold tracking-tight truncate`}
          >
            {t.monitor.title}
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!drawerMode && sessions.length > 1 && (
            <GlassSelect
              size="sm"
              className="w-44 @md:w-52"
              value={effectiveSessionId}
              onChange={setTargetSession}
              options={sessions.map((s) => ({
                value: s.id,
                label: s.label,
                description: formatDisplayHostname(
                  s.hostname,
                  isHostIpRevealed(
                    resolveHostIpKey(s),
                    hostIpsVisible,
                    hostIpOverrides,
                  ),
                ),
              }))}
            />
          )}

          <button
            type="button"
            onClick={togglePaused}
            className="btn-subtle py-1 px-2.5 text-[12px] whitespace-nowrap"
          >
            {paused ? <Play size={12} /> : <Pause size={12} />}
            <span>{paused ? t.monitor.paused : t.monitor.live}</span>
          </button>

          <button
            type="button"
            onClick={() => void pollSession(effectiveSessionId)}
            className="btn-ghost p-1.5 rounded-[10px]"
            title={t.common.refresh}
          >
            <RefreshCw size={13.5} />
          </button>
        </div>
      </div>

      {/* Scrollable Telemetry Body */}
      <div
        className={`mobile-dock-safe flex-1 min-h-0 overflow-y-auto space-y-3.5 ${
          drawerMode ? "" : "px-4 @md:px-6 pb-6"
        }`}
      >
        {history?.error && (
          <div
            className="px-3.5 py-2 rounded-[12px] text-[12px]"
            style={{
              background: "var(--status-danger-soft)",
              color: "var(--status-danger)",
            }}
          >
            {history.error}
          </div>
        )}

        {/* Unified Server Identity, Specs (xC·xG·xG), Region, Bandwidth & Services Summary */}
        {snap && (
          <div className="surface-card overflow-hidden">
            {/* Top OS / Kernel / Uptime Banner */}
            <div
              className="px-4 py-3 flex flex-wrap items-center justify-between gap-2.5"
              style={{ borderBottom: "1px solid var(--border-subtle)" }}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                {liveOs && (
                  <span
                    className="w-8 h-8 rounded-[10px] inline-flex items-center justify-center shrink-0"
                    style={{ background: "var(--bg-surface-hover)" }}
                  >
                    <OsLogo os={liveOs} size={18} />
                  </span>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[14px] font-semibold truncate">
                      {snap.hostname}
                    </span>
                    {snap.osName && (
                      <span
                        className="text-[12px] truncate hidden @sm:inline"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {snap.osName}
                      </span>
                    )}
                  </div>
                  <div
                    className="text-[11px] font-mono truncate mt-0.5"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {[
                      snap.kernelVersion
                        ? `${isZh ? "内核" : "Kernel"} ${snap.kernelVersion}`
                        : "",
                      snap.arch,
                      localizedVirt,
                    ]
                      .filter(Boolean)
                      .join(" · ") || snap.osName}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {liveProvider !== "generic" && (
                  <span
                    className="w-7 h-7 rounded-[9px] inline-flex items-center justify-center"
                    style={{ background: "var(--bg-surface-hover)" }}
                    title={snap.geoIsp || liveProvider}
                  >
                    <ProviderLogo provider={liveProvider} size={16} />
                  </span>
                )}
                <span
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-mono"
                  style={{
                    background: "var(--bg-surface-hover)",
                    color: "var(--text-secondary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <Clock size={11.5} style={{ color: "var(--status-success)" }} />
                  <span>{formatUptime(snap.uptimeSecs, isZh)}</span>
                </span>
              </div>
            </div>

            {/* 4-Column Hardware / Region / Bandwidth / Services Spec Strip */}
            <div
              className={`grid ${
                drawerMode
                  ? "grid-cols-2"
                  : "grid-cols-2 @3xl:grid-cols-4"
              }`}
            >
              {/* 1. Hardware Specs (xC · xG · xG) */}
              <div className="px-4 py-3 min-w-0">
                <div
                  className="flex items-center gap-1.5 text-[11px] font-medium"
                  style={{ color: "var(--text-muted)" }}
                >
                  <Cpu size={12} style={{ color: "var(--accent)" }} />
                  <span>{isZh ? "硬件规格" : "Specs"}</span>
                </div>
                <div className="text-[14.5px] font-semibold font-mono mt-1 truncate">
                  {specSummary}
                </div>
                <div
                  className="text-[11px] truncate mt-0.5"
                  style={{ color: "var(--text-muted)" }}
                  title={snap.cpuModel}
                >
                  {snap.cpuModel ||
                    formatMessage(t.monitor.cores, { n: snap.cpuCores })}
                </div>
              </div>

              {/* 2. Region / Geo Attribution & Public IP */}
              <div
                className="px-4 py-3 min-w-0"
                style={{ borderLeft: "1px solid var(--border-subtle)" }}
              >
                <div
                  className="flex items-center gap-1.5 text-[11px] font-medium"
                  style={{ color: "var(--text-muted)" }}
                >
                  <Globe size={12} className="shrink-0" style={{ color: "#38bdf8" }} />
                  <span className="shrink-0">{isZh ? "地区归属" : "Region"}</span>
                  <button
                    type="button"
                    title={geoTip}
                    aria-label={allowGeo
                      ? (isZh ? "关闭联网地区查询" : "Disable online lookup")
                      : (isZh ? "开启联网地区查询" : "Enable online lookup")}
                    aria-pressed={allowGeo}
                    disabled={!isConnected}
                    onClick={() => void toggleGeo()}
                    className="inline-flex items-center gap-1 min-w-0 hover:underline cursor-pointer"
                    style={{ color: geoStatus === "missingTool" || geoStatus === "failed"
                      ? "var(--status-warning)" : "var(--accent)" }}
                  >
                    {allowGeo ? <Wifi size={12} className="shrink-0" /> : <WifiOff size={12} className="shrink-0" />}
                    <span className="truncate">{geoSource}</span>
                  </button>
                </div>
                <div className="text-[14.5px] font-semibold mt-1 truncate" title={`${geoLabel} · ${geoTip}`}>
                  {geoLabel}
                </div>
                <div className="flex items-center gap-1 mt-0.5 min-w-0">
                  <div
                    className="text-[11px] font-mono truncate min-w-0"
                    style={{ color: "var(--text-muted)" }}
                    title={ipLineText}
                  >
                    {ipLineText}
                  </div>
                  {(snap.publicIp || snap.privateIp) && (
                    <HostIpToggle
                      visible={monitorIpVisible}
                      onToggle={() => toggleHostIp(monitorIpKey)}
                      size={11.5}
                      title={
                        monitorIpVisible
                          ? isZh
                            ? "隐藏 IP"
                            : "Hide IP"
                          : isZh
                            ? "显示 IP"
                            : "Show IP"
                      }
                    />
                  )}
                </div>
              </div>

              {/* 3. NIC Speed or Live Throughput + Clear Cumulative Boot Traffic */}
              <div
                className={`px-4 py-3 min-w-0 border-t border-[var(--border-subtle)] ${
                  drawerMode
                    ? ""
                    : "@3xl:border-t-0 @3xl:border-l @3xl:border-[var(--border-subtle)]"
                }`}
                title={totalTrafficTip}
              >
                <div
                  className="flex items-center gap-1.5 text-[11px] font-medium"
                  style={{ color: "var(--text-muted)" }}
                >
                  <Network size={12} style={{ color: "#34d399" }} />
                  <span>{netTitle}</span>
                  {snap.nicName && (
                    <span className="font-mono opacity-70">{snap.nicName}</span>
                  )}
                </div>
                <div className="text-[14.5px] font-semibold font-mono mt-1 truncate">
                  {bandwidthHero}
                </div>
                <div
                  className="text-[11px] font-mono truncate mt-0.5"
                  style={{ color: "var(--text-muted)" }}
                >
                  {totalTrafficText}
                </div>
              </div>

              {/* 4. Active Services & Docker Overview */}
              <div
                className={`px-4 py-3 min-w-0 border-t border-l border-[var(--border-subtle)] ${
                  drawerMode ? "" : "@3xl:border-t-0"
                }`}
              >
                <div
                  className="flex items-center gap-1.5 text-[11px] font-medium"
                  style={{ color: "var(--text-muted)" }}
                >
                  <Shield size={12} style={{ color: "#a78bfa" }} />
                  <span>{isZh ? "运行服务" : "Services"}</span>
                </div>
                <div className="text-[14.5px] font-semibold mt-1 truncate">
                  {isZh
                    ? `${runningServices.length} 运行中`
                    : `${runningServices.length} active`}
                  {snap.dockerInstalled && (
                    <span
                      className="ml-1.5 text-[11.5px] font-mono font-normal"
                      style={{ color: "var(--text-muted)" }}
                    >
                      · Docker {runningContainers}/{snap.dockerContainers.length}
                    </span>
                  )}
                </div>
                <div
                  className="text-[11px] truncate mt-0.5"
                  style={{ color: "var(--text-muted)" }}
                >
                  {runningServices.length > 0
                    ? runningServices
                        .slice(0, 4)
                        .map((s) => s.displayName)
                        .join(" · ")
                    : isZh
                      ? "扫描服务中..."
                      : "Scanning services..."}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Live Smooth Bezier Curves: CPU & Memory */}
        <div
          className={`grid gap-3.5 ${
            drawerMode ? "grid-cols-1" : "grid-cols-1 @2xl:grid-cols-2"
          }`}
        >
          <TelemetryChart
            title={t.monitor.cpu}
            valueLabel={snap ? `${snap.cpuPercent.toFixed(1)}%` : "—"}
            subtitle={
              snap
                ? `${formatMessage(t.monitor.cores, { n: snap.cpuCores })} · ${
                    t.monitor.loadAvg
                  } ${snap.loadAvg.map((v) => v.toFixed(2)).join(" ")}`
                : t.common.loading
            }
            data={history?.cpu ?? []}
            timestamps={history?.timestamps}
            maxValue={100}
            color="#6c7cff"
            height={drawerMode ? 84 : 112}
          />

          <TelemetryChart
            title={t.monitor.memory}
            valueLabel={snap ? `${snap.memPercent.toFixed(1)}%` : "—"}
            subtitle={
              snap
                ? `${formatGb(snap.memUsedKb)} / ${formatGb(snap.memTotalKb)}${
                    snap.swapTotalKb > 0
                      ? ` · ${t.monitor.swap} ${formatGb(snap.swapUsedKb)}/${formatGb(snap.swapTotalKb)}`
                      : ""
                  }`
                : t.common.loading
            }
            data={history?.mem ?? []}
            timestamps={history?.timestamps}
            maxValue={100}
            color="#34d399"
            height={drawerMode ? 84 : 112}
          />
        </div>

        {/* Network I/O Curve (with Mbps) + Disk Partitions */}
        <div
          className={`grid gap-3.5 ${
            drawerMode ? "grid-cols-1" : "grid-cols-1 @2xl:grid-cols-2"
          }`}
        >
          <TelemetryChart
            title={t.monitor.network}
            valueLabel={
              snap
                ? `${isZh ? "入" : "↓"} ${formatBytes(snap.netRxBytesPerSec)}/s`
                : "—"
            }
            subtitle={
              snap
                ? `${isZh ? "出" : "↑"} ${formatBytes(snap.netTxBytesPerSec)}/s · ${isZh ? "入" : "↓"}${formatMbps(snap.netRxBytesPerSec)} ${isZh ? "出" : "↑"}${formatMbps(snap.netTxBytesPerSec)}`
                : t.common.loading
            }
            data={history?.netRx ?? []}
            secondaryData={history?.netTx ?? []}
            timestamps={history?.timestamps}
            primaryLabel={isZh ? "入" : "RX"}
            secondaryLabel={isZh ? "出" : "TX"}
            formatValue={formatSpeedBps}
            maxValue={0}
            color="#38bdf8"
            secondaryColor="#c084fc"
            height={drawerMode ? 70 : 90}
          />

          {/* Disk Partitions Card */}
          <div className="surface-card p-4 flex flex-col gap-2.5 min-w-0">
            <div
              className="flex items-center gap-2 text-[12.5px] font-semibold"
              style={{ color: "var(--text-secondary)" }}
            >
              <HardDrive size={14} style={{ color: "var(--status-warning)" }} />
              <span>{t.monitor.disks}</span>
            </div>

            {!snap || snap.disks.length === 0 ? (
              <div
                className="text-[12px] py-4 text-center"
                style={{ color: "var(--text-muted)" }}
              >
                {t.common.empty}
              </div>
            ) : (
              <div className="space-y-2.5 max-h-32 overflow-y-auto pr-1">
                {snap.disks.map((d) => (
                  <div key={d.mountPoint} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11.5px] font-mono">
                      <span className="truncate font-medium">
                        {d.mountPoint}
                      </span>
                      <span
                        className="shrink-0"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {formatGb(d.usedKb)} / {formatGb(d.totalKb)} (
                        {d.usedPercent.toFixed(0)}%)
                      </span>
                    </div>
                    <div
                      className="h-1.5 rounded-full overflow-hidden"
                      style={{ background: "var(--bg-surface-active)" }}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${d.usedPercent}%`,
                          background:
                            d.usedPercent > 85
                              ? "var(--status-danger)"
                              : d.usedPercent > 65
                                ? "var(--status-warning)"
                                : "var(--accent)",
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Unified Services (Nginx / Xray / WireGuard / DBs) + Docker Containers & Images + Processes */}
        <ServiceWorkbench
          telemetry={snap}
          compact={drawerMode}
          onKillProcess={(pid, cmd, force) => void handleKill(pid, cmd, force)}
        />
      </div>
    </div>
  );
};
