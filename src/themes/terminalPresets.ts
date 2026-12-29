import type { ITheme } from "@xterm/xterm";
import type { TerminalAnsiPalette, TerminalSettings } from "../types/api";

export type FullTerminalTheme = Required<
  Pick<
    ITheme,
    | "background"
    | "foreground"
    | "cursor"
    | "cursorAccent"
    | "selectionBackground"
    | "black"
    | "red"
    | "green"
    | "yellow"
    | "blue"
    | "magenta"
    | "cyan"
    | "white"
    | "brightBlack"
    | "brightRed"
    | "brightGreen"
    | "brightYellow"
    | "brightBlue"
    | "brightMagenta"
    | "brightCyan"
    | "brightWhite"
  >
>;

export interface TerminalColorPreset {
  id: string;
  name: string;
  mode: "dark" | "light";
  /** Solid hex color used as base for selectionBackground (rendered with alpha in terminal) */
  selectionHex: string;
  theme: FullTerminalTheme;
}

export const TERMINAL_PRESETS: TerminalColorPreset[] = [
  {
    id: "aether-obsidian",
    name: "Aether Obsidian",
    mode: "dark",
    selectionHex: "#6c72ff",
    theme: {
      background: "#0c0e15",
      foreground: "#e4e8f4",
      cursor: "#818cf8",
      cursorAccent: "#0c0e15",
      selectionBackground: "rgba(108, 114, 255, 0.32)",
      black: "#181c28",
      red: "#f46c7d",
      green: "#4ade80",
      yellow: "#facc15",
      blue: "#60a5fa",
      magenta: "#c084fc",
      cyan: "#38bdf8",
      white: "#d5dced",
      brightBlack: "#515b74",
      brightRed: "#fb7185",
      brightGreen: "#86efac",
      brightYellow: "#fde047",
      brightBlue: "#93c5fd",
      brightMagenta: "#d8b4fe",
      brightCyan: "#7dd3fc",
      brightWhite: "#f8fafc",
    },
  },
  {
    id: "tokyo-night",
    name: "Tokyo Night",
    mode: "dark",
    selectionHex: "#7aa2f7",
    theme: {
      background: "#16161e",
      foreground: "#c0caf5",
      cursor: "#7aa2f7",
      cursorAccent: "#16161e",
      selectionBackground: "rgba(122, 162, 247, 0.28)",
      black: "#15161e",
      red: "#f7768e",
      green: "#9ece6a",
      yellow: "#e0af68",
      blue: "#7aa2f7",
      magenta: "#bb9af7",
      cyan: "#7dcfff",
      white: "#a9b1d6",
      brightBlack: "#414868",
      brightRed: "#ff899d",
      brightGreen: "#b9f27c",
      brightYellow: "#ff9e64",
      brightBlue: "#7da6ff",
      brightMagenta: "#c0a3ff",
      brightCyan: "#b4f9f8",
      brightWhite: "#c0caf5",
    },
  },
  {
    id: "catppuccin-mocha",
    name: "Catppuccin Mocha",
    mode: "dark",
    selectionHex: "#89b4fa",
    theme: {
      background: "#181825",
      foreground: "#cdd6f4",
      cursor: "#f5e0dc",
      cursorAccent: "#181825",
      selectionBackground: "rgba(137, 180, 250, 0.28)",
      black: "#45475a",
      red: "#f38ba8",
      green: "#a6e3a1",
      yellow: "#f9e2af",
      blue: "#89b4fa",
      magenta: "#f5c2e7",
      cyan: "#94e2d5",
      white: "#bac2de",
      brightBlack: "#585b70",
      brightRed: "#f38ba8",
      brightGreen: "#a6e3a1",
      brightYellow: "#f9e2af",
      brightBlue: "#89b4fa",
      brightMagenta: "#cba6f7",
      brightCyan: "#89dceb",
      brightWhite: "#cdd6f4",
    },
  },
  {
    id: "dracula",
    name: "Dracula",
    mode: "dark",
    selectionHex: "#bd93f9",
    theme: {
      background: "#21222c",
      foreground: "#f8f8f2",
      cursor: "#ff79c6",
      cursorAccent: "#21222c",
      selectionBackground: "rgba(189, 147, 249, 0.30)",
      black: "#21222c",
      red: "#ff5555",
      green: "#50fa7b",
      yellow: "#f1fa8c",
      blue: "#bd93f9",
      magenta: "#ff79c6",
      cyan: "#8be9fd",
      white: "#f8f8f2",
      brightBlack: "#6272a4",
      brightRed: "#ff6e6e",
      brightGreen: "#69ff94",
      brightYellow: "#ffffa5",
      brightBlue: "#d6acff",
      brightMagenta: "#ff92df",
      brightCyan: "#a4ffff",
      brightWhite: "#ffffff",
    },
  },
  {
    id: "nord-frost",
    name: "Nord Frost",
    mode: "dark",
    selectionHex: "#88c0d0",
    theme: {
      background: "#1d222d",
      foreground: "#d8dee9",
      cursor: "#88c0d0",
      cursorAccent: "#1d222d",
      selectionBackground: "rgba(136, 192, 208, 0.26)",
      black: "#3b4252",
      red: "#bf616a",
      green: "#a3be8c",
      yellow: "#ebcb8b",
      blue: "#81a1c1",
      magenta: "#b48ead",
      cyan: "#88c0d0",
      white: "#e5e9f0",
      brightBlack: "#4c566a",
      brightRed: "#d06f79",
      brightGreen: "#b1d196",
      brightYellow: "#f0d399",
      brightBlue: "#88c0d0",
      brightMagenta: "#c895bf",
      brightCyan: "#93ccdc",
      brightWhite: "#eceff4",
    },
  },
  {
    id: "solarized-dark",
    name: "Solarized Dark",
    mode: "dark",
    selectionHex: "#268bd2",
    theme: {
      background: "#002b36",
      foreground: "#93a1a1",
      cursor: "#2aa198",
      cursorAccent: "#002b36",
      selectionBackground: "rgba(38, 139, 210, 0.30)",
      black: "#073642",
      red: "#dc322f",
      green: "#859900",
      yellow: "#b58900",
      blue: "#268bd2",
      magenta: "#d33682",
      cyan: "#2aa198",
      white: "#eee8d5",
      brightBlack: "#586e75",
      brightRed: "#cb4b16",
      brightGreen: "#93a1a1",
      brightYellow: "#839496",
      brightBlue: "#657b83",
      brightMagenta: "#6c71c4",
      brightCyan: "#2aa198",
      brightWhite: "#fdf6e3",
    },
  },
  {
    id: "porcelain-light",
    name: "Porcelain Light",
    mode: "light",
    selectionHex: "#4f46e5",
    theme: {
      background: "#fafbfe",
      foreground: "#1e2433",
      cursor: "#4f46e5",
      cursorAccent: "#fafbfe",
      selectionBackground: "rgba(79, 70, 229, 0.18)",
      black: "#1e2433",
      red: "#dc2626",
      green: "#15803d",
      yellow: "#b45309",
      blue: "#2563eb",
      magenta: "#7c3aed",
      cyan: "#0e7490",
      white: "#e2e8f0",
      brightBlack: "#526075",
      brightRed: "#b91c1c",
      brightGreen: "#15803d",
      brightYellow: "#9a3412",
      brightBlue: "#1d4ed8",
      brightMagenta: "#6d28d9",
      brightCyan: "#0e7490",
      brightWhite: "#f8fafc",
    },
  },
  {
    id: "tokyo-daylight",
    name: "Tokyo Daylight",
    mode: "light",
    selectionHex: "#34548a",
    theme: {
      background: "#f6f7fb",
      foreground: "#343b58",
      cursor: "#34548a",
      cursorAccent: "#f6f7fb",
      selectionBackground: "rgba(52, 84, 138, 0.16)",
      black: "#24283b",
      red: "#c8374b",
      green: "#337538",
      yellow: "#96611c",
      blue: "#2959aa",
      magenta: "#7847bd",
      cyan: "#0f7a85",
      white: "#dfe3ef",
      brightBlack: "#6c7489",
      brightRed: "#a82436",
      brightGreen: "#2c6630",
      brightYellow: "#a85610",
      brightBlue: "#1f4994",
      brightMagenta: "#6535a8",
      brightCyan: "#0b6b76",
      brightWhite: "#ffffff",
    },
  },
  {
    id: "catppuccin-latte",
    name: "Catppuccin Latte",
    mode: "light",
    selectionHex: "#1e66f5",
    theme: {
      background: "#eff1f5",
      foreground: "#4c4f69",
      cursor: "#dc8a78",
      cursorAccent: "#eff1f5",
      selectionBackground: "rgba(30, 102, 245, 0.18)",
      black: "#5c5f77",
      red: "#d20f39",
      green: "#40a02b",
      yellow: "#df8e1d",
      blue: "#1e66f5",
      magenta: "#ea76cb",
      cyan: "#179299",
      white: "#acb0be",
      brightBlack: "#6c6f85",
      brightRed: "#d20f39",
      brightGreen: "#40a02b",
      brightYellow: "#df8e1d",
      brightBlue: "#1e66f5",
      brightMagenta: "#8839ef",
      brightCyan: "#04a5e5",
      brightWhite: "#bcc0cc",
    },
  },
  {
    id: "solarized-light",
    name: "Solarized Light",
    mode: "light",
    selectionHex: "#268bd2",
    theme: {
      background: "#fdf6e3",
      foreground: "#586e75",
      cursor: "#268bd2",
      cursorAccent: "#fdf6e3",
      selectionBackground: "rgba(38, 139, 210, 0.18)",
      black: "#073642",
      red: "#dc322f",
      green: "#5b7d00",
      yellow: "#b56900",
      blue: "#268bd2",
      magenta: "#8c46b8",
      cyan: "#0d857d",
      white: "#eee8d5",
      brightBlack: "#7a8c90",
      brightRed: "#cb4b16",
      brightGreen: "#4d6b00",
      brightYellow: "#9c5500",
      brightBlue: "#1e74b3",
      brightMagenta: "#6c36a8",
      brightCyan: "#0a6f68",
      brightWhite: "#fdf6e3",
    },
  },
];

export function isHexDark(color: string): boolean {
  const clean = color.trim().replace("#", "");
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  if (full.length !== 6) return true;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return true;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 140;
}

export function hexToRgbaSafe(color: string, alpha: number): string {
  const trimmed = color.trim();
  if (trimmed.startsWith("rgba(") || trimmed.startsWith("rgb(")) {
    return trimmed;
  }
  const clean = trimmed.replace("#", "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (![r, g, b].some(Number.isNaN)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (![r, g, b].some(Number.isNaN)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  return `rgba(12, 14, 21, ${alpha})`;
}

export function paletteFromPreset(preset: TerminalColorPreset): TerminalAnsiPalette {
  const { theme } = preset;
  return {
    selectionBackground: preset.selectionHex,
    black: theme.black,
    red: theme.red,
    green: theme.green,
    yellow: theme.yellow,
    blue: theme.blue,
    magenta: theme.magenta,
    cyan: theme.cyan,
    white: theme.white,
    brightBlack: theme.brightBlack,
    brightRed: theme.brightRed,
    brightGreen: theme.brightGreen,
    brightYellow: theme.brightYellow,
    brightBlue: theme.brightBlue,
    brightMagenta: theme.brightMagenta,
    brightCyan: theme.brightCyan,
    brightWhite: theme.brightWhite,
  };
}

/**
 * Single source of truth resolving all 20 terminal colors (base + 16 ANSI + selection)
 * for both live xterm.js terminals and the Settings live preview card.
 */
export function resolveTerminalTheme(termCfg: TerminalSettings): FullTerminalTheme {
  const presetObj = getPresetById(termCfg.presetId);
  const base = presetObj.theme;
  if (!termCfg.useCustomColors) {
    return { ...base };
  }

  const p = termCfg.customPalette;
  const bg = termCfg.backgroundColor || base.background;
  const selSource = p?.selectionBackground || presetObj.selectionHex;

  return {
    background: bg,
    foreground: termCfg.foregroundColor || base.foreground,
    cursor: termCfg.cursorColor || base.cursor,
    cursorAccent: bg,
    selectionBackground: hexToRgbaSafe(selSource, 0.34),
    black: p?.black || base.black,
    red: p?.red || base.red,
    green: p?.green || base.green,
    yellow: p?.yellow || base.yellow,
    blue: p?.blue || base.blue,
    magenta: p?.magenta || base.magenta,
    cyan: p?.cyan || base.cyan,
    white: p?.white || base.white,
    brightBlack: p?.brightBlack || base.brightBlack,
    brightRed: p?.brightRed || base.brightRed,
    brightGreen: p?.brightGreen || base.brightGreen,
    brightYellow: p?.brightYellow || base.brightYellow,
    brightBlue: p?.brightBlue || base.brightBlue,
    brightMagenta: p?.brightMagenta || base.brightMagenta,
    brightCyan: p?.brightCyan || base.brightCyan,
    brightWhite: p?.brightWhite || base.brightWhite,
  };
}

export interface MonoFontOption {
  family: string;
  bundled: boolean;
  styleZh: string;
  styleEn: string;
}

export const MONO_FONT_CATALOG: MonoFontOption[] = [
  {
    family: "JetBrains Mono",
    bundled: true,
    styleZh: "内置 · 高识别几何旗舰",
    styleEn: "Built-in · Crisp IDE geometric",
  },
  {
    family: "Fira Code",
    bundled: true,
    styleZh: "内置 · 连字编程字体",
    styleEn: "Built-in · Coding ligatures",
  },
  {
    family: "IBM Plex Mono",
    bundled: true,
    styleZh: "内置 · 工业斜零精准等宽",
    styleEn: "Built-in · Engineered neo-grotesque",
  },
  {
    family: "Source Code Pro",
    bundled: true,
    styleZh: "内置 · Adobe 温润人文",
    styleEn: "Built-in · Adobe humanist mono",
  },
  {
    family: "Roboto Mono",
    bundled: true,
    styleZh: "内置 · 清晰圆润几何",
    styleEn: "Built-in · Clean geometric",
  },
  {
    family: "Ubuntu Mono",
    bundled: true,
    styleZh: "内置 · 经典 Linux 窄体",
    styleEn: "Built-in · Classic Linux condensed",
  },
  {
    family: "Inconsolata",
    bundled: true,
    styleZh: "内置 · 紧凑高密度代码",
    styleEn: "Built-in · High-density narrow",
  },
  {
    family: "Space Mono",
    bundled: true,
    styleZh: "内置 · 复古科幻机械感",
    styleEn: "Built-in · Retro sci-fi display",
  },
  {
    family: "Cascadia Code",
    bundled: false,
    styleZh: "系统 · Windows 现代等宽",
    styleEn: "System · Windows modern mono",
  },
  {
    family: "Consolas",
    bundled: false,
    styleZh: "系统 · Windows 经典等宽",
    styleEn: "System · Classic Windows mono",
  },
];

export const CURATED_MONO_FONTS = MONO_FONT_CATALOG.map((f) => f.family);

/**
 * Builds a valid CSS font-family stack from a user-selected or user-typed font.
 * Strips stray quotes, pairs Cascadia Code with Cascadia Mono on Windows, and
 * falls back to Consolas before bundled JetBrains Mono so switching to system fonts works reliably.
 */
export function buildTerminalFontStack(rawFontFamily: string): string {
  const seen = new Set<string>();
  const families: string[] = [];

  const pushFamily = (name: string) => {
    const clean = name.trim().replace(/^["']+|["']+$/g, "");
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    if (key === "monospace" || key === "sans-serif" || key === "serif") {
      families.push(key);
    } else if (/^[a-zA-Z0-9_-]+$/.test(clean)) {
      families.push(clean);
    } else {
      families.push(`"${clean.replace(/"/g, '\\"')}"`);
    }
  };

  for (const part of rawFontFamily.split(",")) {
    const trimmed = part.trim().replace(/^["']+|["']+$/g, "");
    if (!trimmed) continue;
    pushFamily(trimmed);
    if (trimmed.toLowerCase() === "cascadia code") {
      pushFamily("Cascadia Mono");
    }
  }

  if (families.length === 0) {
    pushFamily("JetBrains Mono");
  }
  pushFamily("Consolas");
  pushFamily("JetBrains Mono");
  pushFamily("monospace");
  return families.join(", ");
}

export { CURATED_ACCENTS } from "./desktopIconGeometry.mjs";

export function getPresetById(id: string): TerminalColorPreset {
  return TERMINAL_PRESETS.find((p) => p.id === id) ?? TERMINAL_PRESETS[0];
}

const PRESET_FAMILY_COUNTERPARTS: Record<string, string> = {
  "aether-obsidian": "porcelain-light",
  "porcelain-light": "aether-obsidian",
  "tokyo-night": "tokyo-daylight",
  "tokyo-daylight": "tokyo-night",
  "catppuccin-mocha": "catppuccin-latte",
  "catppuccin-latte": "catppuccin-mocha",
  "solarized-dark": "solarized-light",
  "solarized-light": "solarized-dark",
};

/**
 * Resolves an appropriate terminal color preset when switching app theme polarity.
 * Keeps same-mode presets unchanged, swaps paired preset families symmetrically,
 * restores the user's preferred preset for the target mode when available, and
 * falls back to the mode default preset.
 */
export function resolvePresetForTheme(
  currentPresetId: string,
  nextTheme: "dark" | "light",
  preferredPresetId?: string,
): TerminalColorPreset {
  const current = getPresetById(currentPresetId);
  if (current.mode === nextTheme) {
    return current;
  }

  const counterpartId = PRESET_FAMILY_COUNTERPARTS[current.id];
  if (
    counterpartId &&
    current.id !== "aether-obsidian" &&
    current.id !== "porcelain-light"
  ) {
    const twin = getPresetById(counterpartId);
    if (twin.mode === nextTheme) {
      return twin;
    }
  }

  if (preferredPresetId) {
    const preferred = getPresetById(preferredPresetId);
    if (preferred.id === preferredPresetId && preferred.mode === nextTheme) {
      return preferred;
    }
  }

  if (counterpartId) {
    const twin = getPresetById(counterpartId);
    if (twin.mode === nextTheme) {
      return twin;
    }
  }

  return getPresetById(
    nextTheme === "light" ? "porcelain-light" : "aether-obsidian",
  );
}
