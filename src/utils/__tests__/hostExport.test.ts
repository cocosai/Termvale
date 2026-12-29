import { describe, expect, it } from "vitest";
import type { HostProfile } from "../../types/api";
import { formatHostsExport } from "../hostExport";

const sampleHosts: HostProfile[] = [
  {
    id: "host-1",
    name: "prod edge\nProxyCommand evil",
    hostname: "10.0.0.8\r\nBadDirective yes",
    port: 2222,
    username: "ops",
    authType: "key",
    hasPassword: true,
    keyId: "key-1",
    identityFile: "~/.ssh/id_ed25519",
    proxy: {
      proxyType: "jumpHost",
      jumpHostId: null,
      host: "bastion.example.com",
      port: 2200,
      username: "jump",
      hasPassword: true,
    },
    group: "Production",
    tags: ["edge", "linux"],
    color: "#6c72ff",
    keepaliveSecs: 30,
    notes: 'Line1, "quoted"\nLine2',
    detectedOs: "linux",
    lastConnectedAt: null,
    createdAt: "2026-12-20T00:00:00Z",
    updatedAt: "2026-12-20T00:00:00Z",
  },
  {
    id: "host-2",
    name: "prod edge\nProxyCommand evil",
    hostname: "10.0.0.9",
    port: 22,
    username: "ubuntu",
    authType: "password",
    hasPassword: true,
    keyId: null,
    identityFile: null,
    proxy: {
      proxyType: "none",
      jumpHostId: null,
      host: null,
      port: null,
      username: null,
      hasPassword: false,
    },
    group: "General",
    tags: [],
    color: "#34d399",
    keepaliveSecs: 0,
    notes: "",
    detectedOs: "ubuntu",
    lastConnectedAt: null,
    createdAt: "2026-12-20T00:00:00Z",
    updatedAt: "2026-12-20T00:00:00Z",
  },
];

describe("formatHostsExport", () => {
  it("exports valid JSON metadata while omitting secrets", () => {
    const out = formatHostsExport(sampleHosts, "json");
    expect(out.filename).toBe("termvale-hosts.json");
    const parsed = JSON.parse(out.content) as {
      version: number;
      hosts: Array<Record<string, unknown>>;
    };
    expect(parsed.version).toBe(1);
    expect(parsed.hosts).toHaveLength(2);
    expect(parsed.hosts[0].hasPassword).toBeUndefined();
    expect(parsed.hosts[0].keyId).toBeUndefined();
    expect(out.content).not.toContain("encryptedPassword");
  });

  it("strips CR/LF directive injection and deduplicates OpenSSH aliases", () => {
    const out = formatHostsExport(sampleHosts, "ssh");
    expect(out.filename).toBe("ssh_config");
    expect(out.content).not.toContain("\nProxyCommand");
    expect(out.content).not.toContain("\nBadDirective");
    expect(out.content).toContain("Host prod-edge-ProxyCommand-evil\n");
    expect(out.content).toContain("Host prod-edge-ProxyCommand-evil-2\n");
    expect(out.content).toContain("  Port 2222\n");
    expect(out.content).toContain("  IdentityFile ~/.ssh/id_ed25519\n");
    expect(out.content).toContain("  ServerAliveInterval 30\n");
    expect(out.content).toContain("  ProxyJump jump@bastion.example.com:2200\n");
    // Default port 22 and keepalive 0 stay omitted on host-2
    expect(out.content).not.toContain("Port 22\n");
  });

  it("resolves jumpHostId references against allHosts during OpenSSH export", () => {
    const bastion: HostProfile = {
      ...sampleHosts[1],
      id: "bastion-id",
      name: "bastion",
      hostname: "jump.internal.example",
      port: 2222,
      username: "jumpuser",
      proxy: {
        proxyType: "none",
        jumpHostId: null,
        host: null,
        port: null,
        username: null,
        hasPassword: false,
      },
    };
    const internal: HostProfile = {
      ...sampleHosts[1],
      id: "internal-id",
      name: "internal-app",
      hostname: "10.10.0.5",
      proxy: {
        proxyType: "jumpHost",
        jumpHostId: "bastion-id",
        host: null,
        port: null,
        username: null,
        hasPassword: false,
      },
    };
    const out = formatHostsExport([internal], "ssh", [bastion, internal]);
    expect(out.content).toContain(
      "  ProxyJump jumpuser@jump.internal.example:2222\n",
    );
  });

  it("escapes CSV fields safely per RFC 4180", () => {
    const out = formatHostsExport(sampleHosts, "csv");
    expect(out.filename).toBe("termvale-hosts.csv");
    const lines = out.content.trim().split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe("name,hostname,port,username,group,tags,notes,identityFile");
    expect(lines[1]).toContain('"Line1, ""quoted"" Line2"');
    expect(lines[1]).toContain("edge;linux");
  });

  it("exports Tabby-compatible YAML profiles structure", () => {
    const out = formatHostsExport(sampleHosts, "yaml");
    expect(out.filename).toBe("termvale-hosts.yaml");
    expect(out.content.startsWith("profiles:\n")).toBe(true);
    expect(out.content).toContain("    type: ssh\n");
    expect(out.content).toContain('      host: "10.0.0.9"\n');
    expect(out.content).toContain("      port: 22\n");
    expect(out.content).toContain('      user: "ubuntu"\n');
  });
});
