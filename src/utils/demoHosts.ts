import type { AuthType, HostProfile, ServerTelemetry } from "../types/api";

const DEMO_GROUPS: {
  group: string;
  entries: {
    name: string;
    hostname: string;
    username: string;
    tags: string[];
    notes: string;
  }[];
  color: string;
  count: number;
}[] = [
  {
    group: "AWS",
    color: "#ff9900",
    count: 10,
    entries: [
      {
        name: "AWS-Tokyo-API-Gateway-Cluster-Node",
        hostname: "ec2-54-248-112.ap-northeast-1.amazonaws.com",
        username: "ubuntu",
        tags: ["ubuntu", "prod", "gateway"],
        notes: "Primary AWS Tokyo API ingress",
      },
      {
        name: "AWS-Sydney-Edge",
        hostname: "13.236.44",
        username: "admin",
        tags: ["debian", "prod"],
        notes: "Debian 12 Sydney worker",
      },
      {
        name: "AWS-Virginia-ML",
        hostname: "3.88.140",
        username: "ubuntu",
        tags: ["ubuntu", "gpu"],
        notes: "Inference cluster node",
      },
    ],
  },
  {
    group: "阿里云",
    color: "#f59e0b",
    count: 9,
    entries: [
      {
        name: "阿里云-上海-Core",
        hostname: "ecs-sh.aliyuncs.com",
        username: "root",
        tags: ["rocky", "core"],
        notes: "华东2 核心业务 ECS",
      },
      {
        name: "阿里云-杭州-DB",
        hostname: "47.98.210",
        username: "postgres",
        tags: ["debian", "pg16"],
        notes: "PostgreSQL 主库节点",
      },
      {
        name: "阿里云-香港-Proxy",
        hostname: "47.242.88",
        username: "ops",
        tags: ["alpine", "proxy"],
        notes: "轻量级跨境转发节点",
      },
    ],
  },
  {
    group: "腾讯云",
    color: "#38bdf8",
    count: 8,
    entries: [
      {
        name: "腾讯云-广州-CVM",
        hostname: "cvm-gz.myqcloud.com",
        username: "ubuntu",
        tags: ["ubuntu", "web"],
        notes: "华南生产 Web 节点",
      },
      {
        name: "腾讯云-新加坡-CDN",
        hostname: "43.134.90",
        username: "root",
        tags: ["centos", "edge"],
        notes: "东南亚边缘缓存节点",
      },
    ],
  },
  {
    group: "Google Cloud",
    color: "#22c55e",
    count: 7,
    entries: [
      {
        name: "GCP-Taiwan-GKE",
        hostname: "35.229.180",
        username: "gke-ops",
        tags: ["debian", "k8s"],
        notes: "asia-east1 Kubernetes node",
      },
      {
        name: "GCP-Iowa-Analytics",
        hostname: "34.122.40",
        username: "ubuntu",
        tags: ["ubuntu", "analytics"],
        notes: "ClickHouse warehouse",
      },
    ],
  },
  {
    group: "Azure & DO",
    color: "#6c72ff",
    count: 9,
    entries: [
      {
        name: "Azure-JapanEast-App",
        hostname: "app-jp.cloudapp.azure.com",
        username: "azureuser",
        tags: ["ubuntu", "prod"],
        notes: "Microsoft Azure AKS worker",
      },
      {
        name: "DO-Singapore-Droplet",
        hostname: "159.223.72",
        username: "root",
        tags: ["debian", "droplet"],
        notes: "DigitalOcean 水滴新加坡",
      },
      {
        name: "Azure-WinBuild-Runner",
        hostname: "20.210.44",
        username: "builder",
        tags: ["windows", "ci"],
        notes: "Windows CI build host",
      },
    ],
  },
  {
    group: "Edge & LAN",
    color: "#f43f5e",
    count: 7,
    entries: [
      {
        name: "Cloudflare-Tunnel-GW",
        hostname: "172.18.2",
        username: "edge",
        tags: ["alpine", "quic"],
        notes: "Cloudflare Argo Tunnel gateway",
      },
      {
        name: "Oracle-Osaka-ARM",
        hostname: "168.138.45",
        username: "ubuntu",
        tags: ["ubuntu", "arm64"],
        notes: "OCI Ampere A1 instance",
      },
      {
        name: "HomeLab-NAS-Storage",
        hostname: "192.168.1",
        username: "admin",
        tags: ["arch", "nas"],
        notes: "内网 ZFS 存储主机",
      },
    ],
  },
];

const AUTH_CYCLE: AuthType[] = ["localSsh", "key", "password"];

/**
 * Generates 50 realistic multi-cloud + multi-OS hosts ONLY for browser preview (`?demo50=1`)
 * so users & QA can inspect 50+ host scaling without touching real desktop data.
 */
export function buildDemo50Hosts(): HostProfile[] {
  const result: HostProfile[] = [];
  const baseTs = Date.now();
  let seq = 1;

  for (const spec of DEMO_GROUPS) {
    for (let i = 1; i <= spec.count; i++) {
      const idx = seq++;
      const tpl = spec.entries[(i - 1) % spec.entries.length];
      const pad = String(i).padStart(2, "0");
      const authType = AUTH_CYCLE[idx % AUTH_CYCLE.length];
      const created = new Date(baseTs - idx * 3600_000 * 6).toISOString();
      const lastConnected =
        idx % 3 === 0
          ? new Date(baseTs - idx * 600_000).toISOString()
          : null;

      const hostname = /^\d+\.\d+\.\d+$/.test(tpl.hostname)
        ? `${tpl.hostname}.${10 + i}`
        : tpl.hostname.replace(/^([^.]+)\./, `$1-${pad}.`);

      result.push({
        id: `demo-host-${idx}`,
        name: `${tpl.name}-${pad}`,
        hostname,
        port: idx % 7 === 0 ? 2222 : 22,
        username: tpl.username,
        authType,
        hasPassword: authType === "password",
        keyId: authType === "key" ? "demo-key-1" : null,
        identityFile: authType === "localSsh" ? "~/.ssh/id_ed25519" : null,
        group: spec.group,
        tags: tpl.tags,
        color: spec.color,
        keepaliveSecs: 30,
        notes: tpl.notes,
        detectedOs: null,
        lastConnectedAt: lastConnected,
        createdAt: created,
        updatedAt: created,
      });
    }
  }

  return result;
}

/**
 * Generates realistic multi-service telemetry ONLY for browser preview (`?demoMonitor=1`)
 * so we can visually QA the complete Monitor Dashboard without touching desktop state.
 */
export function buildDemoMonitorTelemetry(): ServerTelemetry {
  return {
    timestampMs: Date.now(),
    hostname: "aws-tokyo-edge-01",
    osName: "Debian GNU/Linux 12 (bookworm)",
    kernelVersion: "6.1.0-54-cloud-amd64",
    arch: "x86_64",
    cpuModel: "AMD EPYC 7R13 Processor",
    virtType: "KVM",
    publicIp: "54.248.112.42",
    privateIp: "172.31.12.8",
    geoStatus: "online",
    geoLocal: false,
    geoCountry: "Japan",
    geoCountryCode: "JP",
    geoRegion: "Tokyo",
    geoCity: "Tokyo",
    geoIsp: "Amazon AWS",
    nicName: "ens5",
    linkSpeedMbps: 1000,
    netRxTotalBytes: 148 * 1024 * 1024 * 1024,
    netTxTotalBytes: 112 * 1024 * 1024 * 1024,
    diskTotalKb: 80 * 1024 * 1024,
    diskUsedKb: 26 * 1024 * 1024,
    uptimeSecs: 14 * 86400 + 6 * 3600 + 22 * 60,
    cpuCores: 4,
    cpuPercent: 24.6,
    loadAvg: [0.48, 0.36, 0.29],
    memUsedKb: 3_355_443,
    memTotalKb: 8_388_608,
    memPercent: 40.0,
    swapUsedKb: 128 * 1024,
    swapTotalKb: 2 * 1024 * 1024,
    netRxBytesPerSec: 2_840_000,
    netTxBytesPerSec: 1_920_000,
    disks: [
      {
        filesystem: "/dev/nvme0n1p1",
        mountPoint: "/",
        usedKb: 26 * 1024 * 1024,
        totalKb: 80 * 1024 * 1024,
        usedPercent: 32.5,
      },
    ],
    processes: [
      {
        pid: 512,
        user: "root",
        cpuPercent: 6.4,
        memPercent: 1.8,
        rssKb: 148_000,
        state: "Ssl",
        command: "/usr/local/bin/xray run -c /etc/xray/config.json",
      },
      {
        pid: 814,
        user: "root",
        cpuPercent: 4.2,
        memPercent: 3.1,
        rssKb: 256_000,
        state: "Ssl",
        command: "/usr/bin/dockerd -H fd:// --containerd=/run/containerd/containerd.sock",
      },
      {
        pid: 1024,
        user: "www-data",
        cpuPercent: 1.9,
        memPercent: 0.7,
        rssKb: 58_000,
        state: "S",
        command: "nginx: worker process",
      },
      {
        pid: 1290,
        user: "postgres",
        cpuPercent: 1.2,
        memPercent: 4.5,
        rssKb: 372_000,
        state: "Ss",
        command: "postgres: 16/main: writer",
      },
    ],
    services: [
      {
        name: "xray",
        displayName: "Xray",
        category: "proxy",
        status: "running",
        ports: [443, 8443],
        memoryKb: 148_000,
        pids: 1,
      },
      {
        name: "wireguard",
        displayName: "WireGuard",
        category: "proxy",
        status: "running",
        ports: [51820],
        memoryKb: 0,
        pids: 1,
      },
      {
        name: "sing-box",
        displayName: "sing-box",
        category: "proxy",
        status: "running",
        ports: [2083],
        memoryKb: 42_000,
        pids: 1,
      },
      {
        name: "nginx",
        displayName: "Nginx",
        category: "web",
        status: "running",
        ports: [80, 443],
        memoryKb: 64_000,
        pids: 3,
      },
      {
        name: "docker",
        displayName: "Docker",
        category: "container",
        status: "running",
        ports: [],
        memoryKb: 256_000,
        pids: 1,
      },
      {
        name: "postgres",
        displayName: "PostgreSQL",
        category: "database",
        status: "running",
        ports: [5432],
        memoryKb: 372_000,
        pids: 5,
      },
      {
        name: "redis",
        displayName: "Redis",
        category: "database",
        status: "stopped",
        ports: [],
        memoryKb: 0,
        pids: 0,
      },
    ],
    dockerInstalled: true,
    dockerContainers: [
      {
        id: "a1b2c3d4e5f6",
        name: "nginx-gateway",
        image: "nginx:1.27-alpine",
        state: "running",
        status: "Up 14 days",
        ports: "0.0.0.0:80->80/tcp, 0.0.0.0:443->443/tcp",
      },
      {
        id: "b2c3d4e5f6a1",
        name: "xray-reality",
        image: "ghcr.io/xtls/xray-core:latest",
        state: "running",
        status: "Up 14 days",
        ports: "0.0.0.0:8443->8443/tcp",
      },
      {
        id: "c3d4e5f6a1b2",
        name: "api-backend",
        image: "aether/api:v2.4.1",
        state: "running",
        status: "Up 6 days",
        ports: "127.0.0.1:8080->8080/tcp",
      },
      {
        id: "d4e5f6a1b2c3",
        name: "redis-cache",
        image: "redis:7-alpine",
        state: "exited",
        status: "Exited (0) 2 days ago",
        ports: "",
      },
    ],
    dockerImages: [
      {
        repository: "nginx",
        tag: "1.27-alpine",
        id: "9f8e7d6c5b4a",
        size: "43.2MB",
      },
      {
        repository: "ghcr.io/xtls/xray-core",
        tag: "latest",
        id: "7a6b5c4d3e2f",
        size: "52.8MB",
      },
      {
        repository: "redis",
        tag: "7-alpine",
        id: "3c2d1e0f9a8b",
        size: "38.4MB",
      },
    ],
  };
}
