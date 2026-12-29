import { useRef, type PointerEvent } from "react";
import {
  Crop, Expand, Grid2X2, Image, ImageOff, Maximize, Move, RotateCcw, Scan, Trash2,
} from "lucide-react";
import { getDictionary } from "../../i18n";
import { dialogBridge } from "../../services/bridge";
import { DEFAULT_SETTINGS, useAppStore } from "../../store/useAppStore";
import { clampOffset, offsetStep, wallpaperLayout, zoomRange } from "../../themes/wallpaper";
import type { AppearanceSettings } from "../../types/api";
import { GlassSlider } from "../common/GlassControls";
import { useWallpaper, WallpaperLayer } from "../layout/Wallpaper";

const modes = [
  { key: "cover", Icon: Crop },
  { key: "contain", Icon: Maximize },
  { key: "tile", Icon: Grid2X2 },
  { key: "stretch", Icon: Expand },
  { key: "center", Icon: Scan },
] as const;

const defaults = DEFAULT_SETTINGS.appearance;
const resetPlacement = {
  backgroundOffsetX: defaults.backgroundOffsetX,
  backgroundOffsetY: defaults.backgroundOffsetY,
  backgroundZoom: defaults.backgroundZoom,
};

export function WallpaperSettings() {
  const { appearance, locale } = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const { backgroundImagePath: path } = appearance;
  const { aspectRatio, failed, layout, geometry } = useWallpaper();
  const x = layout?.x.offset ?? 0;
  const y = layout?.y.offset ?? 0;
  const limitX = layout?.x.limit ?? 0;
  const limitY = layout?.y.limit ?? 0;
  const movable = limitX > 0 || limitY > 0;
  const controls = [
    { key: "backgroundZoom", label: "bgZoom", ...zoomRange, value: appearance.backgroundZoom },
    { key: "backgroundOffsetX", label: "bgOffsetX", min: -limitX, max: limitX, value: x },
    { key: "backgroundOffsetY", label: "bgOffsetY", min: -limitY, max: limitY, value: y },
    { key: "backgroundOpacity", label: "bgOpacity", min: 0, max: 85, value: Math.round(appearance.backgroundOpacity * 100) },
    { key: "backgroundBlur", label: "bgBlur", min: 0, max: 36, value: appearance.backgroundBlur },
  ] as const;
  const t = getDictionary(locale).settings.appearance;
  const section = useRef<HTMLElement>(null);
  const drag = useRef<{ x: number; y: number; startX: number; startY: number } | null>(null);

  const change = (patch: Partial<AppearanceSettings>) =>
    updateSettings(
      (prev) => ({ ...prev, appearance: { ...prev.appearance, ...patch } }),
      { waitSaveBeforeCommit: Boolean(patch.backgroundImagePath) },
    );

  async function pickImage() {
    const picked = await dialogBridge.pickBackgroundImage();
    if (!picked) return;
    await change({ backgroundImagePath: picked });
    requestAnimationFrame(() => section.current?.scrollIntoView({ block: "nearest" }));
  }

  function adjust(key: typeof controls[number]["key"], value: number) {
    if (key === "backgroundZoom" && geometry) {
      const next = wallpaperLayout(geometry.frame, geometry.image, {
        backgroundMode: appearance.backgroundMode,
        backgroundZoom: value,
        backgroundOffsetX: x,
        backgroundOffsetY: y,
      });
      return change({
        backgroundZoom: value,
        backgroundOffsetX: next.x.offset,
        backgroundOffsetY: next.y.offset,
      });
    }
    return change({ [key]: key === "backgroundOpacity" ? value / 100 : value });
  }

  function startDrag(e: PointerEvent<HTMLDivElement>) {
    if (!movable || e.button !== 0 || !e.isPrimary) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x, y, startX: e.clientX, startY: e.clientY };
  }

  function moveImage(e: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const { width, height } = e.currentTarget.getBoundingClientRect();
    const nextX = clampOffset(start.x + (e.clientX - start.startX) * 100 / width, limitX);
    const nextY = clampOffset(start.y + (e.clientY - start.startY) * 100 / height, limitY);
    if (nextX !== x || nextY !== y) change({ backgroundOffsetX: nextX, backgroundOffsetY: nextY });
  }

  return (
    <section
      ref={section}
      aria-label={t.customBackground}
      className="surface-card scroll-mb-20 md:scroll-mb-5 space-y-4 p-4 @md:p-5"
    >
      <div className="flex items-center gap-2.5">
        <h3 className="shrink-0 text-sm font-semibold">{t.customBackground}</h3>
        <div title={path?.startsWith("data:") ? "Mobile image" : path ?? undefined} className="min-w-0 flex-1 truncate text-xs text-[var(--text-muted)]">
          {path?.startsWith("data:") ? "Mobile image" : path?.split(/[\\/]/).pop()}
        </div>
        <button type="button" className="btn-primary shrink-0 py-1.5 px-3 text-xs" onClick={() => void pickImage()}>
          <Image size={14} />
          {t.pickImage}
        </button>
        {path && (
          <button
            type="button"
            title={t.clearImage}
            aria-label={t.clearImage}
            className="btn-danger size-8 shrink-0 p-0"
            onClick={() => change({ backgroundImagePath: null })}
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
      <div
        role="group"
        aria-label={t.bgLayout}
        className="grid grid-cols-5 gap-0.5 p-1 rounded-lg bg-[var(--bg-input)]"
      >
        {modes.map(({ key, Icon }) => (
          <button
            type="button"
            key={key}
            aria-pressed={appearance.backgroundMode === key}
            onClick={() => change({ backgroundMode: key, ...resetPlacement })}
            className="flex h-13 @lg:h-8 flex-col @lg:flex-row items-center justify-center gap-1 @lg:gap-1.5 rounded-md cursor-pointer text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--text-primary)] aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-[var(--accent-border)]"
          >
            <Icon size={15} className={appearance.backgroundMode === key ? "text-[var(--accent)]" : ""} />
            {t[key]}
          </button>
        ))}
      </div>
      {path && (
        <div className="grid @lg:grid-cols-2 items-center gap-4 @lg:gap-7">
          <div className="min-w-0 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                <Move size={14} />{t.bgPosition}
              </span>
              <button
                type="button"
                title={t.bgReset}
                aria-label={t.bgReset}
                className="btn-ghost size-7 p-0"
                disabled={!appearance.backgroundOffsetX && !appearance.backgroundOffsetY && appearance.backgroundZoom === defaults.backgroundZoom}
                onClick={() => change(resetPlacement)}
              >
                <RotateCcw size={14} />
              </button>
            </div>
            <div
              role="group"
              aria-label={t.bgPosition}
              className={`relative mx-auto w-full overflow-hidden rounded-lg bg-[var(--bg-canvas)] select-none outline-1 outline-[var(--border-default)] ${movable ? "touch-none cursor-grab active:cursor-grabbing" : ""}`}
              style={{
                aspectRatio,
                maxWidth: Math.round(Math.max(152, Math.min(360, 220 * aspectRatio))),
              }}
              onPointerDown={startDrag}
              onPointerMove={moveImage}
              onLostPointerCapture={() => { drag.current = null; }}
            >
              <WallpaperLayer fit="preview" />
              {failed && (
                <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-2 text-center text-xs text-[var(--text-secondary)]">
                  <ImageOff size={18} />
                  {t.bgMissing}
                </div>
              )}
            </div>
          </div>
          <div className="grid gap-1 @2xl:gap-2 min-w-0">
            {controls.map(({ key, label, min, max, value }) => (
              <div key={key}>
                <div className="flex justify-between text-xs text-[var(--text-secondary)]">
                  <span>{t[label]}</span>
                  <span className="font-mono text-[var(--text-primary)]">
                    {min < 0 && value > 0 ? "+" : ""}{value}{key === "backgroundBlur" ? "px" : "%"}
                  </span>
                </div>
                <GlassSlider
                  ariaLabel={t[label]}
                  min={min}
                  max={max}
                  step={min < 0 ? offsetStep : 1}
                  disabled={min === max}
                  value={value}
                  onChange={(next) => adjust(key, next)}
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
