import React, { useMemo, useState } from "react";
import {
  Box,
  Cpu,
  Database,
  Globe,
  Layers,
  Server,
  Shield,
} from "lucide-react";
import { useAppStore } from "../../store/useAppStore";
import type { ServerTelemetry } from "../../types/api";
import { formatRssKb } from "../../utils/formatters";
import { ProcessTable } from "./ProcessTable";

type WorkbenchTab = "services" | "containers" | "images" | "processes";
type ServiceCategoryFilter = "all" | "proxy" | "web" | "container" | "database" | "system";

interface ServiceWorkbenchProps {
  telemetry: ServerTelemetry | null;
  compact?: boolean;
  onKillProcess: (pid: number, command: string, force: boolean) => void;
}

export const ServiceWorkbench: React.FC<ServiceWorkbenchProps> = ({
  telemetry,
  compact = false,
  onKillProcess,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const isZh = locale === "zh-CN";

  const [tab, setTab] = useState<WorkbenchTab>("services");
  const [catFilter, setCatFilter] = useState<ServiceCategoryFilter>("all");

  const services = telemetry?.services ?? [];
  const containers = telemetry?.dockerContainers ?? [];
  const images = telemetry?.dockerImages ?? [];
  const processes = telemetry?.processes ?? [];
  const dockerInstalled = telemetry?.dockerInstalled ?? false;

  const runningServices = useMemo(
    () => services.filter((s) => s.status === "running").length,
    [services],
  );
  const runningContainers = useMemo(
    () => containers.filter((c) => c.state === "running").length,
    [containers],
  );

  const filteredServices = useMemo(() => {
    if (catFilter === "all") return services;
    return services.filter((s) => s.category === catFilter);
  }, [services, catFilter]);

  const categoryMeta = (cat: string) => {
    switch (cat) {
      case "proxy":
        return {
          label: isZh ? "代理 / VPN" : "Proxy / VPN",
          icon: Shield,
          color: "#a78bfa",
        };
      case "web":
        return {
          label: "Web",
          icon: Globe,
          color: "#38bdf8",
        };
      case "container":
        return {
          label: isZh ? "容器" : "Container",
          icon: Box,
          color: "#60a5fa",
        };
      case "database":
        return {
          label: isZh ? "数据库" : "Database",
          icon: Database,
          color: "#34d399",
        };
      default:
        return {
          label: isZh ? "系统" : "System",
          icon: Server,
          color: "#94a3b8",
        };
    }
  };

  const tabs: {
    id: WorkbenchTab;
    label: string;
    count: string;
    icon: React.ComponentType<{ size?: number }>;
  }[] = [
    {
      id: "services",
      label: isZh ? "服务状态" : "Services",
      count: `${runningServices}/${services.length}`,
      icon: Shield,
    },
    {
      id: "containers",
      label: isZh ? "Docker 容器" : "Containers",
      count: dockerInstalled ? `${runningContainers}/${containers.length}` : "0",
      icon: Box,
    },
    {
      id: "images",
      label: isZh ? "Docker 镜像" : "Images",
      count: String(images.length),
      icon: Layers,
    },
    {
      id: "processes",
      label: isZh ? "进程管理" : "Processes",
      count: String(processes.length),
      icon: Cpu,
    },
  ];

  const categories: { id: ServiceCategoryFilter; label: string }[] = [
    { id: "all", label: isZh ? "全部" : "All" },
    { id: "proxy", label: isZh ? "代理 / VPN" : "Proxy / VPN" },
    { id: "web", label: "Web" },
    { id: "container", label: isZh ? "容器" : "Container" },
    { id: "database", label: isZh ? "数据库" : "Database" },
    { id: "system", label: isZh ? "系统" : "System" },
  ];

  return (
    <div className="surface-card flex flex-col overflow-hidden h-[380px]">
      {/* Unified Top Tab Strip */}
      <div
        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0"
        style={{ borderBottom: "1px solid var(--border-subtle)" }}
      >
        <div className="flex items-center gap-1 overflow-x-auto max-w-full">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[9px] text-[12px] font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0"
                style={{
                  background: active ? "var(--accent-soft)" : "transparent",
                  color: active ? "var(--accent)" : "var(--text-secondary)",
                  border: `1px solid ${active ? "var(--accent-border)" : "transparent"}`,
                }}
              >
                <Icon size={13} />
                <span>{item.label}</span>
                <span
                  className="text-[10.5px] font-mono px-1.5 py-0.25 rounded-full"
                  style={{
                    background: active
                      ? "color-mix(in srgb, var(--accent) 18%, transparent)"
                      : "var(--bg-surface-active)",
                    color: active ? "var(--accent)" : "var(--text-muted)",
                  }}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Category Filter Pills when viewing Services */}
        {tab === "services" && services.length > 0 && !compact && (
          <div className="flex items-center gap-1 overflow-x-auto max-w-full">
            {categories.map((cat) => {
              const active = catFilter === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCatFilter(cat.id)}
                  className="px-2 py-0.5 rounded-full text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0"
                  style={{
                    background: active
                      ? "var(--bg-surface-active)"
                      : "transparent",
                    color: active ? "var(--text-primary)" : "var(--text-muted)",
                  }}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Tab Body */}
      {tab === "processes" ? (
        <div className="flex-1 min-h-0">
          <ProcessTable
            processes={processes}
            compact={compact}
            frameless
            onKill={onKillProcess}
          />
        </div>
      ) : tab === "services" ? (
        <div className="flex-1 min-h-0 overflow-y-auto">
          {filteredServices.length === 0 ? (
            <div
              className="py-14 text-center text-[12.5px]"
              style={{ color: "var(--text-muted)" }}
            >
              {isZh
                ? "暂未检测到匹配服务（支持 Xray / sing-box / WireGuard / Nginx / Docker / 数据库等）"
                : "No matching services detected (supports Xray, sing-box, WireGuard, Nginx, Docker, DBs, etc.)"}
            </div>
          ) : (
            filteredServices.map((svc, idx) => {
              const meta = categoryMeta(svc.category);
              const CatIcon = meta.icon;
              const isRunning = svc.status === "running";
              const isFailed = svc.status === "failed";
              const dotColor = isRunning
                ? "var(--status-success)"
                : isFailed
                  ? "var(--status-danger)"
                  : "var(--text-muted)";
              const statusLabel = isRunning
                ? isZh
                  ? "运行中"
                  : "Running"
                : isFailed
                  ? isZh
                    ? "异常"
                    : "Failed"
                  : isZh
                    ? "已停止"
                    : "Stopped";

              return (
                <div
                  key={svc.name}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--bg-surface-hover)] transition-colors text-[12.5px]"
                  style={{
                    borderTop:
                      idx > 0 ? "1px solid var(--border-subtle)" : undefined,
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        background: dotColor,
                        boxShadow: isRunning
                          ? `0 0 8px ${dotColor}`
                          : undefined,
                      }}
                    />
                    <span className="font-semibold truncate">
                      {svc.displayName}
                    </span>
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.25 rounded-md text-[10.5px] font-medium shrink-0"
                      style={{
                        background: `color-mix(in srgb, ${meta.color} 14%, transparent)`,
                        color: meta.color,
                      }}
                    >
                      <CatIcon size={10.5} />
                      <span>{meta.label}</span>
                    </span>

                    {svc.ports.length > 0 && (
                      <div className="hidden @md:flex items-center gap-1 overflow-hidden">
                        {svc.ports.slice(0, 4).map((port) => (
                          <span
                            key={port}
                            className="px-1.5 py-0.25 rounded font-mono text-[10.5px] shrink-0"
                            style={{
                              background: "var(--bg-surface-active)",
                              color: "var(--text-secondary)",
                            }}
                          >
                            :{port}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0 text-[11.5px] font-mono">
                    {svc.memoryKb > 0 && (
                      <span style={{ color: "var(--text-muted)" }}>
                        {formatRssKb(svc.memoryKb)}
                      </span>
                    )}
                    <span
                      className="px-2 py-0.5 rounded-full font-sans text-[11px] font-medium"
                      style={{
                        background: isRunning
                          ? "var(--status-success-soft)"
                          : isFailed
                            ? "var(--status-danger-soft)"
                            : "var(--bg-surface-active)",
                        color: dotColor,
                      }}
                    >
                      {statusLabel}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : tab === "containers" ? (
        <div className="flex-1 min-h-0 overflow-y-auto">
          {!dockerInstalled ? (
            <div
              className="py-14 text-center text-[12.5px]"
              style={{ color: "var(--text-muted)" }}
            >
              {isZh ? "当前服务器未安装 Docker" : "Docker is not installed on this server"}
            </div>
          ) : containers.length === 0 ? (
            <div
              className="py-14 text-center text-[12.5px]"
              style={{ color: "var(--text-muted)" }}
            >
              {isZh ? "暂无 Docker 容器" : "No Docker containers found"}
            </div>
          ) : (
            containers.map((c, idx) => {
              const up = c.state === "running";
              return (
                <div
                  key={c.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--bg-surface-hover)] transition-colors text-[12px]"
                  style={{
                    borderTop:
                      idx > 0 ? "1px solid var(--border-subtle)" : undefined,
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        background: up
                          ? "var(--status-success)"
                          : "var(--text-muted)",
                        boxShadow: up
                          ? "0 0 8px var(--status-success)"
                          : undefined,
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold text-[12.5px] truncate">
                          {c.name}
                        </span>
                        <span
                          className="font-mono text-[11px] truncate"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {c.image}
                        </span>
                      </div>
                      {c.ports && (
                        <div
                          className="font-mono text-[10.5px] truncate mt-0.5"
                          style={{ color: "var(--text-muted)" }}
                          title={c.ports}
                        >
                          {c.ports}
                        </div>
                      )}
                    </div>
                  </div>

                  <span
                    className="px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0"
                    style={{
                      background: up
                        ? "var(--status-success-soft)"
                        : "var(--bg-surface-active)",
                      color: up ? "var(--status-success)" : "var(--text-muted)",
                    }}
                  >
                    {c.status}
                  </span>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto">
          {!dockerInstalled ? (
            <div
              className="py-14 text-center text-[12.5px]"
              style={{ color: "var(--text-muted)" }}
            >
              {isZh ? "当前服务器未安装 Docker" : "Docker is not installed on this server"}
            </div>
          ) : images.length === 0 ? (
            <div
              className="py-14 text-center text-[12.5px]"
              style={{ color: "var(--text-muted)" }}
            >
              {isZh ? "暂无本地 Docker 镜像" : "No Docker images found"}
            </div>
          ) : (
            images.map((img, idx) => (
              <div
                key={`${img.id}-${img.repository}-${img.tag}`}
                className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--bg-surface-hover)] transition-colors text-[12px]"
                style={{
                  borderTop:
                    idx > 0 ? "1px solid var(--border-subtle)" : undefined,
                }}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Layers
                    size={13}
                    className="shrink-0"
                    style={{ color: "var(--accent)" }}
                  />
                  <span className="font-mono font-medium truncate">
                    {img.repository}
                  </span>
                  <span
                    className="px-1.5 py-0.25 rounded font-mono text-[10.5px] shrink-0"
                    style={{
                      background: "var(--bg-surface-active)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    {img.tag}
                  </span>
                </div>
                <div className="flex items-center gap-3 shrink-0 font-mono text-[11.5px]">
                  <span
                    className="hidden @sm:inline"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {img.id.slice(0, 12)}
                  </span>
                  <span style={{ color: "var(--text-secondary)" }}>
                    {img.size}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
