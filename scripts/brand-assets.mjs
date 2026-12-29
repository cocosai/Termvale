import { Resvg } from "@resvg/resvg-js";
import { mkdirSync, writeFileSync } from "node:fs";
import {
  DEFAULT_DARK_ACCENT,
  DEFAULT_LIGHT_ACCENT,
  renderIconArtwork,
} from "../src/themes/desktopIconGeometry.mjs";

export const brand = {
  name: "Termvale",
  ink: "#141c26",
  accent: DEFAULT_DARK_ACCENT,
  paper: "#f8fafc",
};

// Minimalist geometric Monolith outline + accent cursor matching Termvale's redesigned brand icon.
export const mark = (fgColor = "#f1f5f9", accentColor = brand.accent, corner = 32) =>
  `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><rect x="40" y="40" width="176" height="176" rx="${corner}" stroke="${fgColor}" stroke-width="10"/><path d="M 80 94 L 122 128 L 80 162" stroke="${fgColor}" stroke-width="16"/><rect x="132" y="147" width="44" height="16" rx="4" fill="${accentColor}"/></g>`;

export const svg = (art, size = 256) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 256 256">${art}</svg>`;

export function renderFullSvgPng(fullSvg, size) {
  return new Resvg(fullSvg, {
    fitTo: { mode: "width", value: size },
    font: { loadSystemFonts: false },
  })
    .render()
    .asPng();
}

export function renderPng(art, size) {
  return renderFullSvgPng(svg(art, size), size);
}

export function encodeIconFromSvg(fullSvg) {
  const sizes = [256, 128, 96, 64, 48, 40, 32, 24, 20, 16];
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  const frames = sizes.map((size, index) => {
    const png = renderFullSvgPng(fullSvg, size);
    const entry = 6 + 16 * index;
    header[entry] = header[entry + 1] = size % 256;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
    return png;
  });
  return Buffer.concat([header, ...frames]);
}

export function encodeIcon(art) {
  return encodeIconFromSvg(svg(art));
}

export function writeBrandAssets(styles) {
  const icons = new URL("../src-tauri/icons/", import.meta.url);
  const masks = new URL("../src-tauri/icons/masks/", import.meta.url);
  const publicBrand = new URL("../public/brand/", import.meta.url);
  const proposal = new URL("../output/brand-proposal/", import.meta.url);
  const defaultStyle = "layers";
  const drawComposite = (style, light) =>
    renderIconArtwork(style, light, light ? DEFAULT_LIGHT_ACCENT : DEFAULT_DARK_ACCENT).compositeSvg;

  for (const dir of [icons, masks, publicBrand, proposal]) mkdirSync(dir, { recursive: true });

  const defaultDarkSvg = drawComposite(defaultStyle, false);
  const defaultLightSvg = drawComposite(defaultStyle, true);

  for (const [file, size] of [
    ["32x32.png", 32],
    ["128x128.png", 128],
    ["128x128@2x.png", 256],
    ["icon.png", 256],
  ]) {
    writeFileSync(new URL(file, icons), renderFullSvgPng(defaultDarkSvg, size));
  }
  writeFileSync(new URL("icon.ico", icons), encodeIconFromSvg(defaultDarkSvg));
  writeFileSync(new URL("icon.svg", publicBrand), defaultDarkSvg);
  writeFileSync(new URL("mark.svg", publicBrand), svg(mark()));

  // Keep bundled Android APK launcher icons synchronized with all switchable styles & tones.
  const androidRes = new URL("../src-tauri/gen/android/app/src/main/res/", import.meta.url);
  const densitySizes = [
    ["mdpi", 48],
    ["hdpi", 72],
    ["xhdpi", 96],
    ["xxhdpi", 144],
    ["xxxhdpi", 192],
  ];
  const androidDefaultCache = new Map();
  for (const [density, size] of densitySizes) {
    const dir = new URL(`mipmap-${density}/`, androidRes);
    mkdirSync(dir, { recursive: true });
    const defaultPng = renderFullSvgPng(defaultDarkSvg, size);
    androidDefaultCache.set(density, defaultPng);
    for (const file of ["ic_launcher.png", "ic_launcher_foreground.png", "ic_launcher_round.png"]) {
      writeFileSync(new URL(file, dir), defaultPng);
    }
    for (const style of styles) {
      for (const tone of ["dark", "light"]) {
        const iconPng =
          style === defaultStyle && tone === "dark"
            ? androidDefaultCache.get(density)
            : renderFullSvgPng(drawComposite(style, tone === "light"), size);
        writeFileSync(new URL(`ic_launcher_${style}_${tone}.png`, dir), iconPng);
      }
    }
  }

  // Export clean neutral base + white alpha mask `.ico` pairs so Rust can tint any runtime accent color.
  for (const style of styles) {
    for (const tone of ["dark", "light"]) {
      const light = tone === "light";
      const { baseSvg, maskSvg } = renderIconArtwork(
        style,
        light,
        light ? DEFAULT_LIGHT_ACCENT : DEFAULT_DARK_ACCENT,
      );
      if (!maskSvg) continue;
      writeFileSync(new URL(`${style}-${tone}-base.ico`, masks), encodeIconFromSvg(baseSvg));
      writeFileSync(new URL(`${style}-${tone}-mask.ico`, masks), encodeIconFromSvg(maskSvg));
    }
  }

  const label = (x, y, text, color = "#94a3b8", size = 16) =>
    `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-family="Segoe UI, sans-serif">${text}</text>`;
  const applicationLight = renderFullSvgPng(defaultLightSvg, 256).toString("base64");
  const applicationDark = renderFullSvgPng(defaultDarkSvg, 256).toString("base64");
  const styleTiles = styles
    .map((name, i) => {
      const x = 88 + i * 254;
      const dark = renderFullSvgPng(drawComposite(name, false), 256).toString("base64");
      const light = renderFullSvgPng(drawComposite(name, true), 256).toString("base64");
      return `<image x="${x}" y="666" width="146" height="146" href="data:image/png;base64,${dark}"/><image x="${x}" y="812" width="103" height="103" href="data:image/png;base64,${light}"/>${label(x + 6, 958, name[0].toUpperCase() + name.slice(1), "#cbd5e1", 17)}`;
    })
    .join("");
  const board = `<svg xmlns="http://www.w3.org/2000/svg" width="1680" height="1040" viewBox="0 0 1680 1040">
    <rect width="1680" height="1040" fill="#0d1117"/>
    ${label(64, 59, "TERMVALE / IDENTITY", "#cbd5e1", 16)}${label(1332, 59, "SSH + SFTP", "#818cf8", 16)}
    <rect x="48" y="94" width="978" height="492" rx="12" fill="#151a22"/>
    <g transform="translate(102 161) scale(1.17)">${mark()}</g>
    ${label(138, 488, "Termvale", "#f8fafc", 74)}
    ${label(140, 536, "SSH &amp; SFTP", "#94a3b8", 22)}
    <rect x="1046" y="94" width="586" height="236" rx="12" fill="#eef2f6"/>
    <image x="1080" y="112" width="194" height="194" href="data:image/png;base64,${applicationLight}"/>
    ${label(1300, 206, "Termvale", "#141c26", 36)}${label(1302, 242, "LIGHT", "#475569", 14)}
    <rect x="1046" y="350" width="586" height="236" rx="12" fill="#11161d"/>
    <image x="1080" y="368" width="194" height="194" href="data:image/png;base64,${applicationDark}"/>
    ${label(1300, 462, "Termvale", "#f8fafc", 36)}${label(1302, 498, "DARK", "#94a3b8", 14)}
    ${label(64, 632, "DESKTOP ICONS / LIGHT + DARK", "#cbd5e1", 16)}
    ${styleTiles}
    <path d="M48 996h1584" stroke="#27303c"/>${label(64, 1024, "Architectural Monolith. Five styles. Accent-adaptive across UI & desktop.", "#94a3b8", 14)}
  </svg>`;
  writeFileSync(new URL("termvale-board.svg", proposal), board);
}
