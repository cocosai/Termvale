import type { Locale } from "../types/api";

/** Common ISO-3166 alpha-2 country/region Chinese names (backed by Intl.DisplayNames fallback) */
const COUNTRY_ZH_OVERRIDE: Record<string, string> = {
  CN: "中国",
  HK: "中国香港",
  TW: "中国台湾",
  MO: "中国澳门",
  JP: "日本",
  KR: "韩国",
  SG: "新加坡",
  US: "美国",
  CA: "加拿大",
  GB: "英国",
  UK: "英国",
  DE: "德国",
  FR: "法国",
  NL: "荷兰",
  IE: "爱尔兰",
  SE: "瑞典",
  FI: "芬兰",
  NO: "挪威",
  CH: "瑞士",
  IT: "意大利",
  ES: "西班牙",
  PL: "波兰",
  RU: "俄罗斯",
  AU: "澳大利亚",
  NZ: "新西兰",
  IN: "印度",
  ID: "印度尼西亚",
  MY: "马来西亚",
  TH: "泰国",
  VN: "越南",
  PH: "菲律宾",
  AE: "阿联酋",
  TR: "土耳其",
  BR: "巴西",
  ZA: "南非",
  MX: "墨西哥",
  IL: "以色列",
  BH: "巴林",
};

/** Major global cloud data center cities & regions -> concise Chinese names */
const CITY_ZH_MAP: Record<string, string> = {
  // Japan & Korea
  tokyo: "东京",
  osaka: "大阪",
  chiba: "千叶",
  saitama: "埼玉",
  yokohama: "横滨",
  seoul: "首尔",
  incheon: "仁川",
  busan: "釜山",
  chuncheon: "春川",
  // Asia-Pacific & Greater China
  singapore: "新加坡",
  "hong kong": "香港",
  central: "香港中环",
  kowloon: "香港九龙",
  taipei: "台北",
  changhua: "彰化",
  "new taipei": "新北",
  taichung: "台中",
  kaohsiung: "高雄",
  beijing: "北京",
  shanghai: "上海",
  guangzhou: "广州",
  shenzhen: "深圳",
  hangzhou: "杭州",
  chengdu: "成都",
  nanjing: "南京",
  qingdao: "青岛",
  zhangjiakou: "张家口",
  hohhot: "呼和浩特",
  wulanchabu: "乌兰察布",
  heyuan: "河源",
  chongqing: "重庆",
  wuhan: "武汉",
  tianjin: "天津",
  suzhou: "苏州",
  hefei: "合肥",
  "xi'an": "西安",
  xian: "西安",
  guiyang: "贵阳",
  sydney: "悉尼",
  melbourne: "墨尔本",
  perth: "珀斯",
  auckland: "奥克兰",
  mumbai: "孟买",
  hyderabad: "海得拉巴",
  bengaluru: "班加罗尔",
  bangalore: "班加罗尔",
  chennai: "金奈",
  jakarta: "雅加达",
  "kuala lumpur": "吉隆坡",
  bangkok: "曼谷",
  manila: "马尼拉",
  hanoi: "河内",
  "ho chi minh city": "胡志明市",
  dubai: "迪拜",
  "abu dhabi": "阿布扎比",
  // North & South America
  ashburn: "阿什本 (弗吉尼亚)",
  virginia: "弗吉尼亚",
  "northern virginia": "弗吉尼亚",
  boardman: "俄勒冈",
  oregon: "俄勒冈",
  "the dalles": "俄勒冈",
  "san jose": "圣何塞",
  "santa clara": "圣克拉拉",
  "san francisco": "旧金山",
  "los angeles": "洛杉矶",
  seattle: "西雅图",
  "silicon valley": "硅谷",
  fremont: "弗里蒙特",
  "new york": "纽约",
  newark: "纽瓦克",
  secaucus: "新泽西",
  dallas: "达拉斯",
  houston: "休斯顿",
  chicago: "芝加哥",
  miami: "迈阿密",
  atlanta: "亚特兰大",
  phoenix: "凤凰城",
  columbus: "俄亥俄",
  ohio: "俄亥俄",
  "council bluffs": "爱荷华",
  iowa: "爱荷华",
  "salt lake city": "盐湖城",
  "las vegas": "拉斯维加斯",
  boston: "波士顿",
  denver: "丹佛",
  montreal: "蒙特利尔",
  toronto: "多伦多",
  vancouver: "温哥华",
  "sao paulo": "圣保罗",
  "são paulo": "圣保罗",
  // Europe
  frankfurt: "法兰克福",
  "frankfurt am main": "法兰克福",
  falkenstein: "法尔肯施泰因",
  nuremberg: "纽伦堡",
  munich: "慕尼黑",
  berlin: "柏林",
  london: "伦敦",
  manchester: "曼彻斯特",
  paris: "巴黎",
  marseille: "马赛",
  amsterdam: "阿姆斯特丹",
  dublin: "都柏林",
  stockholm: "斯德哥尔摩",
  helsinki: "赫尔辛基",
  zurich: "苏黎世",
  zürich: "苏黎世",
  milan: "米兰",
  madrid: "马德里",
  warsaw: "华沙",
  oslo: "奥斯陆",
  vienna: "维也纳",
  prague: "布拉格",
  brussels: "布鲁塞尔",
  moscow: "莫斯科",
  istanbul: "伊斯坦布尔",
};

const ISP_ZH_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /amazon|aws/i, label: "亚马逊云 AWS" },
  { pattern: /alibaba|aliyun|alicloud/i, label: "阿里云" },
  { pattern: /tencent/i, label: "腾讯云" },
  { pattern: /google/i, label: "谷歌云 GCP" },
  { pattern: /microsoft|azure/i, label: "微软云 Azure" },
  { pattern: /digitalocean/i, label: "DigitalOcean 水滴" },
  { pattern: /oracle/i, label: "甲骨文云 OCI" },
  { pattern: /cloudflare/i, label: "Cloudflare" },
  { pattern: /huawei/i, label: "华为云" },
  { pattern: /hetzner/i, label: "Hetzner" },
  { pattern: /vultr|choopa|constant company/i, label: "Vultr" },
  { pattern: /linode|akamai/i, label: "Linode" },
  { pattern: /ovh/i, label: "OVH" },
  { pattern: /bandwagon|it7/i, label: "搬瓦工" },
  { pattern: /dmit/i, label: "DMIT" },
  { pattern: /china telecom|chinanet/i, label: "中国电信" },
  { pattern: /china unicom/i, label: "中国联通" },
  { pattern: /china mobile/i, label: "中国移动" },
];

let regionDisplayZh: Intl.DisplayNames | null = null;
let regionDisplayEn: Intl.DisplayNames | null = null;

function getCountryName(code: string, rawCountry: string, locale: Locale): string {
  const upper = code.trim().toUpperCase();
  if (locale === "zh-CN") {
    if (upper && COUNTRY_ZH_OVERRIDE[upper]) return COUNTRY_ZH_OVERRIDE[upper];
    if (upper.length === 2 && typeof Intl !== "undefined" && Intl.DisplayNames) {
      try {
        if (!regionDisplayZh) {
          regionDisplayZh = new Intl.DisplayNames(["zh-CN"], { type: "region" });
        }
        const resolved = regionDisplayZh.of(upper);
        if (resolved && resolved !== upper) return resolved;
      } catch {
        // fallback below
      }
    }
    return rawCountry || upper;
  }

  if (rawCountry) return rawCountry;
  if (upper.length === 2 && typeof Intl !== "undefined" && Intl.DisplayNames) {
    try {
      if (!regionDisplayEn) {
        regionDisplayEn = new Intl.DisplayNames(["en-US"], { type: "region" });
      }
      const resolved = regionDisplayEn.of(upper);
      if (resolved) return resolved;
    } catch {
      // ignore
    }
  }
  return upper;
}

function localizeCityOrRegion(raw: string, locale: Locale): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (locale !== "zh-CN") return trimmed;
  const key = trimmed.toLowerCase();
  if (CITY_ZH_MAP[key]) return CITY_ZH_MAP[key];
  // Handle "Tokyo Prefecture" / "California" / etc.
  for (const [k, zh] of Object.entries(CITY_ZH_MAP)) {
    if (key.startsWith(`${k} `) || key.endsWith(` ${k}`)) {
      return zh;
    }
  }
  return trimmed;
}

export function localizeGeoLocation(
  input: {
    countryCode?: string;
    country?: string;
    region?: string;
    city?: string;
  },
  locale: Locale,
): string {
  const country = getCountryName(
    input.countryCode ?? "",
    input.country ?? "",
    locale,
  );
  const placeRaw = input.city?.trim() || input.region || "";
  const place = localizeCityOrRegion(placeRaw, locale);

  if (!country && !place) {
    return locale === "zh-CN" ? "未匹配到地区" : "No region match";
  }

  // Avoid redundancy like "新加坡 · 新加坡" or "中国香港 · 香港"
  if (
    !place ||
    place === country ||
    country.endsWith(place) ||
    place.includes(country)
  ) {
    return country || place;
  }

  return `${country} · ${place}`;
}

export function localizeIsp(isp: string, locale: Locale): string {
  const trimmed = isp.trim();
  if (!trimmed) return "";
  if (locale !== "zh-CN") return trimmed;
  for (const rule of ISP_ZH_PATTERNS) {
    if (rule.pattern.test(trimmed)) return rule.label;
  }
  return trimmed;
}

export function localizeVirtType(virt: string, locale: Locale): string {
  const trimmed = virt.trim();
  if (!trimmed) return "";
  if (locale !== "zh-CN") return trimmed;
  const low = trimmed.toLowerCase();
  if (low === "bare metal" || low === "none") return "物理裸机";
  if (low === "amazon") return "AWS 虚拟化";
  if (low === "kvm") return "KVM 虚拟化";
  if (low === "xen") return "Xen 虚拟化";
  if (low === "vmware") return "VMware";
  if (low === "docker" || low === "lxc" || low === "podman") return `${trimmed} 容器`;
  return trimmed;
}
