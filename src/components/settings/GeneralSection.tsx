import React, { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { getDictionary } from "../../i18n";
import { useAppStore } from "../../store/useAppStore";
import type { Locale } from "../../types/api";
import { requestConfirm } from "../common/ConfirmDialog";
import { GlassSwitch } from "../common/GlassControls";

export const GeneralSection: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const resetSettings = useAppStore((s) => s.resetSettings);
  const pushToast = useAppStore((s) => s.pushToast);

  const t = getDictionary(settings.locale);
  const isZh = settings.locale === "zh-CN";

  const [portDraft, setPortDraft] = useState(String(settings.defaultPort));
  const [keepaliveDraft, setKeepaliveDraft] = useState(
    String(settings.defaultKeepaliveSecs),
  );

  useEffect(() => {
    setPortDraft(String(settings.defaultPort));
  }, [settings.defaultPort]);

  useEffect(() => {
    setKeepaliveDraft(String(settings.defaultKeepaliveSecs));
  }, [settings.defaultKeepaliveSecs]);

  const commitPort = () => {
    const parsed = Number.parseInt(portDraft, 10);
    const clamped = Number.isFinite(parsed)
      ? Math.max(1, Math.min(65535, parsed))
      : 22;
    setPortDraft(String(clamped));
    if (clamped !== settings.defaultPort) {
      void updateSettings((prev) => ({ ...prev, defaultPort: clamped }));
    }
  };

  const commitKeepalive = () => {
    const parsed = Number.parseInt(keepaliveDraft, 10);
    const clamped = Number.isFinite(parsed)
      ? Math.max(0, Math.min(600, parsed))
      : 30;
    setKeepaliveDraft(String(clamped));
    if (clamped !== settings.defaultKeepaliveSecs) {
      void updateSettings((prev) => ({
        ...prev,
        defaultKeepaliveSecs: clamped,
      }));
    }
  };

  return (
    <div className="surface-card p-5 space-y-5">
      <div>
        <h3 className="text-[14px] font-semibold mb-2.5">
          {t.settings.general.language}
        </h3>
        <div className="grid grid-cols-2 gap-2.5 max-w-md">
          {(
            [
              { id: "en-US" as Locale, label: t.settings.general.langEn },
              { id: "zh-CN" as Locale, label: t.settings.general.langZh },
            ]
          ).map((lang) => (
            <button
              key={lang.id}
              type="button"
              onClick={() =>
                void updateSettings((prev) => ({ ...prev, locale: lang.id }))
              }
              className="py-2.5 px-4 rounded-xl text-[13px] font-medium cursor-pointer transition-all"
              style={{
                background:
                  settings.locale === lang.id
                    ? "var(--accent-soft)"
                    : "var(--bg-input)",
                border: `1.5px solid ${
                  settings.locale === lang.id
                    ? "var(--accent)"
                    : "var(--border-subtle)"
                }`,
              }}
            >
              {lang.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg">
        <div>
          <label
            className="block text-[12px] font-medium mb-1"
            style={{ color: "var(--text-secondary)" }}
          >
            {t.settings.general.defaultPort}
          </label>
          <input
            type="number"
            min={1}
            max={65535}
            className="aether-input font-mono"
            value={portDraft}
            onChange={(e) => setPortDraft(e.target.value)}
            onBlur={commitPort}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitPort();
            }}
          />
        </div>
        <div>
          <label
            className="block text-[12px] font-medium mb-1"
            style={{ color: "var(--text-secondary)" }}
          >
            {t.settings.general.defaultKeepalive}
          </label>
          <input
            type="number"
            min={0}
            max={600}
            className="aether-input font-mono"
            value={keepaliveDraft}
            onChange={(e) => setKeepaliveDraft(e.target.value)}
            onBlur={commitKeepalive}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitKeepalive();
            }}
          />
        </div>
      </div>

      {/* Auto-Reconnect Toggle */}
      <div
        onClick={() =>
          void updateSettings((prev) => ({
            ...prev,
            autoReconnect: !prev.autoReconnect,
          }))
        }
        className="flex items-center justify-between gap-4 pt-4 cursor-pointer select-none"
        style={{ borderTop: "1px solid var(--border-subtle)" }}
      >
        <div>
          <div className="text-[13px] font-medium">
            {isZh ? "断线自动指数退避重连" : "Automatic Reconnect"}
          </div>
          <div className="text-[12px] mt-0.5" style={{ color: "var(--text-muted)" }}>
            {isZh
              ? "已保存主机与密钥会话意外断开时自动尝试原地重连（保留终端滚动历史）"
              : "Automatically reconnect saved hosts & key sessions in place with scrollback intact"}
          </div>
        </div>
        <GlassSwitch
          checked={settings.autoReconnect}
          ariaLabel={isZh ? "断线自动重连" : "Automatic Reconnect"}
          onChange={(checked) =>
            void updateSettings((prev) => ({
              ...prev,
              autoReconnect: checked,
            }))
          }
        />
      </div>

      {/* Opt-In HTTPS Geo-IP Lookup Toggle */}
      <div
        onClick={() =>
          void updateSettings((prev) => ({
            ...prev,
            allowRemoteGeoLookup: !prev.allowRemoteGeoLookup,
          }))
        }
        className="flex items-center justify-between gap-4 pt-4 cursor-pointer select-none"
        style={{ borderTop: "1px solid var(--border-subtle)" }}
      >
        <div>
          <div className="text-[13px] font-medium">
            {isZh ? "监控面板联网查询城市与运营商" : "Online city and ISP lookup"}
          </div>
          <div className="text-[12px] mt-0.5" style={{ color: "var(--text-muted)" }}>
            {isZh
              ? "默认离线匹配国家和地区。开启后，受监控的服务器会通过 HTTPS 向 IPinfo 查询出口 IP、城市和运营商。"
              : "Country matching works offline. When enabled, monitored servers contact IPinfo over HTTPS for their outbound IP, city and ISP."}
          </div>
        </div>
        <GlassSwitch
          checked={settings.allowRemoteGeoLookup}
          ariaLabel={isZh ? "远端地区与 ISP 查询" : "Remote Geo-IP Lookup"}
          onChange={(checked) =>
            void updateSettings((prev) => ({
              ...prev,
              allowRemoteGeoLookup: checked,
            }))
          }
        />
      </div>

      <div
        onClick={() =>
          void updateSettings((prev) => ({
            ...prev,
            alwaysShowMobileBar: !prev.alwaysShowMobileBar,
          }))
        }
        className="flex items-center justify-between gap-4 pt-4 cursor-pointer select-none"
        style={{ borderTop: "1px solid var(--border-subtle)" }}
      >
        <div>
          <div className="text-[13px] font-medium">
            {t.settings.general.showMobileBar}
          </div>
          <div className="text-[12px] mt-0.5" style={{ color: "var(--text-muted)" }}>
            {t.settings.general.showMobileBarDesc}
          </div>
        </div>
        <GlassSwitch
          checked={settings.alwaysShowMobileBar}
          ariaLabel={t.settings.general.showMobileBar}
          onChange={(checked) =>
            void updateSettings((prev) => ({
              ...prev,
              alwaysShowMobileBar: checked,
            }))
          }
        />
      </div>

      <div className="pt-3" style={{ borderTop: "1px solid var(--border-subtle)" }}>
        <button
          type="button"
          onClick={async () => {
            const ok = await requestConfirm({
              title: t.settings.general.resetAll,
              message: isZh
                ? "确认将所有外观、终端配色、快捷键与通用偏好恢复为出厂默认值？（不会删除已保存的主机与密钥）"
                : "Reset all appearance, terminal theme, shortcut, and general preferences to factory defaults? (Saved hosts and keys are preserved.)",
              confirmLabel: t.common.reset,
              danger: true,
            });
            if (!ok) return;
            await resetSettings();
            pushToast("info", t.common.reset);
          }}
          className="btn-danger"
        >
          <RotateCcw size={14} />
          {t.settings.general.resetAll}
        </button>
      </div>
    </div>
  );
};
