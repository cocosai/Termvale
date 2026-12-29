import type { AppearanceSettings, ThemeMode } from "../types/api";
import {
  renderIconArtwork,
  resolveAccentForIconTone,
} from "./desktopIconGeometry.mjs";

export function desktopIconTone(appearance: AppearanceSettings): ThemeMode {
  return appearance.desktopIconMode === "auto" ? appearance.theme : appearance.desktopIconMode;
}

/** Static pre-built `.ico` URL used for asset downloads, shortcuts, and path resolution. */
export function desktopIconUrl(appearance: AppearanceSettings): string {
  return `/desktop-icons/${appearance.desktopIconStyle}-${desktopIconTone(appearance)}.ico`;
}

/** Renders the live SVG icon string matching style, resolved tone, and accent color. */
export function desktopIconSvg(appearance: AppearanceSettings): string {
  const tone = desktopIconTone(appearance);
  const light = tone === "light";
  const accent = resolveAccentForIconTone(appearance.accentColor, light);
  return renderIconArtwork(appearance.desktopIconStyle, light, accent).compositeSvg;
}

/** Builds an isolated SVG data URI so in-app logos react immediately to accent and theme changes. */
export function desktopIconDataUrl(appearance: AppearanceSettings): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(desktopIconSvg(appearance))}`;
}

export { resolveAccentForIconTone };
