import { describe, expect, it } from "vitest";
import { detectHostBadges, detectProviderFromFields } from "../hostBadges";

describe("hostBadges detection", () => {
  it("prioritizes hostname and explicit tags over incidental notes", () => {
    expect(
      detectProviderFromFields({
        name: "Edge Node",
        hostname: "ec2-54-248-112-42.ap-northeast-1.compute.amazonaws.com",
        notes: "migrated from aliyun",
      }),
    ).toBe("aws");

    expect(
      detectProviderFromFields({
        name: "CN-Shanghai-01",
        hostname: "47.100.12.34",
        tags: ["aliyun", "ubuntu"],
        notes: "backup to aws s3",
      }),
    ).toBe("aliyun");
  });

  it("detects OS and filters redundant provider/OS tags from customTags", () => {
    const badges = detectHostBadges({
      name: "AWS-Tokyo-Debian",
      group: "Production",
      hostname: "54.248.112.42",
      username: "root",
      tags: ["aws", "debian", "edge", "xray"],
      notes: "",
    });
    expect(badges.provider).toBe("aws");
    expect(badges.os).toBe("debian");
    expect(badges.customTags).toEqual(["edge", "xray"]);
  });

  it("identifies RFC1918 local/LAN hosts", () => {
    expect(
      detectProviderFromFields({
        name: "Home Lab",
        hostname: "192.168.1.50",
      }),
    ).toBe("local");
  });

});
