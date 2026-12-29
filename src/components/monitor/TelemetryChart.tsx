import React, { memo, useId, useMemo, useState } from "react";

interface TelemetryChartProps {
  title: string;
  valueLabel: string;
  subtitle: string;
  data: number[];
  maxValue?: number;
  color: string;
  secondaryData?: number[];
  secondaryColor?: string;
  primaryLabel?: string;
  secondaryLabel?: string;
  timestamps?: number[];
  formatValue?: (value: number) => string;
  height?: number;
}

interface SmoothPathResult {
  line: string;
  area: string;
  pts: { x: number; y: number }[];
}

function buildSmoothPath(
  values: number[],
  width: number,
  height: number,
  maxVal: number,
  padY = 8,
): SmoothPathResult {
  const safeMax = Math.max(maxVal, 1);
  const usableH = height - padY * 2;
  const series =
    values.length === 0
      ? [0, 0]
      : values.length === 1
        ? [values[0], values[0]]
        : values;
  const count = series.length;
  const stepX = width / Math.max(count - 1, 1);

  const pts = series.map((v, i) => {
    const clamped = Math.max(0, Math.min(safeMax, v));
    return {
      x: i * stepX,
      y: padY + usableH * (1 - clamped / safeMax),
    };
  });

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = Math.max(padY, Math.min(height - padY, p1.y + (p2.y - p0.y) / 6));
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = Math.max(padY, Math.min(height - padY, p2.y - (p3.y - p1.y) / 6));

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }

  const last = pts[pts.length - 1];
  const area = `${d} L ${last.x.toFixed(1)} ${height} L 0 ${height} Z`;
  return { line: d, area, pts };
}

export const TelemetryChart: React.FC<TelemetryChartProps> = memo(
  ({
    title,
    valueLabel,
    subtitle,
    data,
    maxValue = 100,
    color,
    secondaryData,
    secondaryColor,
    primaryLabel,
    secondaryLabel,
    timestamps,
    formatValue,
    height = 112,
  }) => {
    const gradId = useId();
    const secGradId = useId();
    const vbWidth = 360;
    const [hoverIndex, setHoverIndex] = useState<number | null>(null);

    const dynamicMax = useMemo(
      () =>
        maxValue > 0
          ? maxValue
          : Math.max(1024, ...data, ...(secondaryData ?? [])) * 1.15,
      [maxValue, data, secondaryData],
    );

    const primary = useMemo(
      () => buildSmoothPath(data, vbWidth, height, dynamicMax),
      [data, height, dynamicMax],
    );

    const secondary = useMemo(
      () =>
        secondaryData && secondaryColor
          ? buildSmoothPath(secondaryData, vbWidth, height, dynamicMax)
          : null,
      [secondaryData, secondaryColor, height, dynamicMax],
    );

    const fmt = formatValue ?? ((v: number) => `${v.toFixed(1)}%`);
    const scaleLabel =
      maxValue > 0 ? `${Math.round(dynamicMax)}%` : fmt(dynamicMax);

    const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
      if (data.length === 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const idx =
        data.length === 1 ? 0 : Math.round(ratio * (data.length - 1));
      setHoverIndex(idx);
    };

    const activeIdx =
      hoverIndex !== null && hoverIndex < data.length ? hoverIndex : null;
    const dotIdx = activeIdx ?? (data.length > 0 ? primary.pts.length - 1 : null);
    const activePt = dotIdx !== null ? primary.pts[dotIdx] : null;
    const dotLeftPct = activePt ? (activePt.x / vbWidth) * 100 : 100;
    const dotTopPct = activePt ? (activePt.y / height) * 100 : 50;

    const hoverPrimaryVal = activeIdx !== null ? data[activeIdx] : null;
    const hoverSecondaryVal =
      activeIdx !== null && secondaryData && activeIdx < secondaryData.length
        ? secondaryData[activeIdx]
        : null;
    const hoverTime =
      activeIdx !== null && timestamps && activeIdx < timestamps.length
        ? new Date(timestamps[activeIdx]).toLocaleTimeString([], {
            hour12: false,
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })
        : null;

    return (
      <div className="surface-card p-4 flex flex-col gap-3 min-w-0 overflow-hidden">
        <div className="flex items-start justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{
                  background: color,
                  boxShadow: `0 0 10px ${color}`,
                }}
              />
              <span
                className="text-[12.5px] font-semibold truncate"
                style={{ color: "var(--text-secondary)" }}
              >
                {title}
              </span>
            </div>
            <div
              className="text-[11px] font-mono truncate mt-0.5"
              style={{ color: "var(--text-muted)" }}
            >
              {subtitle}
            </div>
          </div>

          <span
            className="text-[20px] font-semibold font-mono tracking-tight shrink-0"
            style={{ color: "var(--text-primary)" }}
          >
            {valueLabel}
          </span>
        </div>

        <div
          className="relative w-full overflow-hidden rounded-[12px] cursor-crosshair select-none"
          style={{ height }}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIndex(null)}
        >
          {/* Y-Axis Scale Reference Label */}
          <span
            className="absolute top-1 left-1.5 z-10 text-[9.5px] font-mono pointer-events-none px-1 rounded"
            style={{
              color: "var(--text-muted)",
              background: "color-mix(in srgb, var(--bg-surface) 70%, transparent)",
            }}
          >
            {scaleLabel}
          </span>

          <svg
            viewBox={`0 0 ${vbWidth} ${height}`}
            preserveAspectRatio="none"
            className="w-full h-full block"
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity="0.34" />
                <stop offset="100%" stopColor={color} stopOpacity="0.02" />
              </linearGradient>
              {secondaryColor && (
                <linearGradient id={secGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={secondaryColor} stopOpacity="0.26" />
                  <stop offset="100%" stopColor={secondaryColor} stopOpacity="0.02" />
                </linearGradient>
              )}
            </defs>

            {/* Subtle horizontal grid hairlines */}
            {[0.25, 0.5, 0.75].map((ratio) => (
              <line
                key={ratio}
                x1={0}
                x2={vbWidth}
                y1={height * ratio}
                y2={height * ratio}
                stroke="currentColor"
                strokeOpacity="0.08"
                strokeDasharray="3 4"
              />
            ))}

            {secondary && secondaryColor && (
              <>
                <path d={secondary.area} fill={`url(#${secGradId})`} />
                <path
                  d={secondary.line}
                  fill="none"
                  stroke={secondaryColor}
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              </>
            )}

            <path d={primary.area} fill={`url(#${gradId})`} />
            <path
              d={primary.line}
              fill="none"
              stroke={color}
              strokeWidth="2.2"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>

          {/* Vertical Hover Crosshair */}
          {activeIdx !== null && (
            <div
              className="absolute top-0 bottom-0 w-px pointer-events-none"
              style={{
                left: `${dotLeftPct}%`,
                background: "var(--border-strong)",
              }}
            />
          )}

          {/* Crisp Circular HTML Indicator Dot (immune to SVG aspect-ratio oval stretch!) */}
          {data.length > 0 && activePt && (
            <span
              className="absolute w-2.5 h-2.5 rounded-full pointer-events-none"
              style={{
                left: `${dotLeftPct}%`,
                top: `${dotTopPct}%`,
                transform: "translate(-50%, -50%)",
                background: color,
                border: "1.5px solid #ffffff",
                boxShadow: `0 0 8px ${color}`,
              }}
            />
          )}

          {/* Interactive Hover Value Tooltip */}
          {activeIdx !== null && hoverPrimaryVal !== null && (
            <div
              className="absolute top-1.5 z-20 px-2 py-1 rounded-lg text-[10.5px] font-mono pointer-events-none shadow-md"
              style={{
                left: dotLeftPct > 62 ? undefined : `${Math.min(dotLeftPct + 3, 62)}%`,
                right: dotLeftPct > 62 ? `${Math.max(100 - dotLeftPct + 3, 2)}%` : undefined,
                background: "var(--bg-elevated)",
                border: "1px solid var(--border-default)",
                color: "var(--text-primary)",
              }}
            >
              <div className="flex items-center gap-1.5 whitespace-nowrap">
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ background: color }}
                />
                <span>
                  {primaryLabel ? `${primaryLabel} ` : ""}
                  {fmt(hoverPrimaryVal)}
                </span>
              </div>
              {hoverSecondaryVal !== null && secondaryColor && (
                <div className="flex items-center gap-1.5 whitespace-nowrap mt-0.5">
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ background: secondaryColor }}
                  />
                  <span>
                    {secondaryLabel ? `${secondaryLabel} ` : ""}
                    {fmt(hoverSecondaryVal)}
                  </span>
                </div>
              )}
              {hoverTime && (
                <div
                  className="text-[9.5px] mt-0.5"
                  style={{ color: "var(--text-muted)" }}
                >
                  {hoverTime}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  },
);
