import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isMobilePlatform } from "../../services/bridge";

interface LensSpec {
  width: number;
  height: number;
  radius: number;
  bezel: number;
  maxDispPx: number;
}

/**
 * Generates an RGBA normal-displacement map for a continuous Apple-style convex
 * squircle glass meniscus using Snell's Law (n1 = 1.0, n2 = 1.52 crown glass).
 *
 * Designed for `<filter filterUnits="objectBoundingBox" primitiveUnits="objectBoundingBox">`:
 * - Center plateau (`|d| >= bezel`): exact neutral (R=128, G=128) -> zero distortion,
 *   zero chromatic aberration, razor-sharp readability for icons & text.
 * - Outer curved meniscus (`-bezel < d <= 0`): convex squircle curvature bends rays
 *   inward along the boundary normal, visually magnifying & wrapping underlying UI
 *   around the rounded perimeter like physical iOS 26 / macOS Tahoe Liquid Glass.
 * - X and Y channels are compensated by aspect ratio so a single `scale` produces
 *   isotropic pixel displacement on both wide docks and tall sidebars.
 */
function buildSnellMeniscusMap(spec: LensSpec): {
  dataUrl: string;
  scale: number;
} {
  const { width, height, radius, bezel, maxDispPx } = spec;
  const minDim = Math.min(width, height);
  // In objectBoundingBox units: deltaPx = scale * axisLen * (channel/255 - 0.5)
  const scale = (2 * maxDispPx) / minDim;

  if (typeof document === "undefined") {
    return { dataUrl: "", scale };
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return { dataUrl: "", scale };
  }

  const img = ctx.createImageData(width, height);
  const data = img.data;

  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const bx = Math.max(0, halfW - radius);
  const by = Math.max(0, halfH - radius);

  // Aspect-ratio compensation so X and Y displace by identical CSS pixels
  const compX = minDim / width;
  const compY = minDim / height;

  const sdf = (px: number, py: number): number => {
    const qx = Math.abs(px) - bx;
    const qy = Math.abs(py) - by;
    return (
      Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
      Math.min(Math.max(qx, qy), 0) -
      radius
    );
  };

  // Precompute normalized Snell refraction profile across u in [0, 1]
  // u = 0 at outer glass rim, u = 1 at flat interior plateau
  const ior = 1.52;
  const snellMag = (u: number): number => {
    if (u >= 1) return 0;
    const uc = Math.max(u, 0.04);
    const inv = 1 - uc;
    // Convex squircle height profile: h(u) = (1 - (1 - u)^4)^(1/4)
    const h = Math.pow(1 - Math.pow(inv, 4), 0.25);
    const slope = Math.pow(inv, 3) / Math.max(Math.pow(h, 3), 0.08);
    const thetaI = Math.atan(slope * 1.25);
    const sinT = Math.min(Math.sin(thetaI) / ior, 0.99);
    const thetaT = Math.asin(sinT);
    return Math.tan(thetaI - thetaT);
  };

  const peakSnell = Math.max(snellMag(0), 0.001);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = x + 0.5 - halfW;
      const py = y + 0.5 - halfH;
      const d = sdf(px, py);

      let dx = 0;
      let dy = 0;

      if (d <= 0 && d > -bezel) {
        const u = Math.abs(d) / bezel;
        const strength = Math.min(1, snellMag(u) / peakSnell);

        const eps = 0.75;
        let nx = sdf(px + eps, py) - sdf(px - eps, py);
        let ny = sdf(px, py + eps) - sdf(px, py - eps);
        const len = Math.hypot(nx, ny) || 1;
        nx /= len;
        ny /= len;

        // Convex lens pulls interior pixels outward toward the curved rim
        // (always sampling inward so filter edges never produce black clamp seams)
        dx = -nx * strength * compX;
        dy = -ny * strength * compY;
      }

      const idx = (y * width + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(128 + dx * 127)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + dy * 127)));
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return {
    dataUrl: canvas.toDataURL("image/png"),
    scale,
  };
}

interface FilterDefProps {
  id: string;
  mapUrl: string;
  scale: number;
  dispersion?: number;
  blurStdDev: string;
  saturate: number;
}

const LiquidFilterDef: React.FC<FilterDefProps> = ({
  id,
  mapUrl,
  scale,
  dispersion = 0,
  blurStdDev,
  saturate,
}) => {
  const imgRef = useRef<SVGFEImageElement | null>(null);

  useLayoutEffect(() => {
    const el = imgRef.current;
    if (!el || !mapUrl) return;
    el.setAttribute("href", mapUrl);
    el.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", mapUrl);
  }, [mapUrl]);

  if (dispersion > 0) {
    const scaleR = (scale * (1 - dispersion)).toFixed(4);
    const scaleG = scale.toFixed(4);
    const scaleB = (scale * (1 + dispersion)).toFixed(4);

    return (
      <filter
        id={id}
        filterUnits="objectBoundingBox"
        primitiveUnits="objectBoundingBox"
        x="0%"
        y="0%"
        width="100%"
        height="100%"
        colorInterpolationFilters="sRGB"
      >
        <feGaussianBlur in="SourceGraphic" stdDeviation={blurStdDev} result="frosted" />
        <feImage
          ref={imgRef}
          href={mapUrl}
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          preserveAspectRatio="none"
          result="dispMap"
        />

        {/* Real 3-channel RGB optical dispersion (prism fringe ONLY inside curved bezel) */}
        <feDisplacementMap
          in="frosted"
          in2="dispMap"
          scale={scaleR}
          xChannelSelector="R"
          yChannelSelector="G"
          result="dispR"
        />
        <feColorMatrix
          in="dispR"
          type="matrix"
          values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
          result="onlyR"
        />

        <feDisplacementMap
          in="frosted"
          in2="dispMap"
          scale={scaleG}
          xChannelSelector="R"
          yChannelSelector="G"
          result="dispG"
        />
        <feColorMatrix
          in="dispG"
          type="matrix"
          values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
          result="onlyG"
        />

        <feDisplacementMap
          in="frosted"
          in2="dispMap"
          scale={scaleB}
          xChannelSelector="R"
          yChannelSelector="G"
          result="dispB"
        />
        <feColorMatrix
          in="dispB"
          type="matrix"
          values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
          result="onlyB"
        />

        <feBlend in="onlyR" in2="onlyG" mode="screen" result="rg" />
        <feBlend in="rg" in2="onlyB" mode="screen" result="rgb" />
        <feColorMatrix in="rgb" type="saturate" values={String(saturate)} />
      </filter>
    );
  }

  return (
    <filter
      id={id}
      filterUnits="objectBoundingBox"
      primitiveUnits="objectBoundingBox"
      x="0%"
      y="0%"
      width="100%"
      height="100%"
      colorInterpolationFilters="sRGB"
    >
      <feGaussianBlur in="SourceGraphic" stdDeviation={blurStdDev} result="frosted" />
      <feImage
        ref={imgRef}
        href={mapUrl}
        x="0%"
        y="0%"
        width="100%"
        height="100%"
        preserveAspectRatio="none"
        result="dispMap"
      />
      <feDisplacementMap
        in="frosted"
        in2="dispMap"
        scale={scale.toFixed(4)}
        xChannelSelector="R"
        yChannelSelector="G"
        result="refracted"
      />
      <feColorMatrix in="refracted" type="saturate" values={String(saturate)} />
    </filter>
  );
};

type GeneratedFilters = {
  dock: { dataUrl: string; scale: number };
  sidebar: { dataUrl: string; scale: number };
  popover: { dataUrl: string; scale: number };
};

let cachedFilters: GeneratedFilters | null = null;

function generateAllFilters(): GeneratedFilters {
  if (cachedFilters) return cachedFilters;
  // Half-scale displacement maps are upscaled by the SVG filter.
  cachedFilters = {
    dock: buildSnellMeniscusMap({
      width: 194,
      height: 30,
      radius: 11,
      bezel: 7,
      maxDispPx: 7.5,
    }),
    sidebar: buildSnellMeniscusMap({
      width: 104,
      height: 370,
      radius: 10,
      bezel: 10,
      maxDispPx: 8,
    }),
    popover: buildSnellMeniscusMap({
      width: 90,
      height: 100,
      radius: 7,
      bezel: 7,
      maxDispPx: 5.5,
    }),
  };
  return cachedFilters;
}

/**
 * Self-contained GPU SVG optical refraction filters for Chromium / Edge WebView2.
 * Deferred off initial paint via requestIdleCallback/setTimeout and generated at 0.5x
 * smooth resolution (4x faster startup, cached once per app lifetime).
 */
export const LiquidGlassFilters: React.FC = () => {
  // Android WebView 91 has an unstable implementation of SVG
  // feDisplacementMap/backdrop-filter. The mobile dock has a CSS-only glass
  // fallback, so do not allocate the desktop filter maps on a phone.
  if (isMobilePlatform()) return null;

  const [filters, setFilters] = useState<GeneratedFilters | null>(() => cachedFilters);

  useEffect(() => {
    if (filters) return;
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      setFilters(generateAllFilters());
    };
    const ric = (
      window as unknown as {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      }
    ).requestIdleCallback;
    if (typeof ric === "function") {
      const id = ric(run, { timeout: 120 });
      return () => {
        cancelled = true;
        (
          window as unknown as { cancelIdleCallback?: (i: number) => void }
        ).cancelIdleCallback?.(id);
      };
    }
    const timer = setTimeout(run, 16);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [filters]);

  if (!filters || !filters.dock.dataUrl) return null;

  return (
    <svg
      aria-hidden="true"
      width="1"
      height="1"
      style={{
        position: "fixed",
        left: -9999,
        top: -9999,
        width: 1,
        height: 1,
        opacity: 0,
        pointerEvents: "none",
      }}
    >
      <defs>
        {/* Dock: ~2.8px crystal frost + refined 7% optical prism sheen at curved rim */}
        <LiquidFilterDef
          id="aether-refract-dock"
          mapUrl={filters.dock.dataUrl}
          scale={filters.dock.scale}
          dispersion={0.075}
          blurStdDev="0.0072 0.048"
          saturate={1.7}
        />

        {/* Sidebar: ~11px macOS Tahoe frost + curved meniscus rim */}
        <LiquidFilterDef
          id="aether-refract-sidebar"
          mapUrl={filters.sidebar.dataUrl}
          scale={filters.sidebar.scale}
          dispersion={0.055}
          blurStdDev="0.053 0.015"
          saturate={1.72}
        />

        {/* Dropdown Popover: ~10px crisp frost + subtle optical meniscus rim */}
        <LiquidFilterDef
          id="aether-refract-popover"
          mapUrl={filters.popover.dataUrl}
          scale={filters.popover.scale}
          dispersion={0.05}
          blurStdDev="0.055 0.05"
          saturate={1.72}
        />
      </defs>
    </svg>
  );
};
