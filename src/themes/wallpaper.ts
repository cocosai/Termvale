import type { CSSProperties } from "react";
import type { AppearanceSettings } from "../types/api";

export type Size = { width: number; height: number };
export type WallpaperLayerMode = "window" | "preview" | "fit";
type Placement = Pick<AppearanceSettings,
  "backgroundMode" | "backgroundOffsetX" | "backgroundOffsetY" | "backgroundZoom"
>;

export const zoomRange = { min: 10, max: 300 };
export const offsetStep = 0.1;

export function clampOffset(value: number, limit: number) {
  if (!limit) return 0;
  return Math.max(-limit, Math.min(limit, Number(value.toFixed(1))));
}

function axisPlacement(frame: number, size: number, requested: number, repeat: boolean) {
  const travel = repeat ? frame / 2 : Math.max(0, (size - frame) / 2);
  const limit = Number((travel * 100 / frame).toFixed(1));
  const offset = clampOffset(requested, limit);
  // The last slider step must align the image edge even for fractional percentages.
  const pixels = Math.abs(offset) === limit ? Math.sign(offset) * travel : frame * offset / 100;
  return { limit, offset, pixels };
}

export function wallpaperLayout(frame: Size, image: Size, settings: Placement) {
  const { backgroundMode: mode, backgroundZoom } = settings;
  const zoom = Math.max(zoomRange.min, Math.min(zoomRange.max, backgroundZoom)) / 100;
  const fitX = frame.width / image.width;
  const fitY = frame.height / image.height;
  let scale = 1;
  if (mode === "cover") scale = Math.max(fitX, fitY);
  if (mode === "contain") scale = Math.min(fitX, fitY);
  const width = (mode === "stretch" ? frame.width : image.width * scale) * zoom;
  const height = (mode === "stretch" ? frame.height : image.height * scale) * zoom;
  const repeat = mode === "tile";
  return {
    width,
    height,
    x: axisPlacement(frame.width, width, settings.backgroundOffsetX, repeat),
    y: axisPlacement(frame.height, height, settings.backgroundOffsetY, repeat),
    repeat,
  };
}

export interface WallpaperStyleInput {
  url: string;
  container: Size;
  windowFrame: Size;
  image: Size;
  appearance: Pick<
    AppearanceSettings,
    | "backgroundMode"
    | "backgroundOffsetX"
    | "backgroundOffsetY"
    | "backgroundZoom"
    | "backgroundOpacity"
    | "backgroundBlur"
  >;
  mode?: WallpaperLayerMode;
}

/**
 * Computes consistent background sizing, cropping, pan offsets, and blur for
 * full window backgrounds ("window"), proportional window miniatures ("preview"),
 * and standalone preview cards ("fit").
 */
export function buildWallpaperLayerStyle({
  url,
  container,
  windowFrame,
  image,
  appearance,
  mode = "window",
}: WallpaperStyleInput): CSSProperties | undefined {
  if (
    container.width <= 0 ||
    container.height <= 0 ||
    windowFrame.width <= 0 ||
    windowFrame.height <= 0 ||
    image.width <= 0 ||
    image.height <= 0
  ) {
    return undefined;
  }

  const windowLayout = wallpaperLayout(windowFrame, image, appearance);
  const scaleX = container.width / windowFrame.width;
  const scaleY = container.height / windowFrame.height;

  let width = windowLayout.width;
  let height = windowLayout.height;
  let offsetX = windowLayout.x.pixels;
  let offsetY = windowLayout.y.pixels;
  const repeat = windowLayout.repeat;
  let blur = appearance.backgroundBlur;

  if (mode === "preview") {
    const bgMode = appearance.backgroundMode;
    const uniformScale = bgMode === "cover" ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY);
    const scaleW = bgMode === "stretch" ? scaleX : uniformScale;
    const scaleH = bgMode === "stretch" ? scaleY : uniformScale;
    width = windowLayout.width * scaleW;
    height = windowLayout.height * scaleH;
    offsetX = windowLayout.x.pixels * scaleX;
    offsetY = windowLayout.y.pixels * scaleY;
    blur = appearance.backgroundBlur * Math.min(scaleX, scaleY);
  } else if (mode === "fit") {
    const bgMode = appearance.backgroundMode;
    if (bgMode === "cover" || bgMode === "contain" || bgMode === "stretch") {
      const fitLayout = wallpaperLayout(container, image, appearance);
      width = fitLayout.width;
      height = fitLayout.height;
      offsetX = fitLayout.x.pixels;
      offsetY = fitLayout.y.pixels;
      blur = appearance.backgroundBlur * Math.min(1, Math.min(scaleX, scaleY) * 1.4);
    } else {
      const fixedScale = Math.min(1, Math.min(scaleX, scaleY));
      width = windowLayout.width * fixedScale;
      height = windowLayout.height * fixedScale;
      offsetX = windowLayout.x.pixels * fixedScale;
      offsetY = windowLayout.y.pixels * fixedScale;
      blur = appearance.backgroundBlur * fixedScale;
    }
  }

  const bleed = repeat ? blur * 2 : 0;
  return {
    inset: `${-bleed}px`,
    backgroundImage: `url(${JSON.stringify(url)})`,
    backgroundRepeat: repeat ? "repeat" : "no-repeat",
    // Use physical CSS pixels instead of `cqw` so older Android WebViews size accurately.
    backgroundSize: `${Number(width.toFixed(2))}px ${Number(height.toFixed(2))}px`,
    backgroundPosition: `calc(50% + ${Number(offsetX.toFixed(2))}px) calc(50% + ${Number(offsetY.toFixed(2))}px)`,
    opacity: appearance.backgroundOpacity,
    filter: blur > 0.05 ? `blur(${Number(blur.toFixed(2))}px)` : "none",
  };
}
