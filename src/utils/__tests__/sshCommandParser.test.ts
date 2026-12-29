import { describe, expect, it } from "vitest";
import { parseSshCommand } from "../sshCommandParser";

describe("parseSshCommand", () => {
  it("parses standard ssh user@host with flags", () => {
    const parsed = parseSshCommand(
      "ssh -p 2222 -i ~/.ssh/prod_ed25519 ubuntu@10.0.0.5",
    );
    expect(parsed).toMatchObject({
      username: "ubuntu",
      hostname: "10.0.0.5",
      port: 2222,
      keyHint: "~/.ssh/prod_ed25519",
    });
  });

  it("parses compact -p2200 and -l user flags", () => {
    const parsed = parseSshCommand("ssh -l deploy -p2200 203.0.113.10");
    expect(parsed).toMatchObject({
      username: "deploy",
      hostname: "203.0.113.10",
      port: 2200,
    });
  });

  it("parses sshpass wrapped commands with quoted password", () => {
    const parsed = parseSshCommand(
      "sshpass -p 's3cr!t pass' ssh -p 2202 root@192.168.1.9",
    );
    expect(parsed).toMatchObject({
      username: "root",
      hostname: "192.168.1.9",
      port: 2202,
      password: "s3cr!t pass",
    });
  });

  it("parses ssh:// URI and bracketed IPv6 targets", () => {
    const uri = parseSshCommand("ssh://admin@server.example.com:2202");
    expect(uri).toMatchObject({
      username: "admin",
      hostname: "server.example.com",
      port: 2202,
    });

    const ipv6 = parseSshCommand("ssh root@[2001:db8::1]:2222");
    expect(ipv6).toMatchObject({
      username: "root",
      hostname: "2001:db8::1",
      port: 2222,
    });
  });

  it("returns null for empty or invalid input", () => {
    expect(parseSshCommand("")).toBeNull();
    expect(parseSshCommand("   ")).toBeNull();
  });
});
