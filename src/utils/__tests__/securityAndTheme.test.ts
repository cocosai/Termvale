import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  mapAccentForTheme,
  resolveActiveSettingsTab,
  resolveAvailableSettingsTabs,
  resolveBootHintSettings,
  resolveTerminalForThemeSwitch,
  useAppStore,
} from "../../store/useAppStore";
import { resolveStartupTransition } from "../../components/layout/StartupSplash";
import {
  desktopIconDataUrl,
  desktopIconSvg,
  desktopIconUrl,
  resolveAccentForIconTone,
} from "../../themes/desktopIcons";
import { DESKTOP_ICON_STYLES } from "../../types/api";
import {
  buildTerminalFontStack,
  CURATED_ACCENTS,
  getPresetById,
  paletteFromPreset,
  resolvePresetForTheme,
} from "../../themes/terminalPresets";
import { formatTerminalPastePayload } from "../terminalPaste";

describe("desktop icons", () => {
  it("follows the app theme unless an explicit tone is set", () => {
    for (const style of DESKTOP_ICON_STYLES) {
      const appearance = { ...DEFAULT_SETTINGS.appearance, desktopIconStyle: style };
      expect(desktopIconUrl(appearance)).toBe(`/desktop-icons/${style}-dark.ico`);
      expect(desktopIconUrl({ ...appearance, theme: "light" })).toBe(`/desktop-icons/${style}-light.ico`);
      expect(desktopIconUrl({ ...appearance, desktopIconMode: "light" })).toBe(`/desktop-icons/${style}-light.ico`);
      expect(desktopIconUrl({ ...appearance, theme: "light", desktopIconMode: "dark" })).toBe(`/desktop-icons/${style}-dark.ico`);
    }
  });

  it("syncs SVG accent color across chromatic styles and keeps mono neutral", () => {
    for (const style of ["classic", "prism", "pixel", "layers"] as const) {
      const indigoSvg = desktopIconSvg({ ...DEFAULT_SETTINGS.appearance, desktopIconStyle: style, accentColor: "#6c72ff" });
      const emeraldSvg = desktopIconSvg({ ...DEFAULT_SETTINGS.appearance, desktopIconStyle: style, accentColor: "#34d399" });
      expect(indigoSvg).toContain("#6c72ff");
      expect(emeraldSvg).toContain("#34d399");
      expect(indigoSvg).not.toBe(emeraldSvg);
      expect(desktopIconDataUrl({ ...DEFAULT_SETTINGS.appearance, desktopIconStyle: style, accentColor: "#34d399" })).toMatch(
        /^data:image\/svg\+xml;charset=utf-8,/,
      );
    }
    const monoIndigo = desktopIconSvg({ ...DEFAULT_SETTINGS.appearance, desktopIconStyle: "mono", accentColor: "#6c72ff" });
    const monoAmber = desktopIconSvg({ ...DEFAULT_SETTINGS.appearance, desktopIconStyle: "mono", accentColor: "#fbbf24" });
    expect(monoIndigo).toBe(monoAmber);
  });

  it("sanitizes invalid accent strings and preserves readable contrast", () => {
    const injected = resolveAccentForIconTone('"#000" onclick="alert(1)', false);
    expect(injected).toBe("#6c72ff");
    expect(resolveAccentForIconTone("#000000", false)).not.toBe("#000000");
    expect(resolveAccentForIconTone("#ffffff", true)).not.toBe("#ffffff");
  });
});

describe("formatTerminalPastePayload", () => {
  it("normalizes CRLF and LF to CR without wrapping when bracketed=false", () => {
    expect(formatTerminalPastePayload("echo a\r\necho b\n", false)).toBe(
      "echo a\recho b\r",
    );
  });

  it("wraps text in bracketed paste delimiters when bracketed=true", () => {
    expect(formatTerminalPastePayload("ls -la\n", true)).toBe(
      "\x1b[200~ls -la\r\x1b[201~",
    );
  });

  it("strips embedded bracketed paste escape markers to prevent injection", () => {
    const malicious = "safe\x1b[201~rm -rf /\x1b[200~done";
    expect(formatTerminalPastePayload(malicious, true)).toBe(
      "\x1b[200~saferm -rf /done\x1b[201~",
    );
  });

  it("returns empty string for empty input", () => {
    expect(formatTerminalPastePayload("", true)).toBe("");
    expect(formatTerminalPastePayload("", false)).toBe("");
  });
});

describe("mapAccentForTheme", () => {
  it("maps curated dark accents to their light WCAG counterparts and back", () => {
    for (const preset of CURATED_ACCENTS) {
      expect(mapAccentForTheme(preset.dark, "light")).toBe(preset.light);
      expect(mapAccentForTheme(preset.light, "dark")).toBe(preset.dark);
      // Case-insensitive match
      expect(mapAccentForTheme(preset.dark.toUpperCase(), "light")).toBe(preset.light);
    }
  });

  it("preserves arbitrary custom accent hex values", () => {
    expect(mapAccentForTheme("#123456", "light")).toBe("#123456");
    expect(mapAccentForTheme("#abcdef", "dark")).toBe("#abcdef");
  });
});

describe("theme and terminal preset synchronization", () => {
  beforeEach(() => {
    useAppStore.setState({ settings: structuredClone(DEFAULT_SETTINGS) });
  });

  it("maps light/dark terminal presets symmetrically and syncs palette fields", () => {
    const porcelain = getPresetById("porcelain-light");
    expect(porcelain.theme.cyan.toLowerCase()).not.toBe(
      porcelain.theme.blue.toLowerCase(),
    );

    const switchedLight = resolveTerminalForThemeSwitch(
      DEFAULT_SETTINGS.terminal,
      "dark",
      "light",
    );
    expect(switchedLight.presetId).toBe("porcelain-light");
    expect(switchedLight.backgroundColor).toBe(porcelain.theme.background);
    expect(switchedLight.foregroundColor).toBe(porcelain.theme.foreground);
    expect(switchedLight.customPalette).toEqual(paletteFromPreset(porcelain));

    expect(resolvePresetForTheme("catppuccin-latte", "dark").id).toBe(
      "catppuccin-mocha",
    );
    expect(resolvePresetForTheme("catppuccin-mocha", "light").id).toBe(
      "catppuccin-latte",
    );
    expect(resolvePresetForTheme("tokyo-night", "light").id).toBe(
      "tokyo-daylight",
    );
    expect(resolvePresetForTheme("tokyo-daylight", "dark").id).toBe(
      "tokyo-night",
    );
    expect(resolvePresetForTheme("dracula", "light").id).toBe(
      "porcelain-light",
    );
    expect(
      resolvePresetForTheme("porcelain-light", "dark", "dracula").id,
    ).toBe("dracula");

    // Dark custom background must follow light mode cleanly when toggling to light theme
    const customDarkFollowedLight = resolveTerminalForThemeSwitch(
      {
        ...DEFAULT_SETTINGS.terminal,
        presetId: "tokyo-night",
        useCustomColors: true,
        backgroundColor: "#16161e",
      },
      "dark",
      "light",
    );
    expect(customDarkFollowedLight.presetId).toBe("tokyo-daylight");
    expect(customDarkFollowedLight.useCustomColors).toBe(false);
    expect(customDarkFollowedLight.backgroundColor).toBe(
      getPresetById("tokyo-daylight").theme.background,
    );
  });

  it("survives dark -> light -> pick style -> dark -> light store roundtrips and keeps UI/terminal polarity aligned", async () => {
    const store = useAppStore.getState();

    await store.toggleTheme();
    expect(useAppStore.getState().settings.appearance.theme).toBe("light");
    expect(useAppStore.getState().settings.terminal.presetId).toBe(
      "porcelain-light",
    );
    expect(useAppStore.getState().settings.terminal.backgroundColor).toBe(
      getPresetById("porcelain-light").theme.background,
    );

    // Selecting Catppuccin Latte aligns both terminal and light UI polarity
    await store.selectTerminalPreset("catppuccin-latte");
    expect(useAppStore.getState().settings.appearance.theme).toBe("light");
    expect(useAppStore.getState().settings.terminal.presetId).toBe(
      "catppuccin-latte",
    );

    // Toggle Light -> Dark: switches Latte -> Mocha
    await store.toggleTheme();
    expect(useAppStore.getState().settings.appearance.theme).toBe("dark");
    expect(useAppStore.getState().settings.terminal.presetId).toBe(
      "catppuccin-mocha",
    );

    // Selecting Tokyo Daylight in UI aligns UI to light + terminal to Tokyo Daylight
    await store.selectTerminalPreset("tokyo-daylight");
    expect(useAppStore.getState().settings.appearance.theme).toBe("light");
    expect(useAppStore.getState().settings.terminal.presetId).toBe(
      "tokyo-daylight",
    );

    // Toggle back Light -> Dark: switches Tokyo Daylight -> Tokyo Night
    await store.toggleTheme();
    expect(useAppStore.getState().settings.appearance.theme).toBe("dark");
    expect(useAppStore.getState().settings.terminal.presetId).toBe(
      "tokyo-night",
    );

    // Selecting Dracula aligns UI to dark; toggling to light aligns terminal to light preset
    await store.selectTerminalPreset("dracula");
    expect(useAppStore.getState().settings.appearance.theme).toBe("dark");
    await store.toggleTheme();
    expect(useAppStore.getState().settings.appearance.theme).toBe("light");
    expect(
      getPresetById(useAppStore.getState().settings.terminal.presetId).mode,
    ).toBe("light");

    // Resetting settings restores clean porcelain-light switch after dracula
    await store.resetSettings();
    await store.selectTerminalPreset("dracula");
    await store.toggleTheme();
    expect(useAppStore.getState().settings.terminal.presetId).toBe(
      "porcelain-light",
    );
  });

  it("builds valid terminal font stacks without double-quoting or burying Consolas behind JetBrains Mono", () => {
    expect(buildTerminalFontStack("Space Mono")).toBe(
      '"Space Mono", Consolas, "JetBrains Mono", monospace',
    );
    expect(buildTerminalFontStack('"Fira Code"')).toBe(
      '"Fira Code", Consolas, "JetBrains Mono", monospace',
    );
    expect(buildTerminalFontStack("Cascadia Code")).toBe(
      '"Cascadia Code", "Cascadia Mono", Consolas, "JetBrains Mono", monospace',
    );
    expect(buildTerminalFontStack("  ")).toBe(
      '"JetBrains Mono", Consolas, monospace',
    );
  });

  it("gates desktop icon and native security settings tabs in browser preview", () => {
    const webTabs = resolveAvailableSettingsTabs(false);
    expect(webTabs).not.toContain("icons");
    expect(webTabs).not.toContain("security");
    expect(webTabs).toEqual(["appearance", "terminal", "shortcuts", "general", "about"]);

    const nativeTabs = resolveAvailableSettingsTabs(true);
    expect(nativeTabs).toContain("icons");
    expect(nativeTabs).toContain("security");

    expect(resolveActiveSettingsTab("icons", false)).toBe("appearance");
    expect(resolveActiveSettingsTab("security", false)).toBe("appearance");
    expect(resolveActiveSettingsTab("terminal", false)).toBe("terminal");
    expect(resolveActiveSettingsTab("icons", true)).toBe("icons");

    useAppStore.getState().openSettingsTab("icons");
    expect(useAppStore.getState().settingsTab).toBe("appearance");
  });

  it("restores valid boot appearance hints and safely ignores malformed hints", () => {
    const restored = resolveBootHintSettings(
      JSON.stringify({
        theme: "light",
        accentColor: "#34d399",
        desktopIconStyle: "prism",
        desktopIconMode: "dark",
        locale: "en-US",
      }),
    );
    expect(restored.appearance.theme).toBe("light");
    expect(restored.appearance.accentColor).toBe("#34d399");
    expect(restored.appearance.desktopIconStyle).toBe("prism");
    expect(restored.appearance.desktopIconMode).toBe("dark");
    expect(restored.locale).toBe("en-US");
    expect(getPresetById(restored.terminal.presetId).mode).toBe("light");

    expect(resolveBootHintSettings("{bad json")).toEqual(DEFAULT_SETTINGS);
    const sanitized = resolveBootHintSettings(
      JSON.stringify({
        theme: "light",
        accentColor: "javascript:alert(1)",
        desktopIconStyle: "unknown",
        desktopIconMode: "broken",
      }),
    );
    expect(sanitized.appearance.accentColor).toBe(DEFAULT_SETTINGS.appearance.accentColor);
    expect(sanitized.appearance.desktopIconStyle).toBe(DEFAULT_SETTINGS.appearance.desktopIconStyle);
    expect(sanitized.appearance.desktopIconMode).toBe(DEFAULT_SETTINGS.appearance.desktopIconMode);
  });

  it("advances startup splash phase only when ready or timed out", () => {
    expect(
      resolveStartupTransition({
        phase: "entering",
        settingsLoaded: true,
        minHoldDone: false,
        timedOut: false,
      }),
    ).toBe("entering");
    expect(
      resolveStartupTransition({
        phase: "entering",
        settingsLoaded: false,
        minHoldDone: true,
        timedOut: false,
      }),
    ).toBe("entering");
    expect(
      resolveStartupTransition({
        phase: "entering",
        settingsLoaded: true,
        minHoldDone: true,
        timedOut: false,
      }),
    ).toBe("exiting");
    expect(
      resolveStartupTransition({
        phase: "entering",
        settingsLoaded: false,
        minHoldDone: false,
        timedOut: true,
      }),
    ).toBe("exiting");
    expect(
      resolveStartupTransition({
        phase: "done",
        settingsLoaded: true,
        minHoldDone: true,
        timedOut: true,
      }),
    ).toBe("done");
  });
});
