import { describe, expect, it } from "vitest";
import { commandCatalog, filterCommands } from "../commandCatalog";
import { inputBytes } from "../terminalPaste";

const decoder = new TextDecoder();

describe("built-in command catalog", () => {
  const zh = commandCatalog("zh-CN");
  const en = commandCatalog("en-US");

  it("has unique, locale-independent commands with no implicit submission", () => {
    expect(zh.map((row) => row.id)).toEqual(en.map((row) => row.id));
    expect(new Set(zh.map((row) => row.command)).size).toBe(zh.length);
    for (const row of zh) {
      expect(row.autoEnter).toBe(false);
      expect(row.command).not.toMatch(/[\r\n]/);
      const bytes = inputBytes(
        { text: row.command, autoEnter: row.autoEnter },
        false,
      );
      expect(decoder.decode(bytes!)).toBe(row.command);
    }
  });

  it("searches category, name, command and notes across multiple terms", () => {
    expect(filterCommands(zh, "磁盘 df -h", "")[0].command).toBe("df -hT");
    expect(filterCommands(en, "docker STATS", "Docker")).toHaveLength(1);
    expect(filterCommands(zh, "docker", "Git")).toHaveLength(0);
    expect(
      filterCommands([{ ...zh[0], description: "My Filter" }], "my filter", ""),
    ).toHaveLength(1);
  });
});

describe("terminal payloads", () => {
  it("keeps insert-only snippets from running on plain shells", () => {
    expect(
      inputBytes({ text: "pwd\nuptime", autoEnter: false }, false),
    ).toBeNull();
    expect(
      inputBytes({ text: "pwd\x1b[201~", autoEnter: false }, true),
    ).toBeNull();
    expect(
      decoder.decode(inputBytes({ text: "pwd\r\n", autoEnter: false }, false)!),
    ).toBe("pwd");
    expect(
      decoder.decode(
        inputBytes({ text: "pwd\nuptime\n", autoEnter: false }, true)!,
      ),
    ).toBe("\x1b[200~pwd\ruptime\x1b[201~");
  });

  it("adds exactly one final Enter only when requested", () => {
    expect(
      decoder.decode(
        inputBytes({ text: "pwd\r\nuptime\n", autoEnter: true }, true)!,
      ),
    ).toBe("pwd\ruptime\r");
  });

  it("rejects a multiline broadcast to an unprotected shell", () => {
    expect(inputBytes({ text: "pwd\nuptime" }, false, true)).toBeNull();
    expect(
      decoder.decode(inputBytes({ text: "pwd\nuptime" }, true, true)!),
    ).toBe("\x1b[200~pwd\ruptime\x1b[201~");
  });
});
