import { describe, expect, it } from "vitest";
import {
  localizeGeoLocation,
  localizeIsp,
  localizeVirtType,
} from "../geoLocale";

describe("geoLocale localization", () => {
  it("labels a country-only offline result and never mistakes a miss for localhost", () => {
    expect(localizeGeoLocation({ countryCode: "jp" }, "zh-CN")).toBe("日本");
    expect(localizeGeoLocation({ countryCode: "JP" }, "en-US")).toBe("Japan");
    expect(localizeGeoLocation({}, "zh-CN")).toBe("未匹配到地区");
    expect(localizeGeoLocation({ city: "  ", region: "Tokyo" }, "zh-CN")).toBe("东京");
  });
  it("localizes country and cloud datacenter cities into Chinese without redundancy", () => {
    expect(
      localizeGeoLocation(
        { countryCode: "JP", country: "Japan", city: "Tokyo" },
        "zh-CN",
      ),
    ).toBe("日本 · 东京");

    expect(
      localizeGeoLocation(
        { countryCode: "SG", country: "Singapore", city: "Singapore" },
        "zh-CN",
      ),
    ).toBe("新加坡");

    expect(
      localizeGeoLocation(
        { countryCode: "HK", country: "Hong Kong", city: "Hong Kong" },
        "zh-CN",
      ),
    ).toBe("中国香港");
  });

  it("keeps English geographic labels clean in en-US mode", () => {
    expect(
      localizeGeoLocation(
        { countryCode: "US", country: "United States", city: "Ashburn" },
        "en-US",
      ),
    ).toContain("Ashburn");
  });

  it("localizes common cloud ISPs and virtualization types in zh-CN", () => {
    expect(localizeIsp("Amazon Technologies Inc.", "zh-CN")).toContain("亚马逊");
    expect(localizeVirtType("kvm", "zh-CN")).toBe("KVM 虚拟化");
    expect(localizeVirtType("bare metal", "zh-CN")).toBe("物理裸机");
  });
});
