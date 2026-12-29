import { describe, expect, it } from "vitest";
import { findConflict, normalizeCombo } from "../../shortcuts/registry";
import type { ShortcutMap } from "../../types/api";

const SAMPLE_BINDINGS: ShortcutMap = {
  copy: "Ctrl+Shift+C",
  paste: "Ctrl+Shift+V",
  find: "Ctrl+Shift+F",
  newTab: "Ctrl+Shift+T",
  closeTab: "Ctrl+Shift+W",
  nextTab: "Ctrl+Tab",
  prevTab: "Ctrl+Shift+Tab",
  toggleSftp: "Ctrl+Shift+E",
  clearTerminal: "Ctrl+Shift+K",
  zoomIn: "Ctrl+=",
  zoomOut: "Ctrl+-",
  zoomReset: "Ctrl+0",
};

describe("shortcuts registry", () => {
  it("normalizes modifier aliases accurately without ungrouped regex false positives", () => {
    expect(normalizeCombo("control+shift+c")).toBe("Ctrl+Shift+C");
    expect(normalizeCombo("cmd+shift+v")).toBe("Meta+Shift+V");
    expect(normalizeCombo("win+k")).toBe("Meta+K");
    expect(normalizeCombo("super+alt+f")).toBe("Meta+Alt+F");
    // Ensure a key containing 'ctrl' or 'win' substring is NOT misclassified as a modifier
    expect(normalizeCombo("Alt+Window")).toBe("Alt+Window");
    expect(normalizeCombo("Shift+ControlLeft")).toBe("Shift+ControlLeft");
  });

  it("detects conflicts against other actions but not itself", () => {
    expect(findConflict(SAMPLE_BINDINGS, "paste", "ctrl+shift+c")).toBe("copy");
    expect(findConflict(SAMPLE_BINDINGS, "copy", "Ctrl+Shift+C")).toBeNull();
    expect(findConflict(SAMPLE_BINDINGS, "copy", "Alt+C")).toBeNull();
  });
});
