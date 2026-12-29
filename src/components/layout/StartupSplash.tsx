import React, { useEffect, useState } from "react";
import { getDictionary } from "../../i18n";
import { useAppStore } from "../../store/useAppStore";
import { BrandIcon } from "../common/BrandIcon";

export type StartupPhase = "entering" | "exiting" | "done";

export const STARTUP_MIN_VISIBLE_MS = 1580;
export const STARTUP_REDUCED_MIN_VISIBLE_MS = 180;
export const STARTUP_EXIT_MS = 360;
export const STARTUP_REDUCED_EXIT_MS = 140;
export const STARTUP_MAX_WAIT_MS = 3000;

/** Computes the next splash phase cleanly without getting stuck when settings load. */
export function resolveStartupTransition(args: {
  phase: StartupPhase;
  settingsLoaded: boolean;
  minHoldDone: boolean;
  timedOut: boolean;
}): StartupPhase {
  if (args.phase !== "entering") return args.phase;
  if ((args.settingsLoaded && args.minHoldDone) || args.timedOut) {
    return "exiting";
  }
  return "entering";
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Architectural terminal launch sequence synchronized with saved theme, accent color, and icon style.
 * Starts timing after the first painted animation frames so cold window initialization never swallows the opening beats.
 */
export const StartupSplash: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const settingsLoaded = useAppStore((s) => s.settingsLoaded);
  const setStartupRevealed = useAppStore((s) => s.setStartupRevealed);
  const t = getDictionary(settings.locale);

  const [reducedMotion] = useState(prefersReducedMotion);
  const [phase, setPhase] = useState<StartupPhase>("entering");
  const [paintReady, setPaintReady] = useState(false);
  const [minHoldDone, setMinHoldDone] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  // Anchor the choreography clock to real post-paint composition frames.
  useEffect(() => {
    let raf1 = 0;
    let raf2 = 0;
    if (typeof requestAnimationFrame === "function") {
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setPaintReady(true));
      });
    } else {
      setPaintReady(true);
    }
    const maxTimer = setTimeout(() => setTimedOut(true), STARTUP_MAX_WAIT_MS);
    return () => {
      if (raf1 && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf1);
      if (raf2 && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf2);
      clearTimeout(maxTimer);
    };
  }, []);

  useEffect(() => {
    if (!paintReady) return;
    const minMs = reducedMotion
      ? STARTUP_REDUCED_MIN_VISIBLE_MS
      : STARTUP_MIN_VISIBLE_MS;
    const minTimer = setTimeout(() => setMinHoldDone(true), minMs);
    return () => clearTimeout(minTimer);
  }, [paintReady, reducedMotion]);

  useEffect(() => {
    const next = resolveStartupTransition({
      phase,
      settingsLoaded,
      minHoldDone,
      timedOut,
    });
    if (next !== phase) {
      setPhase(next);
    }
  }, [phase, settingsLoaded, minHoldDone, timedOut]);

  useEffect(() => {
    if (phase !== "exiting") return;
    setStartupRevealed(true);
    const exitMs = reducedMotion ? STARTUP_REDUCED_EXIT_MS : STARTUP_EXIT_MS;
    const timer = setTimeout(() => setPhase("done"), exitMs);
    return () => clearTimeout(timer);
  }, [phase, reducedMotion, setStartupRevealed]);

  // Allow keyboard quick-skip while splash is visible without blocking fast users.
  useEffect(() => {
    if (phase !== "entering") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Enter" || event.key === " ") {
        setMinHoldDone(true);
        if (settingsLoaded) setPhase("exiting");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, settingsLoaded]);

  if (phase === "done") return null;

  const fastForward = () => {
    if (phase !== "entering") return;
    setMinHoldDone(true);
    if (settingsLoaded) setPhase("exiting");
  };

  return (
    <div
      data-startup-splash=""
      data-phase={phase}
      role={phase === "entering" ? "status" : undefined}
      aria-hidden={phase === "exiting" ? true : undefined}
      aria-label={t.app.name}
      onClick={fastForward}
      className="startup-curtain"
    >
      <div className="startup-ambient" aria-hidden="true" />
      <div className="startup-grid" aria-hidden="true" />

      {/* Architectural Viewfinder Focal Stage */}
      <div className="startup-stage relative z-10 flex flex-col items-center text-center px-8 py-7">
        <span className="startup-corner startup-corner-tl" aria-hidden="true" />
        <span className="startup-corner startup-corner-tr" aria-hidden="true" />
        <span className="startup-corner startup-corner-bl" aria-hidden="true" />
        <span className="startup-corner startup-corner-br" aria-hidden="true" />

        {/* Emblem: Vector-traced squircle contour + spring-popping reactive BrandIcon + specular sheen */}
        <div className="relative flex items-center justify-center w-[98px] h-[98px] mb-4">
          <div className="startup-halo" aria-hidden="true" />

          <svg
            viewBox="0 0 100 100"
            className="startup-frame-svg pointer-events-none"
            aria-hidden="true"
          >
            <rect
              x="4"
              y="4"
              width="92"
              height="92"
              rx="22"
              pathLength={100}
              className="startup-frame-stroke"
            />
          </svg>

          <div className="startup-emblem relative overflow-hidden rounded-[18px]">
            <BrandIcon className="size-[72px] pointer-events-none" />
            <span className="startup-sheen" aria-hidden="true" />
          </div>
        </div>

        {/* Tracking-converging Wordmark */}
        <h1 className="startup-wordmark text-[24px] font-semibold text-[var(--text-primary)]">
          {t.app.name}
        </h1>

        {/* Live typed terminal handshake pill */}
        <div className="startup-prompt-pill mt-2.5 inline-flex items-center gap-2 px-3 py-1 rounded-full">
          <span className="startup-status-dot" aria-hidden="true" />
          <span className="startup-typed font-mono text-[11.5px] font-medium">
            ssh --workbench-ready
          </span>
          <span className="startup-cursor" aria-hidden="true" />
        </div>

        <p className="startup-tagline mt-2.5 text-[12px] text-[var(--text-muted)] tracking-[0.02em]">
          {t.app.tagline}
        </p>

        {/* Precision Accent Progress Rail */}
        <div
          className="startup-track mt-5 w-28 h-[3px] rounded-full overflow-hidden"
          aria-hidden="true"
        >
          <div
            className="startup-bar h-full w-full rounded-full"
            data-ready={phase === "exiting" ? "true" : "false"}
          />
        </div>
      </div>
    </div>
  );
};
