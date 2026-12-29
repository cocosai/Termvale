import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { registerEscapeHandler } from "../../utils/overlayStack";

/* ============================================================================
   1. GlassSelect — Portaled Liquid Glass Dropdown (replaces native <select>)
   ============================================================================ */

export interface GlassSelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  fontFamily?: string;
}

interface GlassSelectProps<T extends string = string> {
  value: T;
  options: GlassSelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  className?: string;
  size?: "sm" | "md";
  disabled?: boolean;
  ariaLabel?: string;
}

export function GlassSelect<T extends string = string>({
  value,
  options,
  onChange,
  placeholder,
  className = "",
  size = "md",
  disabled = false,
  ariaLabel,
}: GlassSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    width: number;
    openUp: boolean;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const valueRef = useRef(value);
  valueRef.current = value;
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;

  const selectedOption = options.find((opt) => opt.value === value);

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const opts = optionsRef.current;
    const rect = btn.getBoundingClientRect();
    const estimatedHeight = Math.min(opts.length * 36 + 14, 260);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const openUp = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
    const hasDesc = opts.some((o) => Boolean(o.description));
    const width = Math.max(rect.width, hasDesc ? 228 : 152);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const top = openUp ? Math.max(8, rect.top - 6) : rect.bottom + 6;
    setMenuPos({ top, left, width, openUp });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const idx = Math.max(
      0,
      optionsRef.current.findIndex((o) => o.value === valueRef.current),
    );
    activeIndexRef.current = idx;
    setActiveIndex(idx);
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    if (options.length === 0) {
      setActiveIndex(-1);
    } else if (activeIndexRef.current >= options.length) {
      setActiveIndex(options.length - 1);
    }
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    const unregisterEsc = registerEscapeHandler(() => {
      setOpen(false);
      triggerRef.current?.focus();
    });
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const opts = optionsRef.current;
      if (opts.length === 0) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) => {
          const next = (prev + 1) % opts.length;
          activeIndexRef.current = next;
          return next;
        });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) => {
          const next = (prev - 1 + opts.length) % opts.length;
          activeIndexRef.current = next;
          return next;
        });
      } else if (e.key === "Enter" || e.key === " ") {
        const idx = activeIndexRef.current;
        if (idx >= 0 && idx < opts.length) {
          e.preventDefault();
          onChangeRef.current(opts[idx].value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };
    let rafId: number | null = null;
    const onReposition = (e?: Event) => {
      // Ignore scrolling inside the dropdown menu itself!
      if (e?.target && menuRef.current?.contains(e.target as Node)) return;
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        updatePosition();
      });
    };

    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      unregisterEsc();
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, updatePosition]);

  const padCls = size === "sm" ? "px-3 py-1.5 text-[12px]" : "px-3 py-2 text-[13px]";

  const menu =
    open && menuPos && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            role="listbox"
            className="liquid-popover fixed z-[90] overflow-hidden animate-popover"
            style={{
              left: menuPos.left,
              width: menuPos.width,
              top: menuPos.openUp ? undefined : menuPos.top,
              bottom: menuPos.openUp
                ? window.innerHeight - menuPos.top
                : undefined,
            }}
          >
            <div className="relative z-10 p-1.5 max-h-[260px] overflow-y-auto flex flex-col gap-0.5">
              {options.map((opt, idx) => {
                const selected = opt.value === value;
                const focused = idx === activeIndex;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                    className="w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-[9px] text-left text-[12.5px] transition-colors cursor-pointer"
                    style={{
                      background: selected
                        ? "var(--accent-soft)"
                        : focused
                          ? "var(--bg-surface-hover)"
                          : "transparent",
                      color: selected
                        ? "var(--text-primary)"
                        : "var(--text-secondary)",
                      fontFamily: opt.fontFamily,
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className={`truncate ${selected ? "font-medium" : ""}`}>
                        {opt.label}
                      </div>
                      {opt.description && (
                        <div
                          className="text-[11px] truncate"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {opt.description}
                        </div>
                      )}
                    </div>
                    <span
                      className="shrink-0 w-4 h-4 flex items-center justify-center"
                      style={{ color: "var(--accent)" }}
                    >
                      {selected && <Check size={13.5} strokeWidth={2.5} />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className={`aether-select-trigger inline-flex items-center justify-between gap-2 ${padCls} ${className}`}
        data-open={open ? "true" : "false"}
      >
        <span
          className="truncate"
          style={{
            color: selectedOption ? "var(--text-primary)" : "var(--text-muted)",
            fontFamily: selectedOption?.fontFamily,
          }}
        >
          {selectedOption?.label ?? placeholder ?? ""}
        </span>
        <ChevronDown
          size={14}
          strokeWidth={1.85}
          className={`shrink-0 transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
          style={{ color: "var(--text-muted)" }}
        />
      </button>
      {menu}
    </>
  );
}

/* ============================================================================
   2. GlassCheckbox — Bespoke Continuous Squircle Checkbox
   ============================================================================ */

interface GlassCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: React.ReactNode;
  className?: string;
  disabled?: boolean;
}

export const GlassCheckbox: React.FC<GlassCheckboxProps> = ({
  checked,
  onChange,
  label,
  className = "",
  disabled = false,
}) => {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={`inline-flex items-center gap-2 select-none cursor-pointer group disabled:opacity-45 disabled:cursor-not-allowed ${className}`}
    >
      <span
        className="aether-checkbox-box relative inline-flex items-center justify-center w-[17px] h-[17px] rounded-[5.5px] shrink-0 transition-all duration-150"
        data-checked={checked ? "true" : "false"}
      >
        <Check
          size={11.5}
          strokeWidth={3}
          color="#ffffff"
          className={`transition-all duration-150 ${
            checked ? "scale-100 opacity-100" : "scale-50 opacity-0"
          }`}
        />
      </span>
      {label !== undefined && (
        <span
          className="text-[12.5px] transition-colors group-hover:text-[var(--text-primary)]"
          style={{ color: "var(--text-secondary)" }}
        >
          {label}
        </span>
      )}
    </button>
  );
};

/* ============================================================================
   3. GlassSwitch — Tactile iOS 26 / macOS Tahoe Liquid Glass Toggle Switch
   ============================================================================ */

interface GlassSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}

export const GlassSwitch: React.FC<GlassSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  className = "",
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      className={`aether-switch relative inline-flex items-center shrink-0 w-[40px] h-[22px] rounded-full p-[2px] cursor-pointer transition-all duration-200 disabled:opacity-45 disabled:cursor-not-allowed ${className}`}
      data-checked={checked ? "true" : "false"}
    >
      <span className="aether-switch-thumb block h-[18px] w-[18px] rounded-full transition-all duration-200" />
    </button>
  );
};

/* ============================================================================
   4. GlassSlider — Bespoke iOS 26 Liquid Glass Capsule Slider
   ============================================================================ */

interface GlassSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

export const GlassSlider: React.FC<GlassSliderProps> = ({
  value,
  min,
  max,
  step = 1,
  onChange,
  ariaLabel,
  disabled = false,
  className = "",
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const clamped = Math.min(max, Math.max(min, value));
  const ratio = max > min ? (clamped - min) / (max - min) : 0.5;
  const percent = ratio * 100;

  const snapValue = useCallback(
    (raw: number) => {
      const steps = Math.round((raw - min) / step);
      const next = min + steps * step;
      const decimals = (step.toString().split(".")[1] || "").length;
      return Number(Math.min(max, Math.max(min, next)).toFixed(decimals));
    },
    [min, max, step],
  );

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const r = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      onChange(snapValue(min + r * (max - min)));
    },
    [min, max, onChange, snapValue],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || disabled) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      onChange(snapValue(clamped + step));
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      onChange(snapValue(clamped - step));
    } else if (e.key === "Home") {
      e.preventDefault();
      onChange(min);
    } else if (e.key === "End") {
      e.preventDefault();
      onChange(max);
    }
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-disabled={disabled}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={clamped}
      data-dragging={dragging ? "true" : "false"}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
      className={`aether-slider relative flex items-center h-6 w-full select-none touch-none cursor-pointer outline-none group ${
        disabled ? "opacity-45 pointer-events-none" : ""
      } ${className}`}
    >
      {/* Recessed Liquid Track */}
      <div className="aether-slider-track relative w-full h-[6px] rounded-full overflow-hidden">
        <div
          className="aether-slider-fill h-full rounded-full"
          style={{ width: `${percent}%` }}
        />
      </div>

      {/* iOS 26 Floating Glass Capsule Knob */}
      <div
        className="aether-slider-thumb absolute top-1/2 pointer-events-none"
        style={{ left: `${percent}%` }}
      />
    </div>
  );
};

/* ============================================================================
   5. GlassColorSwatch — Clean Bespoke Color Trigger (no native chrome)
   ============================================================================ */

interface GlassColorSwatchProps {
  value: string;
  onChange: (hex: string) => void;
  ariaLabel?: string;
  showHex?: boolean;
  className?: string;
}

export const GlassColorSwatch: React.FC<GlassColorSwatchProps> = ({
  value,
  onChange,
  ariaLabel,
  showHex = true,
  className = "",
}) => {
  const safeHex = /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#6c72ff";
  return (
    <label
      className={`relative inline-flex items-center gap-2 px-2.5 py-1 rounded-full cursor-pointer transition-colors hover:border-[var(--border-strong)] ${className}`}
      style={{
        background: "var(--bg-input)",
        border: "1px solid var(--border-subtle)",
      }}
    >
      <span
        className="w-4 h-4 rounded-full shrink-0"
        style={{
          background: safeHex,
          boxShadow:
            "inset 0 1px 1px rgba(255,255,255,0.45), 0 0 0 1px rgba(128,128,128,0.28)",
        }}
      />
      {showHex && (
        <span className="font-mono text-[11px]" style={{ color: "var(--text-primary)" }}>
          {safeHex}
        </span>
      )}
      <input
        type="color"
        aria-label={ariaLabel}
        value={safeHex}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
      />
    </label>
  );
};
