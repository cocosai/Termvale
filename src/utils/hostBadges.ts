import type { HostProfile } from "../types/api";

export type CloudProviderId =
  | "aws"
  | "aliyun"
  | "tencent"
  | "azure"
  | "digitalocean"
  | "gcp"
  | "cloudflare"
  | "huawei"
  | "oracle"
  | "vultr"
  | "hetzner"
  | "linode"
  | "local"
  | "generic";

export type OsDistroId =
  | "ubuntu"
  | "debian"
  | "centos"
  | "rocky"
  | "alma"
  | "rhel"
  | "alpine"
  | "arch"
  | "fedora"
  | "opensuse"
  | "kali"
  | "freebsd"
  | "macos"
  | "windows"
  | "linux";

export interface ProviderMeta {
  id: CloudProviderId;
  labelEn: string;
  labelZh: string;
  /** Subtle tint used only for soft pill icon backing */
  tint: string;
}

export interface OsMeta {
  id: OsDistroId;
  label: string;
  tint: string;
}

export const PROVIDER_META: Record<CloudProviderId, ProviderMeta> = {
  aws: { id: "aws", labelEn: "AWS", labelZh: "亚马逊云 AWS", tint: "#ff9900" },
  aliyun: { id: "aliyun", labelEn: "Alibaba Cloud", labelZh: "阿里云", tint: "#ff6a00" },
  tencent: { id: "tencent", labelEn: "Tencent Cloud", labelZh: "腾讯云", tint: "#006eff" },
  azure: { id: "azure", labelEn: "Microsoft Azure", labelZh: "微软云 Azure", tint: "#0078d4" },
  digitalocean: {
    id: "digitalocean",
    labelEn: "DigitalOcean",
    labelZh: "DigitalOcean 水滴",
    tint: "#0080ff",
  },
  gcp: { id: "gcp", labelEn: "Google Cloud", labelZh: "谷歌云 GCP", tint: "#4285f4" },
  cloudflare: {
    id: "cloudflare",
    labelEn: "Cloudflare",
    labelZh: "Cloudflare",
    tint: "#f38020",
  },
  huawei: { id: "huawei", labelEn: "Huawei Cloud", labelZh: "华为云", tint: "#e60012" },
  oracle: { id: "oracle", labelEn: "Oracle Cloud", labelZh: "甲骨文云 OCI", tint: "#f80000" },
  vultr: { id: "vultr", labelEn: "Vultr", labelZh: "Vultr", tint: "#007bfc" },
  hetzner: { id: "hetzner", labelEn: "Hetzner", labelZh: "Hetzner", tint: "#d50c2d" },
  linode: { id: "linode", labelEn: "Linode / Akamai", labelZh: "Linode", tint: "#00a95c" },
  local: { id: "local", labelEn: "Local / LAN", labelZh: "内网 / 本机", tint: "#64748b" },
  generic: { id: "generic", labelEn: "Server", labelZh: "服务器", tint: "#6c72ff" },
};

export const OS_META: Record<OsDistroId, OsMeta> = {
  ubuntu: { id: "ubuntu", label: "Ubuntu", tint: "#e95420" },
  debian: { id: "debian", label: "Debian", tint: "#d70a53" },
  centos: { id: "centos", label: "CentOS", tint: "#932279" },
  rocky: { id: "rocky", label: "Rocky Linux", tint: "#10b981" },
  alma: { id: "alma", label: "AlmaLinux", tint: "#0069da" },
  rhel: { id: "rhel", label: "Red Hat", tint: "#ee0000" },
  alpine: { id: "alpine", label: "Alpine Linux", tint: "#0d597f" },
  arch: { id: "arch", label: "Arch Linux", tint: "#1793d1" },
  fedora: { id: "fedora", label: "Fedora", tint: "#51a2da" },
  opensuse: { id: "opensuse", label: "openSUSE", tint: "#73ba25" },
  kali: { id: "kali", label: "Kali Linux", tint: "#367bf0" },
  freebsd: { id: "freebsd", label: "FreeBSD", tint: "#ab2b28" },
  macos: { id: "macos", label: "macOS", tint: "#64748b" },
  windows: { id: "windows", label: "Windows", tint: "#00a4ef" },
  linux: { id: "linux", label: "Linux", tint: "#64748b" },
};

const PROVIDER_RULES: { id: CloudProviderId; pattern: RegExp }[] = [
  {
    id: "aws",
    pattern:
      /(?:^|[\s._/-]|[^\x00-\x7f])(aws|amazon|ec2|eks|lightsail)(?:$|[\s._/0-9-]|[^\x00-\x7f])|amazonaws\.com|亚马逊/i,
  },
  {
    id: "aliyun",
    pattern:
      /(?:^|[\s._/-]|[^\x00-\x7f])(aliyun|alicloud|alibaba|ecs)(?:$|[\s._/0-9-]|[^\x00-\x7f])|aliyuncs\.com|阿里云|阿里/i,
  },
  {
    id: "tencent",
    pattern:
      /(?:^|[\s._/-]|[^\x00-\x7f])(tencent|qcloud|cvm|lighthouse)(?:$|[\s._/0-9-]|[^\x00-\x7f])|myqcloud\.com|腾讯云|腾讯/i,
  },
  {
    id: "azure",
    pattern:
      /(?:^|[\s._/-]|[^\x00-\x7f])(azure|microsoft|msft|aks)(?:$|[\s._/0-9-]|[^\x00-\x7f])|azure\.com|cloudapp\.net|微软/i,
  },
  {
    id: "digitalocean",
    pattern:
      /(?:^|[\s._/-]|[^\x00-\x7f])(digitalocean|droplet|do)(?:$|[\s._/0-9-]|[^\x00-\x7f])|digital\s*ocean|水滴|数字海洋/i,
  },
  {
    id: "gcp",
    pattern:
      /(?:^|[\s._/-]|[^\x00-\x7f])(gcp|gce|gke|google)(?:$|[\s._/0-9-]|[^\x00-\x7f])|googleusercontent\.com|google\s*cloud|谷歌云|谷歌/i,
  },
  {
    id: "cloudflare",
    pattern:
      /(?:^|[\s._/-]|[^\x00-\x7f])(cloudflare|cf)(?:$|[\s._/0-9-]|[^\x00-\x7f])|workers\.dev/i,
  },
  {
    id: "huawei",
    pattern:
      /(?:^|[\s._/-]|[^\x00-\x7f])(huawei|huaweicloud)(?:$|[\s._/0-9-]|[^\x00-\x7f])|华为云|华为/i,
  },
  {
    id: "oracle",
    pattern:
      /(?:^|[\s._/-]|[^\x00-\x7f])(oracle|oci)(?:$|[\s._/0-9-]|[^\x00-\x7f])|oraclecloud\.com|甲骨文/i,
  },
  {
    id: "vultr",
    pattern: /(?:^|[\s._/-]|[^\x00-\x7f])vultr(?:$|[\s._/0-9-]|[^\x00-\x7f])/i,
  },
  {
    id: "hetzner",
    pattern:
      /(?:^|[\s._/-]|[^\x00-\x7f])hetzner(?:$|[\s._/0-9-]|[^\x00-\x7f])|your-server\.de/i,
  },
  {
    id: "linode",
    pattern:
      /(?:^|[\s._/-]|[^\x00-\x7f])(linode|akamai)(?:$|[\s._/0-9-]|[^\x00-\x7f])/i,
  },
];

const OS_RULES: { id: OsDistroId; pattern: RegExp }[] = [
  { id: "ubuntu", pattern: /(?:^|[\s._/-]|[^\x00-\x7f])ubuntu(?:$|[\s._/0-9-]|[^\x00-\x7f])/i },
  { id: "debian", pattern: /(?:^|[\s._/-]|[^\x00-\x7f])debian(?:$|[\s._/0-9-]|[^\x00-\x7f])/i },
  { id: "rocky", pattern: /(?:^|[\s._/-]|[^\x00-\x7f])rocky(?:linux)?(?:$|[\s._/0-9-]|[^\x00-\x7f])/i },
  { id: "alma", pattern: /(?:^|[\s._/-]|[^\x00-\x7f])alma(?:linux)?(?:$|[\s._/0-9-]|[^\x00-\x7f])/i },
  { id: "centos", pattern: /(?:^|[\s._/-]|[^\x00-\x7f])centos(?:$|[\s._/0-9-]|[^\x00-\x7f])/i },
  { id: "rhel", pattern: /(?:^|[\s._/-]|[^\x00-\x7f])(rhel|redhat|red\s*hat)(?:$|[\s._/0-9-]|[^\x00-\x7f])/i },
  { id: "alpine", pattern: /(?:^|[\s._/-]|[^\x00-\x7f])alpine(?:$|[\s._/0-9-]|[^\x00-\x7f])/i },
  { id: "arch", pattern: /(?:^|[\s._/-]|[^\x00-\x7f])arch(?:linux)?(?:$|[\s._/0-9-]|[^\x00-\x7f])/i },
  { id: "fedora", pattern: /(?:^|[\s._/-]|[^\x00-\x7f])fedora(?:$|[\s._/0-9-]|[^\x00-\x7f])/i },
  { id: "opensuse", pattern: /(?:^|[\s._/-]|[^\x00-\x7f])(opensuse|suse|sles)(?:$|[\s._/0-9-]|[^\x00-\x7f])/i },
  { id: "kali", pattern: /(?:^|[\s._/-]|[^\x00-\x7f])kali(?:$|[\s._/0-9-]|[^\x00-\x7f])/i },
  { id: "freebsd", pattern: /(?:^|[\s._/-]|[^\x00-\x7f])freebsd(?:$|[\s._/0-9-]|[^\x00-\x7f])/i },
  { id: "macos", pattern: /(?:^|[\s._/-]|[^\x00-\x7f])(macos|darwin|osx)(?:$|[\s._/0-9-]|[^\x00-\x7f])/i },
  { id: "windows", pattern: /(?:^|[\s._/-]|[^\x00-\x7f])(windows|win10|win11|winserver)(?:$|[\s._/0-9-]|[^\x00-\x7f])/i },
  { id: "linux", pattern: /(?:^|[\s._/-]|[^\x00-\x7f])linux(?:$|[\s._/0-9-]|[^\x00-\x7f])/i },
];

function isPrivateOrLocalHostname(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  if (!h) return false;
  if (
    h === "localhost" ||
    h === "::1" ||
    h.startsWith("127.") ||
    h.endsWith(".local") ||
    h.endsWith(".lan") ||
    h.endsWith(".internal")
  ) {
    return true;
  }
  if (h.startsWith("192.168.") || h.startsWith("10.")) return true;
  const m172 = /^172\.(\d+)\./.exec(h);
  if (m172) {
    const oct = Number(m172[1]);
    if (oct >= 16 && oct <= 31) return true;
  }
  return false;
}

function matchProviderInText(text: string): CloudProviderId | null {
  if (!text.trim()) return null;
  for (const rule of PROVIDER_RULES) {
    if (rule.pattern.test(text)) {
      return rule.id;
    }
  }
  return null;
}

export function detectProviderFromFields(input: {
  name?: string;
  group?: string;
  hostname?: string;
  tags?: string[];
  notes?: string;
}): CloudProviderId {
  // Precedence from most specific host identity -> broader group fallback
  // (e.g. "DO-Singapore-Droplet" inside group "Azure & DO" resolves to DigitalOcean, not Azure)
  const fields = [
    input.hostname ?? "",
    input.name ?? "",
    (input.tags ?? []).join(" "),
    input.notes ?? "",
    input.group ?? "",
  ];

  for (const field of fields) {
    const hit = matchProviderInText(field);
    if (hit) return hit;
  }

  const corpus = fields.join(" ");
  if (
    /(?:^|[\s._/-]|[^\x00-\x7f])(local|lan|homelab|nas|home)(?:$|[\s._/0-9-]|[^\x00-\x7f])|内网|本机|局域网/i.test(
      corpus,
    ) ||
    isPrivateOrLocalHostname(input.hostname ?? "")
  ) {
    return "local";
  }

  return "generic";
}

export function detectOsFromText(text: string): OsDistroId | null {
  if (!text) return null;
  for (const rule of OS_RULES) {
    if (rule.pattern.test(text)) {
      return rule.id;
    }
  }
  return null;
}

export function detectHostOs(input: {
  name?: string;
  username?: string;
  tags?: string[];
  notes?: string;
  detectedOs?: string | null;
}): OsDistroId | null {
  if (input.detectedOs?.trim()) {
    return detectOsFromText(input.detectedOs);
  }

  // 1. Tags carry the highest explicit user intent (e.g. #debian, #ubuntu)
  if (input.tags?.length) {
    const fromTags = detectOsFromText(input.tags.join(" "));
    if (fromTags) return fromTags;
  }
  // 2. Host name & notes
  const fromNameNotes = detectOsFromText(
    `${input.name ?? ""} ${input.notes ?? ""}`,
  );
  if (fromNameNotes) return fromNameNotes;

  // 3. Common default cloud usernames
  const u = (input.username ?? "").trim().toLowerCase();
  if (u === "ubuntu") return "ubuntu";
  if (u === "debian") return "debian";
  if (u === "centos") return "centos";
  if (u === "rocky") return "rocky";
  if (u === "almalinux") return "alma";
  if (u === "fedora") return "fedora";
  if (u === "alpine") return "alpine";
  if (u === "arch") return "arch";
  if (u === "ec2-user") return "linux";

  return null;
}

export function detectHostBadges(host: Pick<
  HostProfile,
  "name" | "group" | "hostname" | "username" | "tags" | "notes"
> & Partial<Pick<HostProfile, "detectedOs">>) {
  const provider = detectProviderFromFields(host);
  const os = detectHostOs(host);

  // Separate explicit tags that are purely OS/provider identifiers (now rendered as crisp logos)
  // while keeping custom tags (e.g. #prod, #gpu, #tokyo) visible as subtle chips.
  let osTagSource: string | null = null;
  const customTags: string[] = [];

  for (const rawTag of host.tags) {
    const tag = rawTag.trim();
    if (!tag) continue;

    const tagOs = detectOsFromText(tag);
    if (tagOs && tagOs === os) {
      if (!osTagSource) osTagSource = rawTag;
      continue;
    }

    const tagProvider = detectProviderFromFields({ tags: [tag] });
    if (tagProvider !== "generic" && tagProvider !== "local" && tagProvider === provider) {
      continue;
    }

    customTags.push(rawTag);
  }

  return {
    provider,
    providerMeta: PROVIDER_META[provider],
    os,
    osMeta: os ? OS_META[os] : null,
    osTagSource,
    customTags,
  };
}

/** Matches search queries against localized provider & OS names as well as raw host fields */
export function hostMatchesQuery(host: HostProfile, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  if (
    host.name.toLowerCase().includes(q) ||
    host.hostname.toLowerCase().includes(q) ||
    String(host.port).includes(q) ||
    host.username.toLowerCase().includes(q) ||
    host.group.toLowerCase().includes(q) ||
    host.notes.toLowerCase().includes(q) ||
    host.tags.some((tag) => tag.toLowerCase().includes(q))
  ) {
    return true;
  }

  const { providerMeta, osMeta } = detectHostBadges(host);
  if (
    providerMeta.id !== "generic" &&
    (providerMeta.labelEn.toLowerCase().includes(q) ||
      providerMeta.labelZh.toLowerCase().includes(q))
  ) {
    return true;
  }
  if (osMeta && osMeta.label.toLowerCase().includes(q)) {
    return true;
  }
  return false;
}
