import type { ShortcutAction, ShortcutMap, ShortcutSettings } from "../types/api";

export const SHORTCUT_ACTION_ORDER: ShortcutAction[] = [
  "copy",
  "paste",
  "find",
  "toggleSftp",
  "newTab",
  "closeTab",
  "nextTab",
  "prevTab",
  "clearTerminal",
  "zoomIn",
  "zoomOut",
  "zoomReset",
];

export const SHORTCUT_PRESETS: Record<"standard" | "alt" | "meta", ShortcutMap> = {
  standard: {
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
  },
  alt: {
    copy: "Alt+C",
    paste: "Alt+V",
    find: "Alt+F",
    newTab: "Alt+T",
    closeTab: "Alt+W",
    nextTab: "Alt+]",
    prevTab: "Alt+[",
    toggleSftp: "Alt+E",
    clearTerminal: "Alt+K",
    zoomIn: "Ctrl+=",
    zoomOut: "Ctrl+-",
    zoomReset: "Ctrl+0",
  },
  meta: {
    copy: "Meta+C",
    paste: "Meta+V",
    find: "Meta+F",
    newTab: "Meta+T",
    closeTab: "Meta+W",
    nextTab: "Meta+Shift+]",
    prevTab: "Meta+Shift+[",
    toggleSftp: "Meta+E",
    clearTerminal: "Meta+K",
    zoomIn: "Meta+=",
    zoomOut: "Meta+-",
    zoomReset: "Meta+0",
  },
};

export const DEFAULT_SHORTCUT_SETTINGS: ShortcutSettings = {
  preset: "standard",
  smartCtrlC: true,
  bindings: { ...SHORTCUT_PRESETS.standard },
};
