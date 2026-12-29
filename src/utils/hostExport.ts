import type { HostProfile } from "../types/api";

export type HostExportFormat = "json" | "ssh" | "csv" | "yaml";

export interface HostExportArtifact {
  content: string;
  filename: string;
  extension?: string;
  mimeType: string;
}

function sanitizeSingleLine(value: string | null | undefined): string {
  if (!value) return "";
  return value.replace(/[\r\n\0]+/g, " ").trim();
}

function sanitizeSshAlias(rawName: string, hostname: string, index: number): string {
  const cleaned = sanitizeSingleLine(rawName)
    .replace(/\s+/g, "-")
    .replace(/[#?*\[\]!]/g, "");
  if (cleaned) return cleaned;
  const hostClean = sanitizeSingleLine(hostname).replace(/\s+/g, "-");
  return hostClean || `host-${index + 1}`;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function escapeYamlScalar(value: string): string {
  const single = sanitizeSingleLine(value);
  return `"${single.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * Formats host profiles for portable config export without ever emitting plaintext
 * passwords, private keys, or proxy secret tokens.
 */
export function formatHostsExport(
  hosts: HostProfile[],
  format: HostExportFormat,
  allHosts?: HostProfile[],
): HostExportArtifact {
  if (format === "ssh") {
    const hostsById = new Map<string, HostProfile>();
    for (const h of allHosts ?? hosts) {
      hostsById.set(h.id, h);
    }
    const usedAliases = new Set<string>();
    const blocks = hosts.map((host, idx) => {
      const hostname = sanitizeSingleLine(host.hostname);
      const user = sanitizeSingleLine(host.username);
      const identityFile = sanitizeSingleLine(host.identityFile);
      const group = sanitizeSingleLine(host.group);
      let alias = sanitizeSshAlias(host.name, hostname, idx);
      if (usedAliases.has(alias)) {
        alias = `${alias}-${idx + 1}`;
      }
      usedAliases.add(alias);

      const lines: string[] = [];
      if (group) {
        lines.push(`# Group: ${group}`);
      }
      lines.push(`Host ${alias}`);
      lines.push(`  HostName ${hostname}`);
      if (user) {
        lines.push(`  User ${user}`);
      }
      if (host.port && host.port !== 22) {
        lines.push(`  Port ${host.port}`);
      }
      if (identityFile) {
        lines.push(`  IdentityFile ${identityFile}`);
      }
      if (host.keepaliveSecs && host.keepaliveSecs > 0) {
        lines.push(`  ServerAliveInterval ${host.keepaliveSecs}`);
      }
      if (host.proxy?.proxyType === "jumpHost") {
        const linked = host.proxy.jumpHostId
          ? hostsById.get(host.proxy.jumpHostId)
          : undefined;
        const jumpHost = sanitizeSingleLine(linked?.hostname ?? host.proxy.host);
        const jumpUser = sanitizeSingleLine(linked?.username ?? host.proxy.username);
        const rawJumpPort = linked?.port ?? host.proxy.port;
        const jumpPort = rawJumpPort && rawJumpPort !== 22 ? `:${rawJumpPort}` : "";
        if (jumpHost) {
          lines.push(`  ProxyJump ${jumpUser ? `${jumpUser}@` : ""}${jumpHost}${jumpPort}`);
        }
      }
      return lines.join("\n");
    });

    return {
      content:
        blocks.length > 0
          ? `# Exported by Termvale (secrets omitted)\n\n${blocks.join("\n\n")}\n`
          : "# Exported by Termvale (no hosts)\n",
      filename: "ssh_config",
      mimeType: "text/plain",
    };
  }

  if (format === "csv") {
    const header = "name,hostname,port,username,group,tags,notes,identityFile";
    const rows = hosts.map((h) =>
      [
        escapeCsvCell(sanitizeSingleLine(h.name)),
        escapeCsvCell(sanitizeSingleLine(h.hostname)),
        String(h.port || 22),
        escapeCsvCell(sanitizeSingleLine(h.username)),
        escapeCsvCell(sanitizeSingleLine(h.group || "General")),
        escapeCsvCell((h.tags ?? []).map((t) => sanitizeSingleLine(t)).filter(Boolean).join(";")),
        escapeCsvCell(sanitizeSingleLine(h.notes)),
        escapeCsvCell(sanitizeSingleLine(h.identityFile)),
      ].join(","),
    );
    return {
      content: `${[header, ...rows].join("\n")}\n`,
      filename: "termvale-hosts.csv",
      extension: "csv",
      mimeType: "text/csv",
    };
  }

  if (format === "yaml") {
    const entries = hosts.map((h) => {
      const lines = [
        `  - name: ${escapeYamlScalar(h.name || h.hostname)}`,
        `    type: ssh`,
        `    group: ${escapeYamlScalar(h.group || "General")}`,
        `    options:`,
        `      host: ${escapeYamlScalar(h.hostname)}`,
        `      port: ${Number(h.port) || 22}`,
      ];
      if (sanitizeSingleLine(h.username)) {
        lines.push(`      user: ${escapeYamlScalar(h.username)}`);
      }
      return lines.join("\n");
    });
    return {
      content:
        entries.length > 0
          ? `profiles:\n${entries.join("\n")}\n`
          : "profiles: []\n",
      filename: "termvale-hosts.yaml",
      extension: "yaml",
      mimeType: "application/yaml",
    };
  }

  const sanitizedHosts = hosts.map((h) => ({
    name: h.name,
    hostname: h.hostname,
    port: h.port,
    username: h.username,
    authType: h.authType,
    group: h.group,
    tags: h.tags,
    keepaliveSecs: h.keepaliveSecs,
    notes: h.notes,
    ...(h.identityFile ? { identityFile: h.identityFile } : {}),
    ...(h.detectedOs ? { detectedOs: h.detectedOs } : {}),
  }));

  return {
    content: `${JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        hosts: sanitizedHosts,
      },
      null,
      2,
    )}\n`,
    filename: "termvale-hosts.json",
    extension: "json",
    mimeType: "application/json",
  };
}
