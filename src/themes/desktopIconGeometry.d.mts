import type { DesktopIconStyle, ThemeMode } from "../types/api";

export interface CuratedAccent {
  id: string;
  name: string;
  dark: string;
  light: string;
}

export const CURATED_ACCENTS: CuratedAccent[];
export const DEFAULT_DARK_ACCENT: string;
export const DEFAULT_LIGHT_ACCENT: string;

export function normalizeHexColor(value: string, fallback?: string): string;
export function parseRgb(hex: string): [number, number, number];
export function resolveAccentForIconTone(accentColor: string, light: boolean): string;
export function renderIconArtwork(
  style: DesktopIconStyle | string,
  light: boolean,
  accentColor: string,
): {
  baseSvg: string;
  maskSvg: string | null;
  compositeSvg: string;
};
