import React from "react";
import { Eye, EyeOff } from "lucide-react";

interface HostIpToggleProps {
  visible: boolean;
  onToggle: () => void;
  title?: string;
  size?: number;
  className?: string;
}

export const HostIpToggle: React.FC<HostIpToggleProps> = ({
  visible,
  onToggle,
  title,
  size = 12,
  className = "",
}) => {
  const Icon = visible ? EyeOff : Eye;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      aria-label={title}
      aria-pressed={visible}
      title={title}
      className={`inline-flex items-center justify-center rounded-md p-0.5 shrink-0 cursor-pointer transition-colors text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] ${className}`}
    >
      <Icon size={size} />
    </button>
  );
};
