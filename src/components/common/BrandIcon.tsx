import React, { useMemo } from "react";
import { useAppStore } from "../../store/useAppStore";
import { desktopIconDataUrl } from "../../themes/desktopIcons";
import type { AppearanceSettings } from "../../types/api";

interface BrandIconProps {
  appearance?: AppearanceSettings;
  className?: string;
  size?: number;
}

/** Reactive Termvale brand icon mirroring icon style, tone, and current accent color. */
export const BrandIcon: React.FC<BrandIconProps> = ({
  appearance,
  className,
  size,
}) => {
  const storeAppearance = useAppStore((s) => s.settings.appearance);
  const resolved = appearance ?? storeAppearance;
  const src = useMemo(
    () => desktopIconDataUrl(resolved),
    [
      resolved.desktopIconStyle,
      resolved.desktopIconMode,
      resolved.theme,
      resolved.accentColor,
    ],
  );

  return (
    <img
      src={src}
      alt=""
      draggable={false}
      width={size}
      height={size}
      className={className}
    />
  );
};
