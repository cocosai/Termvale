import { describe, expect, it } from "vitest";
import { TerminalSyntaxHighlighter } from "../terminalHighlighter";

const enc = new TextEncoder();

describe("TerminalSyntaxHighlighter", () => {
  it("highlights plain Unix prompts and command-not-found stderr with ANSI 16-color SGR", () => {
    const hl = new TerminalSyntaxHighlighter();
    const prompt = hl.process(enc.encode("root@localhost:~# "), true);
    expect(prompt).toContain("\x1b[");
    expect(prompt).toContain("root");
    expect(prompt).toContain("localhost");

    const err = hl.process(
      enc.encode("-bash: docker: command not found\r\n"),
      true,
    );
    expect(err).toContain("\x1b[31m");
    expect(err).toContain("command not found");
  });

  it("bypasses text when remote shell already sets ANSI colors including colon SGR (38:2::r:g:b)", () => {
    const hl = new TerminalSyntaxHighlighter();
    const colonSgr = "\x1b[38:2::255:128:0merror 500 10.0.0.1\x1b[0m";
    const out = hl.process(enc.encode(colonSgr), true);
    // Remote colored text must remain untouched (no injected \x1b[31m)
    expect(out).toBe(colonSgr);

    // After reset, highlighting resumes normally
    const afterReset = hl.process(
      enc.encode("fatal error at 192.168.1.1"),
      true,
    );
    expect(afterReset).toContain("\x1b[31m");
    expect(afterReset).toContain("\x1b[36m192.168.1.1\x1b[39m");
  });

  it("bypasses alternate-screen TUI apps even with combined DECSET (?1049;1000h)", () => {
    const hl = new TerminalSyntaxHighlighter();
    const enterAlt = "\x1b[?1049;1000hERROR 500 10.0.0.1";
    expect(hl.process(enc.encode(enterAlt), true)).toBe(enterAlt);

    const exitAlt = "\x1b[?1049;1000lERROR 500";
    const afterExit = hl.process(enc.encode(exitAlt), true);
    expect(afterExit).toContain("\x1b[31mERROR\x1b[39m");
  });

  it("preserves split escape sequences across chunks", () => {
    const hl = new TerminalSyntaxHighlighter();
    const p1 = hl.process(enc.encode("hello \x1b[3"), true);
    const p2 = hl.process(enc.encode("2mgreen error\x1b[0m"), true);
    expect(p1 + p2).toBe("hello \x1b[32mgreen error\x1b[0m");
  });

  it("bypasses syntax highlighting during >16KB flood bursts while keeping state", () => {
    const hl = new TerminalSyntaxHighlighter();
    const huge = "ERROR 500 10.0.0.1\n".repeat(1200);
    expect(huge.length).toBeGreaterThan(16384);
    expect(hl.process(enc.encode(huge), true)).toBe(huge);
  });

  it("handles SGR 49 background reset, preserves DCS payloads, and resets UTF-8 decoder cleanly", () => {
    const hl = new TerminalSyntaxHighlighter();
    // Background color suppresses highlighting until SGR 49 resets background
    const bgText = "\x1b[41mERROR 500\x1b[49mERROR 500";
    const out = hl.process(enc.encode(bgText), true);
    expect(out.startsWith("\x1b[41mERROR 500\x1b[49m")).toBe(true);
    expect(out.slice("\x1b[41mERROR 500\x1b[49m".length)).toContain("\x1b[31mERROR\x1b[39m");

    // DCS string sequence (ESC P ... ESC \) must pass through untouched
    const dcs = "\x1bP+qERROR 500 10.0.0.1\x1b\\";
    expect(hl.process(enc.encode(dcs), true)).toBe(dcs);

    // Truncated UTF-8 sequence followed by reset() must NOT corrupt next reconnect output
    hl.process(new Uint8Array([0xe4, 0xb8]), true);
    hl.reset();
    const cleanAfterReset = hl.process(enc.encode("OK"), true);
    expect(cleanAfterReset).not.toContain("\uFFFD");
    expect(cleanAfterReset).toContain("OK");
  });

  it("distinguishes prompt user@host from md, yaml/env, sh scripts, logs, and plain files while ignoring split `-environment/`", () => {
    const hl = new TerminalSyntaxHighlighter();
    const p1 = hl.process(enc.encode("coco@DESKTOP-I5LAAGK:~/proj$ cd dev"), true);
    const p2 = hl.process(enc.encode("-environment/\r\n"), true);
    // Prompt identity is clean uniform cyan/teal (never shell green or faint @ gap)
    expect(p1).toContain("\x1b[36mcoco@DESKTOP-I5LAAGK\x1b[39m");
    expect(p2).toBe("-environment/\r\n");

    const plainLs = hl.process(
      enc.encode(
        "README.md        compose.yaml  .env  env.sh  doctor.sh  install-20261222-025842-1112.log  install.lock\r\n",
      ),
      true,
    );
    expect(plainLs).toContain("\x1b[35mREADME.md\x1b[39m");
    expect(plainLs).toContain("\x1b[33mcompose.yaml\x1b[39m");
    expect(plainLs).toContain("\x1b[33m.env\x1b[39m");
    expect(plainLs).toContain("\x1b[32menv.sh\x1b[39m");
    expect(plainLs).toContain("\x1b[32mdoctor.sh\x1b[39m");
    expect(plainLs).toContain("\x1b[90minstall-20261222-025842-1112.log\x1b[39m");
    // Ordinary file remains clean default foreground (no SGR color wrap)
    expect(plainLs.endsWith("  install.lock\r\n")).toBe(true);
  });

  it("rewrites WSL/Ubuntu colored PS1 prompts and NTFS 0777 green ls --color filenames into distinct non-conflicting roles", () => {
    const hl = new TerminalSyntaxHighlighter();
    const ps1 = hl.process(
      enc.encode(
        "\x1b[01;32mcoco@DESKTOP-I5LAAGK\x1b[00m:\x1b[01;34m~/proj/dev-environment\x1b[00m$ ls\r\n",
      ),
      true,
    );
    expect(ps1).toContain("\x1b[1;36mcoco@DESKTOP-I5LAAGK\x1b[0m");
    expect(ps1).not.toContain("\x1b[01;32mcoco@DESKTOP-I5LAAGK");

    const wslLs = hl.process(
      enc.encode(
        "\x1b[0m\x1b[01;34mdev-environment\x1b[0m  \x1b[34;42mmgd-ys\x1b[0m  \x1b[30;42mtmp-dir\x1b[0m  \x1b[01;32mREADME.md\x1b[0m  \x1b[01;32mcompose.yaml\x1b[0m  \x1b[01;32menv.sh\x1b[0m  \x1b[01;32minstall-20261222.log\x1b[0m  \x1b[01;32minstall.lock\x1b[0m\r\n",
      ),
      true,
    );
    // Stripped noisy GNU ls background fills (ow=34;42 / tw=30;42) -> matches standard `di=01;34` weight & blue
    expect(wslLs).toContain("\x1b[01;34mmgd-ys\x1b[0m");
    expect(wslLs).toContain("\x1b[01;34mtmp-dir\x1b[0m");
    expect(wslLs).not.toContain(";42m");
    expect(wslLs).toContain("\x1b[35mREADME.md\x1b[0m");
    expect(wslLs).toContain("\x1b[33mcompose.yaml\x1b[0m");
    expect(wslLs).toContain("\x1b[32menv.sh\x1b[0m");
    expect(wslLs).toContain("\x1b[90minstall-20261222.log\x1b[0m");
    // Bogus NTFS executable green is stripped from ordinary lockfiles
    expect(wslLs).not.toContain("\x1b[01;32minstall.lock");
    expect(wslLs).toContain("install.lock");
  });

  it("only matches prompts at real line start while preserving standalone flag and unified path highlighting", () => {
    const hl = new TerminalSyntaxHighlighter();
    const cmd = hl.process(
      enc.encode("coco@DESKTOP:~/proj$ cargo build --release /var/log/app.log\r\n"),
      true,
    );
    expect(cmd).toContain("\x1b[96m--release\x1b[39m");
    expect(cmd).toContain("\x1b[34m/var/log/app.log\x1b[39m");

    const mid = hl.process(enc.encode("prefix "), true);
    const midPromptLike = hl.process(enc.encode("root@localhost:~# "), true);
    expect(mid).toBe("prefix ");
    expect(midPromptLike).not.toContain("\x1b[91mroot\x1b[39m");
  });
});
