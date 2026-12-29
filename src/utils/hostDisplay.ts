import type { HostProfile } from "../types/api";

export const MASKED_HOST = "****";

export function isHostIpRevealed(
  key: string,
  globalVisible: boolean,
  overrides: Record<string, boolean>,
): boolean {
  if (key && Object.prototype.hasOwnProperty.call(overrides, key)) {
    return overrides[key];
  }
  return globalVisible;
}

export function resolveHostIpKey(entity: {
  id?: string | null;
  hostId?: string | null;
  tabKey?: string | null;
}): string {
  return entity.hostId || entity.id || entity.tabKey || "";
}

export function formatDisplayHostname(
  hostname: string,
  showIp: boolean,
): string {
  const clean = hostname.trim();
  if (!clean) return "";
  if (!showIp) return MASKED_HOST;
  if (clean.includes(":") && !clean.startsWith("[")) {
    return `[${clean}]`;
  }
  return clean;
}

export function formatHostDisplayAddress(opts: {
  username?: string | null;
  hostname: string;
  port?: number | null;
  showIp: boolean;
  includeUsername?: boolean;
  omitDefaultPort?: boolean;
}): string {
  const host = formatDisplayHostname(opts.hostname, opts.showIp) || MASKED_HOST;
  const userPrefix =
    opts.includeUsername === false
      ? ""
      : `${opts.username?.trim() || "?"}@`;
  const port = opts.port ?? 22;
  const showPort = !opts.omitDefaultPort || port !== 22;
  return showPort ? `${userPrefix}${host}:${port}` : `${userPrefix}${host}`;
}

export function formatSavedHostAddress(
  host: Pick<HostProfile, "username" | "hostname" | "port">,
  showIp: boolean,
  opts?: { compact?: boolean },
): string {
  if (opts?.compact) {
    return formatHostDisplayAddress({
      hostname: host.hostname,
      port: host.port,
      showIp,
      includeUsername: false,
      omitDefaultPort: true,
    });
  }
  const user = host.username?.trim();
  const displayHost = formatDisplayHostname(host.hostname, showIp) || MASKED_HOST;
  return `${user ? `${user}@` : ""}${displayHost}:${host.port}`;
}

export function formatMaskedIp(
  ip: string | null | undefined,
  showIp: boolean,
): string {
  const clean = (ip ?? "").trim();
  if (!clean) return "";
  return showIp ? clean : MASKED_HOST;
}
