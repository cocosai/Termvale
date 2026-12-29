import React from "react";
import { Home, Server } from "lucide-react";
import {
  OS_META,
  PROVIDER_META,
  type CloudProviderId,
  type OsDistroId,
} from "../../utils/hostBadges";

interface ProviderLogoProps {
  provider: CloudProviderId;
  size?: number;
  className?: string;
}

/**
 * Crisp minimalist vector logos for major Cloud Providers & machine sources.
 * Designed for 14px-22px legibility in both Light and Dark Liquid Glass themes.
 */
export const ProviderLogo: React.FC<ProviderLogoProps> = ({
  provider,
  size = 18,
  className = "",
}) => {
  switch (provider) {
    case "aws":
      // Iconic AWS minimalist wordmark + signature orange curved smile arrow
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <text
            x="12"
            y="12.6"
            textAnchor="middle"
            fill="currentColor"
            fontSize="8.8"
            fontWeight="800"
            fontFamily="Inter, system-ui, sans-serif"
            letterSpacing="-0.5"
          >
            aws
          </text>
          <path
            d="M4.2 15.8C7.1 18.2 11.4 19 15.5 17.8C17.2 17.3 18.6 16.5 19.6 15.6"
            stroke="#FF9900"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <path
            d="M17.3 15.1L20.1 15.3L19.1 18"
            stroke="#FF9900"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "aliyun":
      // Iconic Alibaba Cloud (阿里云) rounded brackets [—]
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M8.5 6.5H6.2C4.7 6.5 3.5 7.7 3.5 9.2V14.8C3.5 16.3 4.7 17.5 6.2 17.5H8.5"
            stroke="#FF6A00"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M15.5 6.5H17.8C19.3 6.5 20.5 7.7 20.5 9.2V14.8C20.5 16.3 19.3 17.5 17.8 17.5H15.5"
            stroke="#FF6A00"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M8.8 12H15.2"
            stroke="#FF6A00"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
        </svg>
      );

    case "tencent":
      // Iconic Tencent Cloud (腾讯云) dual interlocking cloud wave
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M7.6 16.8H16.8C19.1 16.8 20.8 15.2 20.8 13.1C20.8 11.2 19.4 9.7 17.5 9.5C16.8 6.9 14.5 5.2 11.8 5.2C8.8 5.2 6.4 7.3 5.9 10.1C4.3 10.5 3.2 11.9 3.2 13.5C3.2 15.4 4.8 16.8 7.6 16.8Z"
            stroke="#006EFF"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M8.5 13.4C9.5 11.2 12.1 10.3 14.3 11.3C15.5 11.8 16.3 12.9 16.6 14.1"
            stroke="#38BDF8"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      );

    case "azure":
      // Iconic Microsoft Azure geometric slanted ribbon A
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M11.6 4.2L4.2 17.8H8.6L13.8 7.9L11.6 4.2Z"
            fill="#38BDF8"
          />
          <path
            d="M12.6 5.6L9.8 13.2L15.1 17.8H19.8L12.6 5.6Z"
            fill="#0078D4"
          />
          <path
            d="M7.4 17.8H19.4L15.6 14.9L10.9 15.7L7.4 17.8Z"
            fill="#0284C7"
            fillOpacity="0.85"
          />
        </svg>
      );

    case "digitalocean":
      // Iconic DigitalOcean (水滴) open circle + stepped pixel droplets
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M12 18.8V15.8C14.1 15.8 15.8 14.1 15.8 12C15.8 9.9 14.1 8.2 12 8.2C9.9 8.2 8.2 9.9 8.2 12H5.2C5.2 8.2 8.2 5.2 12 5.2C15.8 5.2 18.8 8.2 18.8 12C18.8 15.8 15.8 18.8 12 18.8Z"
            fill="#0080FF"
          />
          <rect x="9.2" y="13.2" width="2.8" height="2.8" rx="0.5" fill="#0080FF" />
          <rect x="7" y="15.4" width="2.2" height="2.2" rx="0.4" fill="#38BDF8" />
          <rect x="5.4" y="13.8" width="1.6" height="1.6" rx="0.3" fill="#0080FF" />
        </svg>
      );

    case "gcp":
      // Iconic 4-color Google Cloud ring mark
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M8.4 8.8A4.8 4.8 0 0 1 15.8 7.5"
            stroke="#EA4335"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <path
            d="M15.8 7.5A4.6 4.6 0 0 1 19.6 12.1A3.6 3.6 0 0 1 16.4 17.2"
            stroke="#4285F4"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <path
            d="M16.4 17.2H8.2"
            stroke="#34A853"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <path
            d="M8.2 17.2A3.9 3.9 0 0 1 4.6 13.3A3.9 3.9 0 0 1 8.4 8.8"
            stroke="#FBBC05"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
        </svg>
      );

    case "cloudflare":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M16.9 16.5H6.4C4.9 16.5 3.8 15.4 3.8 14C3.8 12.7 4.7 11.7 5.9 11.5C6.5 9.2 8.6 7.5 11.1 7.5C13.7 7.5 15.9 9.4 16.4 11.9C16.6 11.9 16.8 11.8 17 11.8C18.5 11.8 19.7 13 19.7 14.3C19.7 15.5 18.4 16.5 16.9 16.5Z"
            fill="#F38020"
          />
          <path
            d="M17.5 11.3C18.8 11.3 20 12.2 20.4 13.4C20.9 13.7 21.2 14.3 21.2 14.9C21.2 15.8 20.5 16.5 19.6 16.5H17.2"
            stroke="#FAAD3F"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );

    case "huawei":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path d="M12 16.5L10.3 6.2C11.4 5.7 12.6 5.7 13.7 6.2L12 16.5Z" fill="#E60012" />
          <path d="M11.1 16.7L5.6 8.8C6.4 7.9 7.4 7.3 8.5 7.1L11.1 16.7Z" fill="#E60012" fillOpacity="0.88" />
          <path d="M12.9 16.7L18.4 8.8C17.6 7.9 16.6 7.3 15.5 7.1L12.9 16.7Z" fill="#E60012" fillOpacity="0.88" />
          <path d="M10.4 17.3L3.8 13.1C4.1 12 4.7 11.1 5.6 10.5L10.4 17.3Z" fill="#E60012" fillOpacity="0.72" />
          <path d="M13.6 17.3L20.2 13.1C19.9 12 19.3 11.1 18.4 10.5L13.6 17.3Z" fill="#E60012" fillOpacity="0.72" />
        </svg>
      );

    case "oracle":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <rect
            x="3.2"
            y="7.6"
            width="17.6"
            height="8.8"
            rx="4.4"
            stroke="#F80000"
            strokeWidth="2.5"
          />
        </svg>
      );

    case "vultr":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path d="M4.2 6.2H9.2L12.4 13.2L10 17.8L4.2 6.2Z" fill="#007BFC" />
          <path d="M14.8 6.2H19.8L14 17.8L11.6 13.2L14.8 6.2Z" fill="#38BDF8" />
        </svg>
      );

    case "hetzner":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <rect x="4" y="4" width="16" height="16" rx="4" fill="#D50C2D" />
          <path
            d="M8.5 7.8V16.2M15.5 7.8V16.2M8.5 12H15.5"
            stroke="#FFFFFF"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      );

    case "linode":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path d="M12 3.8L19.2 8V16L12 20.2L4.8 16V8L12 3.8Z" fill="#00A95C" fillOpacity="0.18" stroke="#00A95C" strokeWidth="1.9" strokeLinejoin="round" />
          <path d="M12 12L19.2 8M12 12L4.8 8M12 12V20.2" stroke="#00A95C" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );

    case "local":
      return <Home size={Math.round(size * 0.84)} strokeWidth={1.85} className={className} />;

    default:
      return <Server size={Math.round(size * 0.84)} strokeWidth={1.75} className={className} />;
  }
};

interface ProviderBadgeProps {
  provider: CloudProviderId;
  os?: OsDistroId | null;
  size?: "sm" | "md";
  isZh?: boolean;
}

/**
 * Clean, borderless soft-tinted provider icon tile with optional corner-docked OS micro-badge
 * (unifies Provider + OS into one cohesive graphic anchor with zero card-inside-card borders).
 */
export const ProviderBadge: React.FC<ProviderBadgeProps> = ({
  provider,
  os = null,
  size = "md",
  isZh = false,
}) => {
  const meta = PROVIDER_META[provider];
  const osMeta = os ? OS_META[os] : null;
  const label = osMeta
    ? `${isZh ? meta.labelZh : meta.labelEn} · ${osMeta.label}`
    : isZh
      ? meta.labelZh
      : meta.labelEn;
  const dim = size === "sm" ? "w-7 h-7 rounded-[9px]" : "w-10 h-10 rounded-[12px]";
  const iconSize = size === "sm" ? 16 : 21;

  return (
    <span
      title={label}
      className={`${dim} relative inline-flex items-center justify-center shrink-0`}
      style={{
        background:
          provider === "generic"
            ? "var(--bg-surface-hover)"
            : `color-mix(in srgb, ${meta.tint} 13%, transparent)`,
        color: provider === "generic" ? "var(--text-secondary)" : "var(--text-primary)",
      }}
    >
      <ProviderLogo provider={provider} size={iconSize} />
      {os && size === "md" && (
        <span
          title={osMeta?.label}
          className="absolute -right-1 -bottom-1 w-[18px] h-[18px] rounded-full inline-flex items-center justify-center"
          style={{
            background: "var(--bg-elevated)",
            boxShadow: "0 0 0 1.5px var(--bg-surface), 0 1px 3px rgba(0,0,0,0.22)",
          }}
        >
          <OsLogo os={os} size={11.5} />
        </span>
      )}
    </span>
  );
};

interface OsLogoProps {
  os: OsDistroId;
  size?: number;
  className?: string;
}

/**
 * Crisp minimalist vector logos for Linux distros, macOS, and Windows.
 */
export const OsLogo: React.FC<OsLogoProps> = ({ os, size = 14, className = "" }) => {
  switch (os) {
    case "debian":
      // Iconic Debian crimson swirl
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M13.5 19.6C8.5 18.7 5.2 14.5 5.6 9.8C6 5.9 9.2 3.4 13.1 3.7C16.7 4 19.2 6.8 18.8 10.3C18.5 13.2 16 15.1 13.3 14.8C11.2 14.6 9.8 12.8 10.1 10.9C10.3 9.4 11.6 8.5 13 8.7C14 8.9 14.7 9.8 14.5 10.8"
            stroke="#D70A53"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      );

    case "ubuntu":
      // Iconic Ubuntu Circle of Friends
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="6.4" stroke="#E95420" strokeWidth="2.1" />
          <circle cx="18.6" cy="12" r="2.2" fill="#E95420" stroke="var(--bg-surface)" strokeWidth="0.9" />
          <circle cx="8.7" cy="6.3" r="2.2" fill="#E95420" stroke="var(--bg-surface)" strokeWidth="0.9" />
          <circle cx="8.7" cy="17.7" r="2.2" fill="#E95420" stroke="var(--bg-surface)" strokeWidth="0.9" />
        </svg>
      );

    case "alpine":
      // Iconic Alpine twin mountain peaks
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M3.2 16.8L9.6 7.2L14.2 14L16.8 10.2L20.8 16.8H3.2Z"
            stroke="#0EA5E9"
            strokeWidth="2"
            strokeLinejoin="round"
            fill="#0EA5E9"
            fillOpacity="0.16"
          />
        </svg>
      );

    case "arch":
      // Iconic Arch Linux sharp peak
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M12 3.2C10.5 7 8.4 11.4 4.8 19.6C7.3 18.2 9.4 17.5 11.2 17.5C11.1 16.1 11.4 14.8 12 14.8C12.6 14.8 12.9 16.1 12.8 17.5C14.6 17.5 16.7 18.2 19.2 19.6C15.6 11.4 13.5 7 12 3.2Z"
            fill="#1793D1"
          />
        </svg>
      );

    case "rocky":
      // Iconic Rocky Linux circular mountain silhouette
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="8.2" stroke="#10B981" strokeWidth="2.1" />
          <path
            d="M6.4 16.8L11.4 10.6L14.8 14.5L17.4 11.6"
            stroke="#10B981"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "centos":
      // Iconic CentOS 4-color quadrants
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <rect x="4.5" y="4.5" width="6.5" height="6.5" rx="1.4" fill="#932279" />
          <rect x="13" y="4.5" width="6.5" height="6.5" rx="1.4" fill="#EFA724" />
          <rect x="4.5" y="13" width="6.5" height="6.5" rx="1.4" fill="#262577" />
          <rect x="13" y="13" width="6.5" height="6.5" rx="1.4" fill="#9CCD2A" />
        </svg>
      );

    case "alma":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path d="M12 4.5L15 10.5H9L12 4.5Z" fill="#FF4649" />
          <path d="M19.2 9.8L14.8 14.2L13 8.8L19.2 9.8Z" fill="#0069DA" />
          <path d="M16.5 18.8L10.8 16L15 12.2L16.5 18.8Z" fill="#86DA2F" />
          <path d="M7.5 18.8L9 12.2L13.2 16L7.5 18.8Z" fill="#FFCB12" />
          <path d="M4.8 9.8L11 8.8L9.2 14.2L4.8 9.8Z" fill="#24C2FF" />
        </svg>
      );

    case "rhel":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M7.5 13.2L9.2 7.8C9.6 6.8 10.9 6.6 12 7.2C13.1 6.6 14.4 6.8 14.8 7.8L16.5 13.2"
            fill="#EE0000"
          />
          <ellipse cx="12" cy="14.5" rx="8.4" ry="2.8" fill="#EE0000" />
          <path d="M7.6 12.4C9.8 13.5 14.2 13.5 16.4 12.4" stroke="#1F1F1F" strokeWidth="1.4" />
        </svg>
      );

    case "fedora":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M12 3.8A8.2 8.2 0 1 1 3.8 12V17.4C3.8 19 5 20.2 6.6 20.2H12"
            stroke="#51A2DA"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M12.2 16.2V9.8C12.2 8.4 13.2 7.5 14.5 7.5C15.5 7.5 16.3 8.1 16.3 9M9.6 12.4H14.5"
            stroke="#51A2DA"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );

    case "opensuse":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="8" stroke="#73BA25" strokeWidth="2" />
          <circle cx="14.2" cy="10.2" r="1.8" fill="#73BA25" />
          <path d="M7.8 14.2C9.5 15.8 13.5 15.8 16.2 14" stroke="#73BA25" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case "kali":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M4.5 15.8C8 14.6 11.5 11.8 14.4 7.5C15.2 9.4 16.8 10.6 19.5 11C16.8 12.4 15.4 14.4 14.8 17.2C12.4 15.5 9.2 15.5 4.5 15.8Z"
            fill="#367BF0"
          />
        </svg>
      );

    case "freebsd":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <circle cx="12" cy="13" r="6.8" fill="#AB2B28" fillOpacity="0.18" stroke="#AB2B28" strokeWidth="2" />
          <path d="M7.5 8L5.2 4.8L9.6 6.4M16.5 8L18.8 4.8L14.4 6.4" stroke="#AB2B28" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case "macos":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="currentColor"
          className={className}
          aria-hidden="true"
        >
          <path d="M15.4 4.2C14.3 4.3 13 5.1 12.4 6.1C11.9 7 11.5 8.2 11.7 9.4C12.9 9.5 14.2 8.7 14.8 7.7C15.4 6.8 15.7 5.5 15.4 4.2Z" />
          <path d="M18.1 15.6C17.6 16.7 17 17.8 16.1 18.8C15.3 19.7 14.4 20.5 13.3 20.5C12.3 20.5 11.9 19.9 10.7 19.9C9.5 19.9 9 20.5 8.1 20.5C7 20.5 6.1 19.6 5.3 18.6C3.7 16.5 2.7 13.1 4.2 10.6C5 9.3 6.3 8.5 7.8 8.5C8.9 8.5 9.9 9.2 10.6 9.2C11.3 9.2 12.5 8.3 13.8 8.5C14.4 8.5 16 8.7 17.1 10.2C17 10.3 15.2 11.3 15.2 13.5C15.2 16 17.4 16.9 17.5 16.9C17.4 17 17.2 17.8 18.1 15.6Z" />
        </svg>
      );

    case "windows":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <rect x="4" y="4" width="7.2" height="7.2" rx="1" fill="#00A4EF" />
          <rect x="12.8" y="4" width="7.2" height="7.2" rx="1" fill="#00A4EF" />
          <rect x="4" y="12.8" width="7.2" height="7.2" rx="1" fill="#00A4EF" />
          <rect x="12.8" y="12.8" width="7.2" height="7.2" rx="1" fill="#00A4EF" />
        </svg>
      );

    default:
      // Clean minimalist Linux terminal/kernel emblem
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.8" opacity="0.7" />
          <path d="M8.8 9.6L11.4 12L8.8 14.4M12.6 14.4H15.4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
  }
};

interface OsIconPillProps {
  os: OsDistroId;
  active?: boolean;
  onClick?: () => void;
  size?: number;
}

/**
 * Ultra-minimalist OS logo indicator (replaces noisy `#debian` / `#ubuntu` text tags).
 * Hover shows exact distro name; clicking optionally toggles tag filter.
 */
export const OsIconBadge: React.FC<OsIconPillProps> = ({
  os,
  active = false,
  onClick,
  size = 15,
}) => {
  const meta = OS_META[os];
  const baseClass =
    "inline-flex items-center justify-center w-6 h-6 rounded-full shrink-0 transition-all";
  const style: React.CSSProperties = {
    background: active
      ? `color-mix(in srgb, ${meta.tint} 22%, transparent)`
      : `color-mix(in srgb, ${meta.tint} 11%, transparent)`,
    boxShadow: active ? `0 0 0 1.5px ${meta.tint}` : undefined,
    color: "var(--text-primary)",
  };

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={meta.label}
        aria-label={meta.label}
        className={`${baseClass} cursor-pointer hover:scale-110`}
        style={style}
      >
        <OsLogo os={os} size={size} />
      </button>
    );
  }

  return (
    <span
      title={meta.label}
      aria-label={meta.label}
      className={baseClass}
      style={style}
    >
      <OsLogo os={os} size={size} />
    </span>
  );
};
