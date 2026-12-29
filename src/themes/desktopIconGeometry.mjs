export const CURATED_ACCENTS = [
  { id: "indigo", name: "Indigo", dark: "#6c72ff", light: "#4f46e5" },
  { id: "sky", name: "Glacier", dark: "#38bdf8", light: "#0284c7" },
  { id: "emerald", name: "Emerald", dark: "#34d399", light: "#059669" },
  { id: "violet", name: "Amethyst", dark: "#a78bfa", light: "#7c3aed" },
  { id: "amber", name: "Amber", dark: "#fbbf24", light: "#d97706" },
  { id: "rose", name: "Crimson", dark: "#fb7185", light: "#e11d48" },
];

export const DEFAULT_DARK_ACCENT = "#6c72ff";
export const DEFAULT_LIGHT_ACCENT = "#4f46e5";

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Strictly normalizes a hex color into lowercase `#rrggbb` or returns fallback. */
export function normalizeHexColor(value, fallback = DEFAULT_DARK_ACCENT) {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  const match = HEX_RE.exec(trimmed);
  if (!match) return fallback;
  const raw = match[1].toLowerCase();
  if (raw.length === 3) {
    return `#${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`;
  }
  return `#${raw}`;
}

export function parseRgb(hex) {
  const clean = normalizeHexColor(hex).slice(1);
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance([r, g, b]) {
  const linear = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(lumA, lumB) {
  const hi = Math.max(lumA, lumB);
  const lo = Math.min(lumA, lumB);
  return (hi + 0.05) / (lo + 0.05);
}

function mixRgb([r1, g1, b1], [r2, g2, b2], weightB) {
  const t = Math.max(0, Math.min(1, weightB));
  const r = Math.round(r1 * (1 - t) + r2 * t);
  const g = Math.round(g1 * (1 - t) + g2 * t);
  const b = Math.round(b1 * (1 - t) + b2 * t);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

/**
 * Resolves a readable accent hex tailored for the target icon tone (`light` vs `dark`),
 * symmetrically mapping curated pairs and clamping extreme low-contrast custom colors.
 */
export function resolveAccentForIconTone(accentColor, light) {
  const normalized = normalizeHexColor(
    accentColor,
    light ? DEFAULT_LIGHT_ACCENT : DEFAULT_DARK_ACCENT,
  );
  const match = CURATED_ACCENTS.find(
    (c) => c.dark.toLowerCase() === normalized || c.light.toLowerCase() === normalized,
  );
  if (match) {
    return light ? match.light : match.dark;
  }

  const rgb = parseRgb(normalized);
  const bgLum = light ? 0.96 : 0.012;
  if (contrastRatio(relativeLuminance(rgb), bgLum) >= 2.6) {
    return normalized;
  }

  const target = light ? [24, 34, 48] : [232, 240, 248];
  for (let step = 1; step <= 10; step += 1) {
    const candidate = mixRgb(rgb, target, step * 0.1);
    if (contrastRatio(relativeLuminance(parseRgb(candidate)), bgLum) >= 2.6) {
      return candidate;
    }
  }
  return light ? DEFAULT_LIGHT_ACCENT : DEFAULT_DARK_ACCENT;
}

/**
 * Renders both the pure-neutral base layer, optional white alpha mask layer (for native
 * compositor tinting in Rust), and final accent-composited SVG string (`256x256` viewBox).
 */
export function renderIconArtwork(style, light, accentColor) {
  const resolvedStyle =
    style === "classic" || style === "prism" || style === "pixel" || style === "layers" || style === "mono"
      ? style
      : "layers";
  const accent = resolveAccentForIconTone(accentColor, light);
  const p = `ic-${resolvedStyle}-${light ? "l" : "d"}`;

  const slateTop = light ? "#ffffff" : "#1d232c";
  const slateBot = light ? "#eef2f6" : "#12161d";
  const slateBorder = light ? "#cbd4e0" : "#303a47";
  const innerRim = light ? "#ffffff" : "#2b3542";
  const fgInk = light ? "#141c26" : "#f1f5f9";

  const wrap = (inner) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">${inner}</svg>`;

  if (resolvedStyle === "classic") {
    const shellTop = light ? "#e9eff6" : "#222933";
    const shellBot = light ? "#d9e2ec" : "#181d25";
    const screenTop = light ? "#ffffff" : "#12161e";
    const screenBot = light ? "#f5f8fb" : "#0b0e14";
    const baseInnerBorder = light ? "#c4cedc" : "#2f3947";
    const innerOp = light ? "0.22" : "0.26";

    const baseInner = `
      <defs>
        <linearGradient id="${p}-sh" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${shellTop}"/><stop offset="100%" stop-color="${shellBot}"/></linearGradient>
        <linearGradient id="${p}-sc" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${screenTop}"/><stop offset="100%" stop-color="${screenBot}"/></linearGradient>
      </defs>
      <rect x="20" y="20" width="216" height="216" rx="50" fill="url(#${p}-sh)" stroke="${slateBorder}" stroke-width="3"/>
      <rect x="34" y="34" width="188" height="188" rx="37" fill="url(#${p}-sc)" stroke="${baseInnerBorder}" stroke-width="2.5"/>
      <path d="M 74 90 L 120 128 L 74 166" fill="none" stroke="${fgInk}" stroke-width="19" stroke-linecap="round" stroke-linejoin="round"/>`;

    const overlayInner = (color) => `
      <rect x="34" y="34" width="188" height="188" rx="37" fill="none" stroke="${color}" stroke-opacity="${innerOp}" stroke-width="2.5"/>
      <rect x="132" y="150" width="50" height="17" rx="4" fill="${color}"/>`;

    return {
      baseSvg: wrap(baseInner),
      maskSvg: wrap(overlayInner("#ffffff")),
      compositeSvg: wrap(baseInner + overlayInner(accent)),
    };
  }

  if (resolvedStyle === "prism") {
    const facetA = light ? "#ffffff" : "#1f2630";
    const facetBaseB = light ? "#eef3f8" : "#12171f";
    const bevelBase = light ? "#d6e0eb" : "#384556";
    const planeOp = light ? "0.10" : "0.15";
    const bevelOp = light ? "0.45" : "0.55";
    const borderOp = light ? "0.34" : "0.42";

    const defs = `<defs><clipPath id="${p}-cl"><rect x="20" y="20" width="216" height="216" rx="50"/></clipPath></defs>`;
    const baseInner = `
      ${defs}
      <g clip-path="url(#${p}-cl)">
        <rect x="20" y="20" width="216" height="216" fill="${facetA}"/>
        <polygon points="20,188 188,20 236,20 236,236 20,236" fill="${facetBaseB}"/>
        <line x1="20" y1="188" x2="188" y2="20" stroke="${bevelBase}" stroke-width="2.5" opacity="0.75"/>
      </g>
      <rect x="20" y="20" width="216" height="216" rx="50" fill="none" stroke="${slateBorder}" stroke-width="3"/>
      <path d="M 74 88 L 122 128 L 74 168" fill="none" stroke="${fgInk}" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>`;

    const overlayInner = (color, includeDefs) => `
      ${includeDefs ? defs : ""}
      <g clip-path="url(#${p}-cl)">
        <polygon points="20,188 188,20 236,20 236,236 20,236" fill="${color}" fill-opacity="${planeOp}"/>
        <line x1="20" y1="188" x2="188" y2="20" stroke="${color}" stroke-opacity="${bevelOp}" stroke-width="2.5"/>
      </g>
      <rect x="20" y="20" width="216" height="216" rx="50" fill="none" stroke="${color}" stroke-opacity="${borderOp}" stroke-width="3"/>
      <rect x="134" y="152" width="52" height="18" rx="4" fill="${color}"/>`;

    return {
      baseSvg: wrap(baseInner),
      maskSvg: wrap(overlayInner("#ffffff", true)),
      compositeSvg: wrap(baseInner + overlayInner(accent, false)),
    };
  }

  if (resolvedStyle === "pixel") {
    const pxBorder = light ? "#bcc7d6" : "#344050";
    const pxBezel = light ? "#e6edf5" : "#222934";
    const pxScreen = light ? "#ffffff" : "#11151c";
    const outerPoly =
      "M 48 16 H 208 V 32 H 224 V 48 H 240 V 208 H 224 V 224 H 208 V 240 H 48 V 224 H 32 V 208 H 16 V 48 H 32 V 32 H 48 Z";
    const innerPoly =
      "M 48 32 H 208 V 48 H 224 V 208 H 208 V 224 H 48 V 208 H 32 V 48 H 48 Z";
    const pxChevron =
      "M 64 80 H 80 V 96 H 96 V 112 H 112 V 144 H 96 V 160 H 80 V 176 H 64 V 160 H 80 V 144 H 96 V 112 H 80 V 96 H 64 Z";

    const baseInner = `
      <g shape-rendering="crispEdges">
        <path d="${outerPoly}" fill="${pxBorder}"/>
        <path d="M 48 24 H 208 V 40 H 224 V 56 H 232 V 200 H 224 V 216 H 208 V 232 H 48 V 216 H 32 V 200 H 24 V 56 H 32 V 40 H 48 Z" fill="${pxBezel}"/>
        <path d="${innerPoly}" fill="${pxScreen}"/>
        <path d="${pxChevron}" fill="${fgInk}"/>
      </g>`;

    const overlayInner = (color) => `
      <g shape-rendering="crispEdges">
        <rect x="192" y="48" width="16" height="16" fill="${color}"/>
        <rect x="128" y="160" width="64" height="16" fill="${color}"/>
      </g>`;

    return {
      baseSvg: wrap(baseInner),
      maskSvg: wrap(overlayInner("#ffffff")),
      compositeSvg: wrap(baseInner + overlayInner(accent)),
    };
  }

  if (resolvedStyle === "layers") {
    const tabBaseFill = light ? "#e1e8f0" : "#1f2732";
    const tabBaseStroke = light ? "#c4d0de" : "#344152";
    const tabFillOp = light ? "0.24" : "0.30";
    const tabStrokeOp = light ? "0.36" : "0.45";

    const defs = `
      <defs>
        <linearGradient id="${p}-lbg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${slateTop}"/><stop offset="100%" stop-color="${slateBot}"/></linearGradient>
        <mask id="${p}-topcut">
          <rect x="0" y="0" width="256" height="256" fill="#ffffff"/>
          <rect x="20.5" y="32.5" width="215" height="205" rx="47.5" fill="#000000"/>
        </mask>
      </defs>`;

    const frontFace = `
      <rect x="22" y="34" width="212" height="202" rx="46" fill="url(#${p}-lbg)" stroke="${slateBorder}" stroke-width="3"/>
      <rect x="25" y="37" width="206" height="196" rx="43" fill="none" stroke="${innerRim}" stroke-width="1.5" opacity="${light ? "0.9" : "0.6"}"/>
      <path d="M 74 96 L 122 135 L 74 174" fill="none" stroke="${fgInk}" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>`;

    const baseInner = `
      ${defs}
      <rect x="52" y="16" width="152" height="58" rx="18" fill="${tabBaseFill}" stroke="${tabBaseStroke}" stroke-width="2.5"/>
      ${frontFace}`;

    const maskInner = `
      ${defs}
      <g mask="url(#${p}-topcut)">
        <rect x="52" y="16" width="152" height="58" rx="18" fill="#ffffff" fill-opacity="${tabFillOp}" stroke="#ffffff" stroke-opacity="${tabStrokeOp}" stroke-width="2.5"/>
      </g>
      <rect x="134" y="158" width="52" height="18" rx="4" fill="#ffffff"/>`;

    const compositeInner = `
      ${defs}
      <rect x="52" y="16" width="152" height="58" rx="18" fill="${tabBaseFill}" stroke="${tabBaseStroke}" stroke-width="2.5"/>
      <rect x="52" y="16" width="152" height="58" rx="18" fill="${accent}" fill-opacity="${tabFillOp}" stroke="${accent}" stroke-opacity="${tabStrokeOp}" stroke-width="2.5"/>
      ${frontFace}
      <rect x="134" y="158" width="52" height="18" rx="4" fill="${accent}"/>`;

    return {
      baseSvg: wrap(baseInner),
      maskSvg: wrap(maskInner),
      compositeSvg: wrap(compositeInner),
    };
  }

  // mono: Pure architectural monochrome ink/paper (deliberately chromatic-neutral)
  const monoBg = light ? "#ffffff" : "#101216";
  const monoBorder = light ? "#c6ced9" : "#2e333c";
  const monoFg = light ? "#111418" : "#f8fafc";
  const monoMuted = light ? "#64748b" : "#94a3b8";
  const monoInner = `
    <rect x="20" y="20" width="216" height="216" rx="50" fill="${monoBg}" stroke="${monoBorder}" stroke-width="3"/>
    <path d="M 74 88 L 122 128 L 74 168" fill="none" stroke="${monoFg}" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="134" y="152" width="52" height="18" rx="4" fill="${monoMuted}"/>`;

  return {
    baseSvg: wrap(monoInner),
    maskSvg: null,
    compositeSvg: wrap(monoInner),
  };
}
