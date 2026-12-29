import { enUS, type I18nSchema } from "./en-US";
import { zhCN } from "./zh-CN";
import type { Locale } from "../types/api";

const DICTIONARIES: Record<Locale, I18nSchema> = {
  "en-US": enUS,
  "zh-CN": zhCN,
};

export function getDictionary(locale: Locale): I18nSchema {
  return DICTIONARIES[locale] ?? enUS;
}

export function formatMessage(
  template: string,
  params: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (_, key) =>
    key in params ? String(params[key]) : `{${key}}`,
  );
}
