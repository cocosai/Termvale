import { Resvg } from "@resvg/resvg-js";
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import {
  DEFAULT_DARK_ACCENT,
  DEFAULT_LIGHT_ACCENT,
  renderIconArtwork,
} from "../src/themes/desktopIconGeometry.mjs";
import { encodeIconFromSvg, writeBrandAssets } from "./brand-assets.mjs";

const out = new URL("../public/desktop-icons/", import.meta.url);
mkdirSync(out, { recursive: true });

const styles = ["classic", "prism", "pixel", "layers", "mono"];

writeBrandAssets(styles);

for (const tone of ["light", "dark"]) {
  try {
    unlinkSync(new URL(`sunset-${tone}.ico`, out));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

for (const name of styles) {
  for (const tone of ["light", "dark"]) {
    const light = tone === "light";
    const accent = light ? DEFAULT_LIGHT_ACCENT : DEFAULT_DARK_ACCENT;
    const { compositeSvg } = renderIconArtwork(name, light, accent);
    writeFileSync(new URL(`${name}-${tone}.ico`, out), encodeIconFromSvg(compositeSvg));
  }
}

const gradient = (id, ...colors) => `<linearGradient id="${id}" x2="0.3" y2="1">
  ${colors.map((color, i) => `<stop offset="${i / (colors.length - 1)}" stop-color="${color}"/>`).join("")}
</linearGradient>`;

// Paired mountain wallpapers for comparing desktop contrast at the same scale.
for (const tone of ["light", "dark"]) {
  const day = tone === "light";
  const sky = day ? ["#79c8dc", "#dfede2", "#ffcb95"] : ["#101938", "#344977", "#dc7c81"];
  const ridges = day
    ? ["#c59791", "#a39598", "#6b8892", "#376575", "#154b54"]
    : ["#62507a", "#493d66", "#2f3460", "#172548", "#0c142e"];
  let seed = 24;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  const stars = Array.from({ length: 175 }, () =>
    `<circle cx="${random() * 1000}" cy="${random() * 230}" r="${random() * 1.7}" opacity="${random() * 0.8}" fill="white"/>`).join("");
  const mountains = ridges.map((fill, layer) => {
    let path = "M0 460";
    let noise = 0;
    for (let x = 0; x <= 1000; x += 2) {
      noise = noise * .93 + (random() - .5) * 5;
      const high = 226 + layer * 44 - Math.abs(x - 500) * .13;
      const y = high + 32 * Math.sin(x * .008 + layer * 1.8) + 12 * Math.sin(x * .021 + layer) + noise;
      path += `L${x} ${y.toFixed(1)}`;
    }
    return `<path d="${path}L1000 460Z" fill="${fill}"/>`;
  }).join("");
  const wallpaper = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="460">
    <defs>${gradient("sky", ...sky)}</defs>
    <rect width="1000" height="460" fill="url(#sky)"/>${day ? "" : stars}${mountains}</svg>`;
  const png = new Resvg(wallpaper, { font: { loadSystemFonts: false } }).render().asPng();
  writeFileSync(new URL(`desktop-${tone}.png`, out), png);
}
