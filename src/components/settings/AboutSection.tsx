import React, { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { getDictionary } from "../../i18n";
import { useAppStore } from "../../store/useAppStore";
import { BrandIcon } from "../common/BrandIcon";
import { version as bundledVersion } from "../../../package.json";

export const AboutSection: React.FC = () => {
  const locale = useAppStore((s) => s.settings.locale);
  const isZh = locale === "zh-CN";
  const t = getDictionary(locale);
  const [version, setVersion] = useState(bundledVersion);

  useEffect(() => {
    let active = true;
    void getVersion()
      .then((current) => {
        if (active) setVersion(current);
      })
      .catch(() => {
        if (active) setVersion(bundledVersion);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="space-y-6 pt-1">
      <div className="flex items-center gap-4">
        <BrandIcon className="size-16 shrink-0" />
        <div className="min-w-0">
          <h2 className="text-[18px] font-semibold">{t.app.name}</h2>
          <p className="text-[12px] mt-1" style={{ color: "var(--text-secondary)" }}>
            {t.app.tagline}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4" style={{ borderTop: "1px solid var(--border-subtle)" }}>
        <div>
          <div className="text-[12px]" style={{ color: "var(--text-muted)" }}>
            {isZh ? "当前版本" : "Current version"}
          </div>
          <div className="mt-1 text-[13px] font-medium font-mono" aria-live="polite">
            {version}
          </div>
        </div>
        <div>
          <div className="text-[12px]" style={{ color: "var(--text-muted)" }}>
            {isZh ? "应用类型" : "Application"}
          </div>
          <div className="mt-1 text-[13px] font-medium">
            {isZh ? "SSH 终端与 SFTP 文件管理" : "SSH terminal & SFTP file manager"}
          </div>
        </div>
      </div>

    </section>
  );
};
