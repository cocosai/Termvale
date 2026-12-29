import { create } from "zustand";
import { apiBridge, isTauriRuntime, syncAndroidSystemBars } from "../services/bridge";
import { DEFAULT_SHORTCUT_SETTINGS } from "../shortcuts/presets";
import {
  CURATED_ACCENTS,
  getPresetById,
  hexToRgbaSafe,
  isHexDark,
  paletteFromPreset,
  resolvePresetForTheme,
  TERMINAL_PRESETS,
} from "../themes/terminalPresets";
import {
  DESKTOP_ICON_STYLES,
  type AppSettings,
  type DesktopIconStyle,
  type Locale,
  type ThemeMode,
} from "../types/api";
import { desktopIconDataUrl } from "../themes/desktopIcons";

export type VaultSection =
  | "hosts"
  | "sftp"
  | "monitor"
  | "keys"
  | "logs"
  | "settings"
  | "help";

export type SettingsTab =
  | "appearance"
  | "icons"
  | "terminal"
  | "shortcuts"
  | "security"
  | "general"
  | "about";

const ALL_SETTINGS_TABS: readonly SettingsTab[] = [
  "appearance",
  "icons",
  "terminal",
  "shortcuts",
  "security",
  "general",
  "about",
];

const NATIVE_ONLY_SETTINGS_TABS = new Set<SettingsTab>(["icons", "security"]);

export function resolveAvailableSettingsTabs(hasNativeRuntime: boolean): SettingsTab[] {
  return hasNativeRuntime
    ? [...ALL_SETTINGS_TABS]
    : ALL_SETTINGS_TABS.filter((tab) => !NATIVE_ONLY_SETTINGS_TABS.has(tab));
}

export function resolveActiveSettingsTab(
  tab: SettingsTab,
  hasNativeRuntime: boolean,
): SettingsTab {
  const available = resolveAvailableSettingsTabs(hasNativeRuntime);
  return available.includes(tab) ? tab : "appearance";
}

export interface ToastItem {
  id: string;
  kind: "info" | "success" | "warning" | "error";
  message: string;
}

export interface UpdateSettingsOptions {
  /** Save immediately without the 180ms debounce. */
  immediate?: boolean;
  /** Await backend persistence BEFORE updating Zustand/DOM (required for newly picked wallpapers so Tauri's asset protocol scope allows the file before WebView loads it). */
  waitSaveBeforeCommit?: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  locale: "zh-CN",
  defaultPort: 22,
  defaultKeepaliveSecs: 30,
  autoReconnect: true,
  allowRemoteGeoLookup: false,
  alwaysShowMobileBar: false,
  appearance: {
    theme: "dark",
    desktopIconStyle: "layers",
    desktopIconMode: "auto",
    accentColor: "#6c72ff",
    backgroundImagePath: null,
    backgroundMode: "cover",
    backgroundOffsetX: 0,
    backgroundOffsetY: 0,
    backgroundZoom: 100,
    backgroundOpacity: 0.24,
    backgroundBlur: 14,
    surfaceOpacity: 0.9,
    customCanvasBg: null,
  },
  terminal: {
    presetId: "aether-obsidian",
    useCustomColors: false,
    fontFamily: "JetBrains Mono",
    fontSize: 14,
    fontWeight: 400,
    lineHeight: 1.32,
    letterSpacing: 0,
    foregroundColor: "#e4e8f4",
    backgroundColor: "#0c0e15",
    cursorColor: "#818cf8",
    customPalette: paletteFromPreset(TERMINAL_PRESETS[0]),
    cursorStyle: "bar",
    cursorBlink: true,
    webglRenderer: true,
    scrollback: 10000,
    rightClickSmartAction: true,
    syntaxHighlight: true,
  },
  shortcuts: DEFAULT_SHORTCUT_SETTINGS,
};

/** Maps a curated accent hex cleanly between dark and light theme counterparts for WCAG contrast. */
export function mapAccentForTheme(accentColor: string, nextTheme: ThemeMode): string {
  const low = accentColor.toLowerCase();
  const match = CURATED_ACCENTS.find(
    (c) => c.dark.toLowerCase() === low || c.light.toLowerCase() === low,
  );
  if (match) {
    return nextTheme === "dark" ? match.dark : match.light;
  }
  return accentColor;
}

const bootAppearancePreference = "aether.bootAppearance";

interface BootAppearanceHint {
  theme: ThemeMode;
  accentColor: string;
  desktopIconStyle: DesktopIconStyle;
  desktopIconMode: ThemeMode | "auto";
  locale: Locale;
}

function writeBootAppearanceHint(settings: AppSettings): void {
  if (typeof window === "undefined") return;
  try {
    const payload: BootAppearanceHint = {
      theme: settings.appearance.theme,
      accentColor: settings.appearance.accentColor,
      desktopIconStyle: settings.appearance.desktopIconStyle,
      desktopIconMode: settings.appearance.desktopIconMode,
      locale: settings.locale,
    };
    window.localStorage.setItem(bootAppearancePreference, JSON.stringify(payload));
  } catch {
    // Storage may be unavailable in a restricted WebView.
  }
}

export function resolveBootHintSettings(
  rawJson: string | null,
  base: AppSettings = DEFAULT_SETTINGS,
): AppSettings {
  if (!rawJson) return base;
  try {
    const parsed = JSON.parse(rawJson) as Partial<BootAppearanceHint>;
    const theme: ThemeMode = parsed.theme === "light" ? "light" : parsed.theme === "dark" ? "dark" : base.appearance.theme;
    const locale: Locale =
      parsed.locale === "en-US" ? "en-US" : parsed.locale === "zh-CN" ? "zh-CN" : base.locale;
    const accentColor =
      typeof parsed.accentColor === "string" && /^#[0-9a-f]{6}$/i.test(parsed.accentColor)
        ? parsed.accentColor
        : base.appearance.accentColor;
    const desktopIconStyle = DESKTOP_ICON_STYLES.includes(parsed.desktopIconStyle as DesktopIconStyle)
      ? (parsed.desktopIconStyle as DesktopIconStyle)
      : base.appearance.desktopIconStyle;
    const desktopIconMode =
      parsed.desktopIconMode === "light" ||
      parsed.desktopIconMode === "dark" ||
      parsed.desktopIconMode === "auto"
        ? parsed.desktopIconMode
        : base.appearance.desktopIconMode;

    const terminal =
      theme === base.appearance.theme
        ? base.terminal
        : resolveTerminalForThemeSwitch(base.terminal, base.appearance.theme, theme);

    return {
      ...base,
      locale,
      appearance: {
        ...base.appearance,
        theme,
        accentColor,
        desktopIconStyle,
        desktopIconMode,
      },
      terminal,
    };
  } catch {
    return base;
  }
}

function readInitialSettings(): AppSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    return resolveBootHintSettings(
      window.localStorage.getItem(bootAppearancePreference),
      DEFAULT_SETTINGS,
    );
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function applySettingsToDom(settings: AppSettings): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const { appearance } = settings;

  root.setAttribute("data-theme", appearance.theme);
  root.setAttribute("lang", settings.locale);
  syncAndroidSystemBars(appearance.theme);
  const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  const icon = desktopIconDataUrl(appearance);
  if (favicon && favicon.getAttribute("href") !== icon) favicon.setAttribute("href", icon);

  root.style.setProperty("--accent", appearance.accentColor);
  root.style.setProperty(
    "--accent-hover",
    `color-mix(in srgb, ${appearance.accentColor} 84%, ${
      appearance.theme === "dark" ? "#ffffff" : "#000000"
    })`,
  );
  root.style.setProperty(
    "--accent-soft",
    hexToRgbaSafe(appearance.accentColor, appearance.theme === "dark" ? 0.16 : 0.11),
  );
  root.style.setProperty(
    "--accent-border",
    hexToRgbaSafe(appearance.accentColor, appearance.theme === "dark" ? 0.36 : 0.3),
  );
  root.style.setProperty("--diy-surface-opacity", String(appearance.surfaceOpacity));

  if (appearance.customCanvasBg) {
    root.style.setProperty("--bg-canvas", appearance.customCanvasBg);
  } else {
    root.style.removeProperty("--bg-canvas");
  }
  writeBootAppearanceHint(settings);
}

interface AppState {
  activeTab: string;
  vaultSection: VaultSection;
  settingsTab: SettingsTab;
  sidebarCollapsed: boolean;
  windowMaximized: boolean;
  settings: AppSettings;
  settingsLoaded: boolean;
  startupRevealed: boolean;
  hostIpsVisible: boolean;
  hostIpOverrides: Record<string, boolean>;
  toasts: ToastItem[];
  sessionPickerOpen: boolean;
  quickConnectOpen: boolean;

  focusVault: (section?: VaultSection) => void;
  focusSessionTab: (sessionId: string) => void;
  setVaultSection: (section: VaultSection) => void;
  openSettingsTab: (tab: SettingsTab) => void;
  setSettingsTab: (tab: SettingsTab) => void;
  toggleSidebar: () => void;
  setWindowMaximized: (maximized: boolean) => void;
  setSessionPickerOpen: (open: boolean) => void;
  setQuickConnectOpen: (open: boolean) => void;
  setStartupRevealed: (revealed: boolean) => void;
  toggleAllHostIps: () => void;
  toggleHostIp: (key: string) => void;
  loadSettings: () => Promise<void>;
  updateSettings: (
    updater: (prev: AppSettings) => AppSettings,
    opts?: UpdateSettingsOptions,
  ) => Promise<void>;
  selectTerminalPreset: (presetId: string) => Promise<void>;
  setTheme: (theme: ThemeMode) => Promise<void>;
  toggleTheme: () => Promise<void>;
  toggleLocale: () => Promise<void>;
  resetSettings: () => Promise<void>;
  pushToast: (kind: ToastItem["kind"], message: string) => void;
  dismissToast: (id: string) => void;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSavePayload: AppSettings | null = null;
let saveQueue: Promise<void> = Promise.resolve();
const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();
const lastPresetByMode: Partial<Record<ThemeMode, string>> = {};

/** Computes synchronized terminal color settings when switching app light/dark polarity. */
export function resolveTerminalForThemeSwitch(
  terminal: AppSettings["terminal"],
  prevTheme: ThemeMode,
  nextTheme: ThemeMode,
  preferredForNextMode?: string,
): AppSettings["terminal"] {
  const prevPreset = getPresetById(terminal.presetId);
  const rememberedNext =
    preferredForNextMode && getPresetById(preferredForNextMode).mode === nextTheme
      ? preferredForNextMode
      : undefined;
  const nextPreset = resolvePresetForTheme(
    prevPreset.id,
    nextTheme,
    rememberedNext,
  );

  // Preserve custom palette ONLY when its background brightness already matches the active UI polarity;
  // otherwise follow the new light/dark theme so dark custom bg never stays stranded in light UI.
  if (terminal.useCustomColors) {
    const customBg = terminal.backgroundColor || nextPreset.theme.background;
    if (isHexDark(customBg) === (nextTheme === "dark")) {
      return {
        ...terminal,
        presetId: nextPreset.id,
      };
    }
  }

  void prevTheme;
  return {
    ...terminal,
    presetId: nextPreset.id,
    useCustomColors: false,
    foregroundColor: nextPreset.theme.foreground,
    backgroundColor: nextPreset.theme.background,
    cursorColor: nextPreset.theme.cursor,
    customPalette: paletteFromPreset(nextPreset),
  };
}

/** Serializes settings writes onto Rust's blocking pool so out-of-order writes can never clobber newer snapshots. */
function enqueueSettingsPersist(
  snapshot: AppSettings,
  onError?: (err: unknown) => void,
): Promise<void> {
  const task = saveQueue.then(async () => {
    await apiBridge.saveSettings(snapshot);
  });
  saveQueue = task.catch((err) => {
    onError?.(err);
  });
  return task;
}

/** Flushes any debounced or in-flight settings persistence before desktop window close. */
export async function flushPendingSettings(): Promise<void> {
  if (!isTauriRuntime()) return;
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (pendingSavePayload) {
    const snapshot = pendingSavePayload;
    pendingSavePayload = null;
    enqueueSettingsPersist(snapshot);
  }
  await saveQueue.catch(() => {});
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", () => {
    void flushPendingSettings();
  });
}

const sidebarPreference = "aether.sidebarCollapsed";

function readSidebarPreference(): boolean {
  try {
    return window.localStorage.getItem(sidebarPreference) === "true";
  } catch {
    return false;
  }
}

export const useAppStore = create<AppState>((set, get) => ({
  activeTab: "vault",
  vaultSection: "hosts",
  settingsTab: "appearance",
  sidebarCollapsed: readSidebarPreference(),
  windowMaximized: false,
  settings: readInitialSettings(),
  settingsLoaded: false,
  startupRevealed: false,
  hostIpsVisible: false,
  hostIpOverrides: {},
  toasts: [],
  sessionPickerOpen: false,
  quickConnectOpen: false,

  focusVault: (section) =>
    set((s) => ({
      activeTab: "vault",
      vaultSection: section ?? s.vaultSection,
    })),

  focusSessionTab: (sessionId) => set({ activeTab: sessionId }),

  setVaultSection: (vaultSection) => set({ activeTab: "vault", vaultSection }),

  openSettingsTab: (settingsTab) =>
    set({
      activeTab: "vault",
      vaultSection: "settings",
      settingsTab: resolveActiveSettingsTab(settingsTab, isTauriRuntime()),
    }),

  setSettingsTab: (settingsTab) =>
    set({ settingsTab: resolveActiveSettingsTab(settingsTab, isTauriRuntime()) }),

  toggleSidebar: () => {
    const sidebarCollapsed = !get().sidebarCollapsed;
    set({ sidebarCollapsed });
    try {
      window.localStorage.setItem(sidebarPreference, String(sidebarCollapsed));
    } catch {
      // Storage may be unavailable in a restricted WebView.
    }
  },
  setSessionPickerOpen: (open) => set({ sessionPickerOpen: open }),
  setWindowMaximized: (windowMaximized) => set({ windowMaximized }),
  setQuickConnectOpen: (open) => set({ quickConnectOpen: open }),
  setStartupRevealed: (startupRevealed) => set({ startupRevealed }),
  toggleAllHostIps: () =>
    set((s) => ({
      hostIpsVisible: !s.hostIpsVisible,
      hostIpOverrides: {},
    })),
  toggleHostIp: (key) =>
    set((s) => {
      if (!key) return s;
      const current = Object.prototype.hasOwnProperty.call(
        s.hostIpOverrides,
        key,
      )
        ? s.hostIpOverrides[key]
        : s.hostIpsVisible;
      return {
        hostIpOverrides: {
          ...s.hostIpOverrides,
          [key]: !current,
        },
      };
    }),

  loadSettings: async () => {
    if (!isTauriRuntime()) {
      applySettingsToDom(get().settings);
      set({ settingsLoaded: true });
      return;
    }
    try {
      const loaded = await apiBridge.getSettings();
      const rawTheme: ThemeMode =
        loaded.appearance?.theme === "light" ? "light" : "dark";
      const rawPreset = getPresetById(
        loaded.terminal?.presetId || DEFAULT_SETTINGS.terminal.presetId,
      );
      const useCustomColors = Boolean(loaded.terminal?.useCustomColors);
      const rawTerminal: AppSettings["terminal"] = {
        ...DEFAULT_SETTINGS.terminal,
        ...loaded.terminal,
        presetId: rawPreset.id,
        ...(useCustomColors
          ? {}
          : {
              foregroundColor: rawPreset.theme.foreground,
              backgroundColor: rawPreset.theme.background,
              cursorColor: rawPreset.theme.cursor,
            }),
        customPalette: useCustomColors
          ? {
              ...paletteFromPreset(rawPreset),
              ...(loaded.terminal?.customPalette ?? {}),
            }
          : paletteFromPreset(rawPreset),
      };
      // Heal persisted settings where terminal preset/polarity diverged from the active UI light/dark theme.
      const syncedTerminal = resolveTerminalForThemeSwitch(
        rawTerminal,
        rawPreset.mode,
        rawTheme,
      );
      const healed =
        syncedTerminal.presetId !== rawTerminal.presetId ||
        syncedTerminal.backgroundColor !== rawTerminal.backgroundColor ||
        syncedTerminal.useCustomColors !== rawTerminal.useCustomColors;

      const merged: AppSettings = {
        ...DEFAULT_SETTINGS,
        ...loaded,
        appearance: { ...DEFAULT_SETTINGS.appearance, ...loaded.appearance, theme: rawTheme },
        terminal: syncedTerminal,
        shortcuts: {
          ...DEFAULT_SETTINGS.shortcuts,
          ...loaded.shortcuts,
          bindings: {
            ...DEFAULT_SETTINGS.shortcuts.bindings,
            ...(loaded.shortcuts?.bindings ?? {}),
          },
        },
      };
      lastPresetByMode[rawTheme] = syncedTerminal.presetId;
      applySettingsToDom(merged);
      set({ settings: merged, settingsLoaded: true });
      if (healed) {
        void enqueueSettingsPersist(merged);
      }
    } catch {
      applySettingsToDom(get().settings);
      set({ settingsLoaded: true });
    }
  },

  updateSettings: async (updater, opts) => {
    const prev = get().settings;
    const next = updater(prev);
    const bgChanged =
      next.appearance.backgroundImagePath !== prev.appearance.backgroundImagePath;
    const waitSave = Boolean(
      next.allowRemoteGeoLookup !== prev.allowRemoteGeoLookup ||
      opts?.waitSaveBeforeCommit || (bgChanged && next.appearance.backgroundImagePath),
    );

    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
      pendingSavePayload = null;
    }

    if (waitSave && isTauriRuntime()) {
      try {
        await enqueueSettingsPersist(next);
      } catch (err) {
        get().pushToast("error", String(err));
        return;
      }
      // Re-apply updater onto latest Zustand state so concurrent edits during disk I/O are never clobbered!
      const latest = get().settings;
      const committed = latest === prev ? next : updater(latest);
      applySettingsToDom(committed);
      set({ settings: committed });
      if (latest !== prev) {
        if (saveTimer) {
          clearTimeout(saveTimer);
          saveTimer = null;
          pendingSavePayload = null;
        }
        void enqueueSettingsPersist(committed, (err) =>
          get().pushToast("error", String(err)),
        );
      }
      return;
    }

    applySettingsToDom(next);
    set({ settings: next });

    if (!isTauriRuntime()) return;
    if (opts?.immediate || bgChanged) {
      try {
        await enqueueSettingsPersist(next);
      } catch (err) {
        get().pushToast("error", String(err));
      }
      return;
    }

    pendingSavePayload = next;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      const payload = pendingSavePayload;
      pendingSavePayload = null;
      if (!payload) return;
      void enqueueSettingsPersist(payload, (err) => {
        get().pushToast("error", String(err));
      });
    }, 180);
  },

  selectTerminalPreset: async (presetId) => {
    const preset = getPresetById(presetId);
    lastPresetByMode[preset.mode] = preset.id;
    await get().updateSettings((prev) => ({
      ...prev,
      appearance: {
        ...prev.appearance,
        theme: preset.mode,
        accentColor: mapAccentForTheme(prev.appearance.accentColor, preset.mode),
      },
      terminal: {
        ...prev.terminal,
        presetId: preset.id,
        useCustomColors: false,
        foregroundColor: preset.theme.foreground,
        backgroundColor: preset.theme.background,
        cursorColor: preset.theme.cursor,
        customPalette: paletteFromPreset(preset),
      },
    }));
  },

  setTheme: async (nextTheme) => {
    await get().updateSettings((prev) => {
      const prevTheme = prev.appearance.theme;
      if (
        prevTheme === nextTheme &&
        getPresetById(prev.terminal.presetId).mode === nextTheme
      ) {
        return prev;
      }
      const prevPreset = getPresetById(prev.terminal.presetId);
      if (prevPreset.mode === prevTheme) {
        lastPresetByMode[prevTheme] = prevPreset.id;
      }
      const nextTerminal = resolveTerminalForThemeSwitch(
        prev.terminal,
        prevTheme,
        nextTheme,
        lastPresetByMode[nextTheme],
      );
      lastPresetByMode[nextTheme] = nextTerminal.presetId;

      return {
        ...prev,
        appearance: {
          ...prev.appearance,
          theme: nextTheme,
          accentColor: mapAccentForTheme(prev.appearance.accentColor, nextTheme),
        },
        terminal: nextTerminal,
      };
    });
  },

  toggleTheme: async () => {
    const current = get().settings.appearance.theme;
    const nextTheme: ThemeMode = current === "dark" ? "light" : "dark";
    await get().setTheme(nextTheme);
  },

  toggleLocale: async () => {
    const nextLocale: Locale =
      get().settings.locale === "zh-CN" ? "en-US" : "zh-CN";
    await get().updateSettings((prev) => ({
      ...prev,
      locale: nextLocale,
    }));
  },

  resetSettings: async () => {
    delete lastPresetByMode.dark;
    delete lastPresetByMode.light;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
      pendingSavePayload = null;
    }
    if (isTauriRuntime()) {
      await saveQueue.catch(() => {});
      const reset = await apiBridge.resetSettings();
      applySettingsToDom(reset);
      set({ settings: reset });
    } else {
      applySettingsToDom(DEFAULT_SETTINGS);
      set({ settings: DEFAULT_SETTINGS });
    }
  },

  pushToast: (kind, message) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, message }] }));
    const timer = setTimeout(() => {
      toastTimers.delete(id);
      get().dismissToast(id);
    }, 3600);
    toastTimers.set(id, timer);
  },

  dismissToast: (id) => {
    const timer = toastTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimers.delete(id);
    }
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
}));
