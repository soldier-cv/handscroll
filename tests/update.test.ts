import { describe, expect, it } from "vitest";
import {
  GITEE_LATEST_API,
  GITEE_RELEASES_PAGE,
  GITHUB_LATEST_API,
  GITHUB_RELEASES_PAGE,
  UPDATE_ORIGINS,
  assetName,
  buildDownloadCommand,
  compareVersions,
  initialUpdateStatus,
  isNewer,
  parseReleaseDto,
  parseTag,
  parseTagFromReleaseUrl,
  parseVersion,
  releasePageFor,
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

describe("tag 解析", () => {
  it("只接受 vX.Y.Z，规范成带 v 前缀", () => {
    expect(parseTag("v1.2.3")).toBe("v1.2.3");
    expect(parseTag("1.2.3")).toBe("v1.2.3");
    expect(parseTag("V1.2.3")).toBe("v1.2.3");
    expect(parseTag("  v1.2.3  ")).toBe("v1.2.3");
  });

  it("畸形 tag 一律拒绝，避免被用来拼任意 URL", () => {
    expect(parseTag("nightly")).toBeNull();
    expect(parseTag("v1.2")).toBeNull();
    expect(parseTag("v1.2.3-custom")).toBeNull();
    expect(parseTag("1.2.3.4")).toBeNull();
    expect(parseTag(null)).toBeNull();
    expect(parseTag(42)).toBeNull();
  });

  it("从 Releases 页面落地 URL 里读 tag", () => {
    expect(
      parseTagFromReleaseUrl("https://github.com/soldier-cv/handscroll/releases/tag/v1.3.0"),
    ).toBe("v1.3.0");
    expect(
      parseTagFromReleaseUrl("https://github.com/soldier-cv/handscroll/releases/latest"),
    ).toBeNull();
  });
});

describe("Release DTO 解析", () => {
  const dto = (tag: string) => ({
    tag_name: tag,
    body: "### Fixed\n- 修了东西".repeat(200),
    html_url: "https://evil.example.com/hijack",
    assets: [{ browser_download_url: "https://evil.example.com/malware.zip" }],
  });

  it("Gitee / GitHub 都解析出规范版本与对应发布页", () => {
    const gitee = parseReleaseDto(dto("v1.3.0"), "gitee")!;
    const github = parseReleaseDto(dto("1.3.0"), "github")!;
    expect(gitee.version).toBe("v1.3.0");
    expect(github.version).toBe("v1.3.0");
    expect(gitee.guide).toBe(GITEE_RELEASES_PAGE);
    expect(github.guide).toBe(GITHUB_RELEASES_PAGE);
    expect(releasePageFor("gitee")).toBe(GITEE_RELEASES_PAGE);
    expect(releasePageFor("github")).toBe(GITHUB_RELEASES_PAGE);
  });

  it("notes 截断，防止畸形响应把 storage 塞满", () => {
    expect(parseReleaseDto(dto("v1.3.0"), "gitee")!.notes.length).toBe(1500);
  });

  it("不采信响应里的任何 URL，下载命令只由固定仓库 + tag 拼出", () => {
    const info = parseReleaseDto(dto("v1.3.0"), "gitee")!;
    expect(info.command).not.toContain("evil.example.com");
    expect(info.command).toContain(GITEE_LATEST_API.split("/api/")[0]);
    expect(info.command).toContain("handscroll-1.3.0-chrome.zip");
  });

  it("畸形 / 非对象一律拒绝", () => {
    expect(parseReleaseDto(dto("nightly"), "gitee")).toBeNull();
    expect(parseReleaseDto(null, "gitee")).toBeNull();
    expect(parseReleaseDto("v1.3.0", "gitee")).toBeNull();
  });
});

describe("下载命令与权限", () => {
  it("资产名与 wxt zip 产物一致", () => {
    expect(assetName("v1.2.2")).toBe("handscroll-1.2.2-chrome.zip");
  });

  it("Gitee 与 GitHub 各用自己的下载域名", () => {
    expect(buildDownloadCommand("v1.3.0", "gitee")).toContain(
      "https://gitee.com/huaxudong/handscroll/releases/download/v1.3.0/handscroll-1.3.0-chrome.zip",
    );
    expect(buildDownloadCommand("v1.3.0", "github")).toContain(
      "https://github.com/soldier-cv/handscroll/releases/download/v1.3.0/handscroll-1.3.0-chrome.zip",
    );
  });

  it("只读主机权限是三个具体域名，没有 <all_urls>", () => {
    expect(UPDATE_ORIGINS).toEqual([
      "https://gitee.com/*",
      "https://api.github.com/*",
      "https://github.com/*",
    ]);
    expect(UPDATE_ORIGINS.some((origin) => origin.includes("<all_urls>"))).toBe(false);
  });

  it("三条更新端点都走 https", () => {
    for (const url of [GITEE_LATEST_API, GITHUB_LATEST_API]) {
      expect(url.startsWith("https://")).toBe(true);
    }
  });

  it("初始状态是未检查、零网络", () => {
    const status = initialUpdateStatus("v1.0.0");
    expect(status.state).toBe("unknown");
    expect(status.checkedAt).toBeNull();
    expect(status.current).toBe("v1.0.0");
    expect(status.command).toBeNull();
  });
});
