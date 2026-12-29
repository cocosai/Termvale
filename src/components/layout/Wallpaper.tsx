import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { resolveAssetUrl } from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import {
  buildWallpaperLayerStyle,
  wallpaperLayout,
  type WallpaperLayerMode,
} from "../../themes/wallpaper";
import type { AppearanceSettings } from "../../types/api";

type ImageInfo = { url: string; width: number; height: number };
type WallpaperState = {
  aspectRatio: number;
  failed: boolean;
  url: string | null;
  appearance?: AppearanceSettings;
  layout?: ReturnType<typeof wallpaperLayout>;
  geometry?: { frame: { width: number; height: number }; image: ImageInfo };
  style?: CSSProperties;
};

const WallpaperContext = createContext<WallpaperState>({
  aspectRatio: 16 / 9,
  failed: false,
  url: null,
});

export function useWallpaper() {
  return useContext(WallpaperContext);
}

export function WallpaperLayer({ fit = "window" }: { fit?: WallpaperLayerMode }) {
  const { url, geometry, appearance, style: windowStyle } = useWallpaper();
  const containerRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const hasWindowStyle = Boolean(windowStyle);

  useLayoutEffect(() => {
    if (fit === "window" || !url || !hasWindowStyle) return;
    const node = containerRef.current;
    if (!node) return;
    const sync = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setBox((prev) =>
          Math.abs(prev.width - rect.width) < 0.25 &&
          Math.abs(prev.height - rect.height) < 0.25
            ? prev
            : { width: rect.width, height: rect.height },
        );
      }
    };
    sync();
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) {
        setBox({ width, height });
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [fit, url, hasWindowStyle]);

  const resolvedStyle =
    fit === "window"
      ? windowStyle
      : url && geometry && appearance
        ? buildWallpaperLayerStyle({
            url,
            container: box,
            windowFrame: geometry.frame,
            image: geometry.image,
            appearance,
            mode: fit,
          })
        : undefined;

  if (fit === "window" && !resolvedStyle) return null;
  if (fit !== "window" && !windowStyle) return null;

  return (
    <div ref={containerRef} className="aether-diy-backdrop" aria-hidden="true">
      {resolvedStyle && <div className="absolute" style={resolvedStyle} />}
    </div>
  );
}

export function WallpaperWindow({ children }: { children: ReactNode }) {
  const appearance = useAppStore((s) => s.settings.appearance);
  const url = resolveAssetUrl(appearance.backgroundImagePath);
  const root = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const [image, setImage] = useState<ImageInfo | null>(null);

  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const sync = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setFrame((prev) =>
          Math.abs(prev.width - rect.width) < 0.25 &&
          Math.abs(prev.height - rect.height) < 0.25
            ? prev
            : { width: rect.width, height: rect.height },
        );
      }
    };
    sync();
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) {
        setFrame({ width, height });
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!url) {
      setImage(null);
      return;
    }
    const source = new Image();
    source.onload = source.onerror = () => {
      setImage({ url, width: source.naturalWidth, height: source.naturalHeight });
    };
    source.src = url;
    return () => {
      source.onload = source.onerror = null;
    };
  }, [url]);

  const state: WallpaperState = {
    aspectRatio: frame.width > 0 && frame.height > 0 ? frame.width / frame.height : 16 / 9,
    failed: Boolean(url) && image?.url === url && !image.width,
    url,
    appearance,
  };
  if (url && image?.url === url && image.width && image.height && frame.width > 0 && frame.height > 0) {
    const layout = wallpaperLayout(frame, image, appearance);
    state.layout = layout;
    state.geometry = { frame, image };
    state.style = buildWallpaperLayerStyle({
      url,
      container: frame,
      windowFrame: frame,
      image,
      appearance,
      mode: "window",
    });
  }
  return (
    <div ref={root} className="aether-window">
      <WallpaperContext.Provider value={state}>
        <WallpaperLayer />
        {children}
      </WallpaperContext.Provider>
    </div>
  );
}
