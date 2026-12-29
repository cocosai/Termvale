import React, { useEffect, useRef, useState } from "react";

interface MarqueeTextProps {
  text: string;
  className?: string;
  style?: React.CSSProperties;
  /** Pixels per second scrolling velocity when overflowing */
  speedPxPerSec?: number;
  /**
   * "always": glides continuously when overflowing (e.g. top status banner).
   * "hover": displays clean truncated prefix at rest and glides smoothly on hover/group-hover.
   */
  trigger?: "always" | "hover";
}

// Single shared ResizeObserver across the entire app (avoids 100+ individual observers on 50+ host lists).
const observedCallbacks = new WeakMap<Element, () => void>();
let sharedObserver: ResizeObserver | null = null;

function getSharedObserver(): ResizeObserver | null {
  if (typeof ResizeObserver === "undefined") return null;
  if (!sharedObserver) {
    sharedObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        observedCallbacks.get(entry.target)?.();
      }
    });
  }
  return sharedObserver;
}

/**
 * Automatically detects horizontal text overflow via a shared singleton ResizeObserver:
 * - Fits cleanly -> renders statically with zero animation overhead.
 * - Overflows -> applies soft right fade mask and smoothly glides back and forth.
 */
export const MarqueeText: React.FC<MarqueeTextProps> = React.memo(
  ({ text, className = "", style, speedPxPerSec = 34, trigger = "always" }) => {
    const outerRef = useRef<HTMLDivElement | null>(null);
    const innerRef = useRef<HTMLSpanElement | null>(null);
    const [overflowPx, setOverflowPx] = useState(0);

    useEffect(() => {
      const outer = outerRef.current;
      const inner = innerRef.current;
      if (!outer || !inner) return;

      const measure = () => {
        const diff = Math.ceil(inner.scrollWidth - outer.clientWidth);
        const next = diff > 2 ? diff : 0;
        setOverflowPx((prev) => (prev === next ? prev : next));
      };

      measure();
      const ro = getSharedObserver();
      if (ro) {
        observedCallbacks.set(outer, measure);
        ro.observe(outer);
      }
      return () => {
        if (ro) {
          observedCallbacks.delete(outer);
          ro.unobserve(outer);
        }
      };
    }, [text]);

    const isScrolling = overflowPx > 0;
    const durationSec = isScrolling
      ? Math.max(6, (overflowPx / speedPxPerSec) * 2 + 4.5)
      : 0;

    return (
      <div
        ref={outerRef}
        title={text}
        className={`aether-marquee relative overflow-hidden whitespace-nowrap ${
          isScrolling ? "aether-marquee-active" : ""
        } ${trigger === "hover" ? "aether-marquee-hover" : ""} ${className}`}
        style={style}
      >
        <span
          ref={innerRef}
          className="aether-marquee-track inline-block whitespace-nowrap"
          style={
            isScrolling
              ? ({
                  "--marquee-shift": `-${overflowPx + 8}px`,
                  "--marquee-duration": `${durationSec.toFixed(2)}s`,
                } as React.CSSProperties)
              : undefined
          }
        >
          {text}
        </span>
      </div>
    );
  },
);

MarqueeText.displayName = "MarqueeText";
