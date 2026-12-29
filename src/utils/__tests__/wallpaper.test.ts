import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../store/useAppStore";
import { buildWallpaperLayerStyle, wallpaperLayout } from "../../themes/wallpaper";
import type { BackgroundMode } from "../../types/api";

const frame = { width: 1200, height: 800 };
const image = { width: 400, height: 200 };
const defaults = DEFAULT_SETTINGS.appearance;

describe("wallpaper placement", () => {
  it.each<[BackgroundMode, number, number, boolean]>([
    ["cover", 1600, 800, false],
    ["contain", 1200, 600, false],
    ["tile", 400, 200, true],
    ["stretch", 1200, 800, false],
    ["center", 400, 200, false],
  ])("%s sizes an image at the window center", (mode, width, height, repeat) => {
    expect(wallpaperLayout(frame, image, { ...defaults, backgroundMode: mode }))
      .toMatchObject({ width, height, repeat, x: { pixels: 0 }, y: { pixels: 0 } });
  });

  it.each<[BackgroundMode, number]>([
    ["contain", 53],
    ["contain", 100],
    ["center", 100],
    ["stretch", 100],
    ["cover", 60],
  ])("locks both axes for %s at %i%% when the image fits", (mode, zoom) => {
    const locked = { limit: 0, offset: 0, pixels: 0 };
    expect(wallpaperLayout(frame, image, {
      ...defaults, backgroundMode: mode, backgroundZoom: zoom, backgroundOffsetX: -6, backgroundOffsetY: 2,
    })).toMatchObject({ x: locked, y: locked });
  });

  it("allows panning only in the cropped direction and stops at the exact image edge", () => {
    const placement = { ...defaults, backgroundOffsetX: -50, backgroundOffsetY: 50 };
    const landscape = wallpaperLayout(frame, image, placement);
    expect(landscape.x).toEqual({ limit: 16.7, offset: -16.7, pixels: -200 });
    expect(landscape.y.pixels).toBe(0);
    const portrait = wallpaperLayout({ width: 400, height: 100 }, image, placement);
    expect(portrait.x.pixels).toBe(0);
    expect(portrait.y.pixels).toBe(50);
  });

  it("locks the short side and limits the long side after zoom", () => {
    expect(wallpaperLayout(frame, { width: 200, height: 400 }, {
      ...defaults, backgroundMode: "contain", backgroundZoom: 125, backgroundOffsetX: 10, backgroundOffsetY: -20,
    })).toMatchObject({ width: 500, height: 1000, x: { pixels: 0 }, y: { pixels: -100 } });
  });

  it("supports fine offsets and complete travel at high zoom", () => {
    const placement = { ...defaults, backgroundZoom: 300, backgroundOffsetX: 95.1, backgroundOffsetY: -150 };
    const layout = wallpaperLayout(frame, frame, placement);
    expect(layout.x.pixels).toBeCloseTo(1141.2);
    expect(layout.y.pixels).toBe(-800);
    const small = wallpaperLayout(frame, frame, { ...placement, backgroundZoom: 101 });
    expect(small.x).toEqual({ limit: 0.5, offset: 0.5, pixels: 6 });
    expect(small.y).toEqual({ limit: 0.5, offset: -0.5, pixels: -4 });
  });

  it("allows tiled images to move even when smaller than the window", () => {
    expect(wallpaperLayout(frame, image, {
      ...defaults, backgroundMode: "tile", backgroundZoom: 0, backgroundOffsetX: -100, backgroundOffsetY: 100,
    })).toMatchObject({ width: 40, height: 20, x: { pixels: -600 }, y: { pixels: 400 }, repeat: true });
  });

  it("keeps preview sizing, pan offsets, tile scale, and blur proportional to the real window across resolutions", () => {
    const windowFrame = { width: 1280, height: 800 };
    const previewContainer = { width: 320, height: 200 }; // exact 0.25x miniature
    const hiresImage = { width: 3840, height: 2160 };

    // Cover: 1422.22x800 in window -> 355.56x200 in 0.25x preview, 16px blur -> 4px
    const coverWin = buildWallpaperLayerStyle({
      url: "bg.png",
      container: windowFrame,
      windowFrame,
      image: hiresImage,
      appearance: { ...defaults, backgroundMode: "cover", backgroundBlur: 16, backgroundOffsetX: 10 },
      mode: "window",
    });
    const coverPreview = buildWallpaperLayerStyle({
      url: "bg.png",
      container: previewContainer,
      windowFrame,
      image: hiresImage,
      appearance: { ...defaults, backgroundMode: "cover", backgroundBlur: 16, backgroundOffsetX: 10 },
      mode: "preview",
    });
    expect(coverWin?.backgroundSize).toBe("1422.22px 800px");
    expect(coverPreview?.backgroundSize).toBe("355.56px 200px");
    expect(coverPreview?.filter).toBe("blur(4px)");

    // Center: 3840x2160 in window -> 960x540 in 0.25x preview (same cropped fraction)
    const centerPreview = buildWallpaperLayerStyle({
      url: "bg.png",
      container: previewContainer,
      windowFrame,
      image: hiresImage,
      appearance: { ...defaults, backgroundMode: "center", backgroundOffsetX: -20, backgroundBlur: 0 },
      mode: "preview",
    });
    expect(centerPreview?.backgroundSize).toBe("960px 540px");
    expect(centerPreview?.backgroundPosition).toBe("calc(50% + -64px) calc(50% + 0px)");

    // Fit card (e.g. DiyPreviewCard 640x160): cover fits the card directly instead of full window height
    const cardFit = buildWallpaperLayerStyle({
      url: "bg.png",
      container: { width: 640, height: 160 },
      windowFrame,
      image: hiresImage,
      appearance: { ...defaults, backgroundMode: "cover", backgroundBlur: 0 },
      mode: "fit",
    });
    expect(cardFit?.backgroundSize).toBe("640px 360px");

    expect(
      buildWallpaperLayerStyle({
        url: "bg.png",
        container: { width: 0, height: 200 },
        windowFrame,
        image: hiresImage,
        appearance: defaults,
        mode: "preview",
      }),
    ).toBeUndefined();
  });
});
