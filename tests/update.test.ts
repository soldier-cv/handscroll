import { describe, expect, it } from "vitest";
import {
  FALLBACK_COMMAND,
  INSTALL_GUIDE,
  compareVersions,
  initialUpdateStatus,
  isNewer,
  parseVersion,
  parseVersionEndpoint,
  resolveGuide,
} from "../src/shared/update";

describe("版本比较", () => {
  it("去掉 v 前缀与渠道后缀，只比数字段", () => {
    expect(parseVersion("v1.2.3")).toEqual([1, 2, 3]);
    expect(parseVersion("v3.6.4-custom")).toEqual([3, 6, 4]);
    expect(parseVersion("1.0")).toEqual([1, 0]);
    expect(parseVersion("junk")).toEqual([0]);
  });

  it("补丁 / 次版本 / 主版本逐级比较", () => {
    expect(compareVersions("1.0.1", "1.0.0")).toBe(1);
    expect(compareVersions("1.1.0", "1.0.9")).toBe(1);
    expect(compareVersions("2.0.0", "1.9.9")).toBe(1);
    expect(compareVersions("1.0.0", "1.0.1")).toBe(-1);
    expect(compareVersions("v1.2.3-custom", "1.2.3")).toBe(0);
    expect(compareVersions("1.2", "1.2.0")).toBe(0);
  });

  it("isNewer 只有更高版本才为真", () => {
    expect(isNewer("v1.0.1", "1.0.0")).toBe(true);
    expect(isNewer("v1.0.0", "1.0.0")).toBe(false);
    expect(isNewer("v0.9.9", "1.0.0")).toBe(false);
  });
});

describe("版本端点解析", () => {
  const valid = {
    package: "handscroll",
    version: "1.1.0",
    built_at: "2026-11-15 10:00",
    updated_at: "2026-11-15 10:00",
    channel: "main",
    source: "https://github.com/soldier-cv/handscroll",
    release_notes: "/res/handscroll/CHANGELOG.md",
    downloads: {},
    update: { command: "iwr ...", guide: "/res/handscroll/INSTALL.md" },
  };

  it("正常解析并补上 v 前缀", () => {
    const parsed = parseVersionEndpoint(valid)!;
    expect(parsed.version).toBe("v1.1.0");
    expect(parsed.update.command).toBe("iwr ...");
  });

  it("包名不对 / 版本畸形 / 非对象一律拒绝", () => {
    expect(parseVersionEndpoint({ ...valid, package: "zeroomega" })).toBeNull();
    expect(parseVersionEndpoint({ ...valid, version: "nightly" })).toBeNull();
    expect(parseVersionEndpoint(null)).toBeNull();
    expect(parseVersionEndpoint("v1.1.0")).toBeNull();
  });

  it("缺 command / guide 时回退，不硬编码到消费方", () => {
    const parsed = parseVersionEndpoint({ ...valid, update: {} })!;
    expect(parsed.update.command).toBe(FALLBACK_COMMAND);
    expect(parsed.update.guide).toBe(INSTALL_GUIDE);
  });

  it("guide 相对路径补成内网地址", () => {
    expect(resolveGuide("/res/handscroll/INSTALL.md")).toBe(INSTALL_GUIDE);
    expect(resolveGuide("INSTALL.md")).toBe(INSTALL_GUIDE);
    expect(resolveGuide("http://100.64.0.88:8088/x")).toBe("http://100.64.0.88:8088/x");
  });

  it("初始状态是未检查、零网络", () => {
    const status = initialUpdateStatus("v1.0.0");
    expect(status.state).toBe("unknown");
    expect(status.checkedAt).toBeNull();
    expect(status.current).toBe("v1.0.0");
  });
});
