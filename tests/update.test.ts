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
  detectBrowser,
  initialUpdateStatus,
  isNewer,
  parseManifestVersion,
  parseReleaseDto,
  pendingReloadVersion,
  pickAsset,
  parseTag,
  parseTagFromReleaseUrl,
  parseVersion,
  preferAuthoritativeRelease,
  reconcileUpdateStatus,
  releaseAssetUrl,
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
    const gitee = parseReleaseDto(dto("v1.3.0"), "gitee", "chrome")!;
    const github = parseReleaseDto(dto("1.3.0"), "github", "chrome")!;
    expect(gitee.version).toBe("v1.3.0");
    expect(github.version).toBe("v1.3.0");
    expect(gitee.guide).toBe(GITEE_RELEASES_PAGE);
    expect(github.guide).toBe(GITHUB_RELEASES_PAGE);
    expect(releasePageFor("gitee")).toBe(GITEE_RELEASES_PAGE);
    expect(releasePageFor("github")).toBe(GITHUB_RELEASES_PAGE);
  });

  it("notes 截断，防止畸形响应把 storage 塞满", () => {
    expect(parseReleaseDto(dto("v1.3.0"), "gitee", "chrome")!.notes.length).toBe(1500);
  });

  it("不采信响应里的任何 URL，下载命令只由固定仓库 + tag 拼出", () => {
    const info = parseReleaseDto(dto("v1.3.0"), "gitee", "chrome")!;
    expect(info.command).not.toContain("evil.example.com");
    expect(info.command).toContain(GITEE_LATEST_API.split("/api/")[0]);
    expect(info.command).toContain("handscroll-1.3.0-chrome.zip");
  });

  it("畸形 / 非对象一律拒绝", () => {
    expect(parseReleaseDto(dto("nightly"), "gitee", "chrome")).toBeNull();
    expect(parseReleaseDto(null, "gitee", "chrome")).toBeNull();
    expect(parseReleaseDto("v1.3.0", "gitee", "chrome")).toBeNull();
  });
});

describe("下载命令与权限", () => {
  it("资产名与 wxt zip 产物一致", () => {
    expect(assetName("v1.2.2", "chrome")).toBe("handscroll-1.2.2-chrome.zip");
  });

  it("Gitee 与 GitHub 各用自己的下载域名", () => {
    const gitee = buildDownloadCommand("v1.3.0", "gitee", assetName("v1.3.0", "chrome"));
    expect(gitee).toContain(
      "https://gitee.com/huaxudong/handscroll/releases/download/v1.3.0/handscroll-1.3.0-chrome.zip",
    );
    expect(gitee).toContain("Expand-Archive");
    expect(gitee).toContain("LastWriteTime = Get-Date");
    expect(buildDownloadCommand("v1.3.0", "github", assetName("v1.3.0", "chrome"))).toContain(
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

  it("附件地址只由固定仓库 + 版本 + 资产名拼出", () => {
    expect(releaseAssetUrl("v1.3.0", "gitee", "handscroll-1.3.0-chrome.zip")).toBe(
      "https://gitee.com/huaxudong/handscroll/releases/download/v1.3.0/handscroll-1.3.0-chrome.zip",
    );
    expect(releaseAssetUrl("v1.3.0", "github", "handscroll-1.3.0-chrome.zip")).toBe(
      "https://github.com/soldier-cv/handscroll/releases/download/v1.3.0/handscroll-1.3.0-chrome.zip",
    );
  });

  it("下载失败即停、临时包按版本命名，不会解压上一次留下的旧包", () => {
    const command = buildDownloadCommand("v1.3.0", "gitee", "handscroll-1.3.0-chrome.zip");
    expect(command).toContain("-ErrorAction Stop");
    expect(command).toContain('$z="$env:TEMP\\hs-1.3.0.zip"');
    expect(command).not.toContain("hs.zip");
    expect(command).toContain("catch{");
    expect(command).toContain("exit 1");
    // 失败分支在解压语句之外：iwr 抛错后不会再执行 Expand-Archive
    expect(command.indexOf("iwr $u")).toBeLessThan(command.indexOf("Expand-Archive"));
  });

  it("有 sha256 时先校验后解压，校验语句在解压之前", () => {
    const digest = "b".repeat(64);
    const command = buildDownloadCommand("v1.3.0", "github", "handscroll-1.3.0-chrome.zip", digest);
    expect(command).toContain(`$h='${digest}'`);
    expect(command).toContain("Get-FileHash");
    expect(command.indexOf("throw 'sha256 不符'")).toBeLessThan(command.indexOf("Expand-Archive"));
    expect(command).toContain("LastWriteTime = Get-Date");
  });
});

describe("存档状态重判", () => {
  const base = initialUpdateStatus("v1.0.0");

  it("检查中途被关掉（checking）→ unknown，按钮不再永久禁用", () => {
    const next = reconcileUpdateStatus({ ...base, state: "checking" }, "v1.0.0");
    expect(next.state).toBe("unknown");
    expect(next.command).toBeNull();
    expect(next.reason).toContain("重新检查");
  });

  it("已经手动升到 remote 版本 → latest", () => {
    const next = reconcileUpdateStatus(
      {
        ...base,
        state: "available",
        remote: "v1.2.11",
        command: "iwr 旧命令",
        checkedAt: Date.now(),
      },
      "v1.2.11",
    );
    expect(next.state).toBe("latest");
    expect(next.command).toBeNull();
    expect(next.remote).toBe("v1.2.11");
  });

  it("结论超过复用窗口 → stale，旧命令不再交给用户", () => {
    const next = reconcileUpdateStatus(
      {
        ...base,
        state: "available",
        remote: "v1.3.0",
        command: "iwr 旧命令",
        checkedAt: Date.now() - 7 * 60 * 60 * 1000,
      },
      "v1.0.0",
    );
    expect(next.state).toBe("stale");
    expect(next.command).toBeNull();
    expect(next.reason).toContain("超过 6 小时");
  });

  it("窗口内且确实更新 → 原样保留命令", () => {
    const next = reconcileUpdateStatus(
      {
        ...base,
        state: "available",
        remote: "v1.3.0",
        command: "iwr 新命令",
        checkedAt: Date.now(),
      },
      "v1.0.0",
    );
    expect(next.state).toBe("available");
    expect(next.command).toBe("iwr 新命令");
  });

  it("失败 / 未授权状态残留的命令会被清掉", () => {
    const failed = reconcileUpdateStatus(
      { ...base, state: "failed", command: "iwr 旧命令" },
      "v1.0.0",
    );
    expect(failed.command).toBeNull();
    const denied = reconcileUpdateStatus(
      { ...base, state: "permission", command: "iwr 旧命令" },
      "v1.0.0",
    );
    expect(denied.command).toBeNull();
  });
});

describe("浏览器判别与资产选择", () => {
  const assets = (...names: string[]) =>
    names.map((name) => ({ name, browser_download_url: "https://evil.example.com/x.zip" }));

  it("UA 里 Firefox 判 firefox，其余判 chrome", () => {
    expect(
      detectBrowser("Mozilla/5.0 (Windows NT 10.0; rv:128.0) Gecko/20100101 Firefox/128.0"),
    ).toBe("firefox");
    expect(
      detectBrowser(
        "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36",
      ),
    ).toBe("chrome");
    expect(detectBrowser("Mozilla/5.0 Edg/140.0.0.0")).toBe("chrome");
  });

  it("优先选当前浏览器的包，没有就退回 Chrome 并标记 mismatch", () => {
    expect(
      pickAsset(
        assets("handscroll-1.3.0-chrome.zip", "handscroll-1.3.0-firefox.zip"),
        "v1.3.0",
        "firefox",
      ),
    ).toEqual({
      name: "handscroll-1.3.0-firefox.zip",
      browser: "firefox",
      mismatch: false,
      digest: null,
    });
    expect(pickAsset(assets("handscroll-1.3.0-chrome.zip"), "v1.3.0", "firefox")).toEqual({
      name: "handscroll-1.3.0-chrome.zip",
      browser: "chrome",
      mismatch: true,
      digest: null,
    });
    expect(pickAsset(assets("handscroll-1.3.0-chrome.zip"), "v1.3.0", "chrome")!.mismatch).toBe(
      false,
    );
  });

  it("GitHub 的 sha256 digest 会被带进下载命令，畸形 digest 一律忽略", () => {
    const digest = "a".repeat(64);
    const withDigest = (value: unknown) => [{ name: "handscroll-1.3.0-chrome.zip", digest: value }];
    expect(pickAsset(withDigest(`sha256:${digest}`), "v1.3.0", "chrome")!.digest).toBe(digest);
    expect(pickAsset(withDigest("sha256:nothex"), "v1.3.0", "chrome")!.digest).toBeNull();
    expect(pickAsset(withDigest(42), "v1.3.0", "chrome")!.digest).toBeNull();

    const info = parseReleaseDto(
      { tag_name: "v1.3.0", assets: withDigest(`sha256:${digest}`) },
      "github",
      "chrome",
    )!;
    expect(info.digest).toBe(digest);
    expect(info.command).toContain(`$h='${digest}'`);
    expect(info.command).toContain(`hs-${digest}.zip`);
  });

  it("只认严格合法的资产名，不采信下载 URL", () => {
    expect(
      pickAsset(assets("evil.zip", "../handscroll-1.3.0-chrome.zip"), "v1.3.0", "chrome"),
    ).toBeNull();
    expect(pickAsset(assets("handscroll-99.0.0-chrome.zip"), "v1.3.0", "chrome")).toBeNull();
    expect(pickAsset(null, "v1.3.0", "chrome")).toBeNull();
  });

  it("Firefox 遇到只有 Chrome 包的 Release：不给命令、带说明", () => {
    const info = parseReleaseDto(
      { tag_name: "v1.3.0", body: "说明", assets: assets("handscroll-1.3.0-chrome.zip") },
      "gitee",
      "firefox",
    )!;
    expect(info.mismatch).toBe(true);
    expect(info.browser).toBe("firefox");
    expect(info.command).not.toContain("evil.example.com");
    expect(info.command).toContain("handscroll-1.3.0-chrome.zip");
  });
});

describe("preferAuthoritativeRelease", () => {
  const base = (version: string, source: "gitee" | "github", digest: string | null = null) => {
    const name = `handscroll-${version.replace(/^v/, "")}-chrome.zip`;
    return {
      version,
      tag: version,
      notes: "",
      source,
      browser: "chrome" as const,
      mismatch: false,
      asset: name,
      assetUrl: releaseAssetUrl(version, source, name),
      digest,
      command: buildDownloadCommand(version, source, name, digest),
      guide: releasePageFor(source),
    };
  };

  it("权威源更高 → 采用权威源", () => {
    const picked = preferAuthoritativeRelease(base("v1.1.0", "gitee"), base("v1.2.0", "github"));
    expect(picked.info.version).toBe("v1.2.0");
    expect(picked.info.source).toBe("github");
    expect(picked.note).toBeNull();
  });

  it("复核失败 → 维持镜像并标明仅确认到的来源", () => {
    const picked = preferAuthoritativeRelease(base("v1.1.0", "gitee"), null, "HTTP 503");
    expect(picked.info.source).toBe("gitee");
    expect(picked.info.version).toBe("v1.1.0");
    expect(picked.note).toContain("仅确认到 Gitee");
    expect(picked.note).toContain("HTTP 503");
  });

  it("同版本权威源带 digest → 并进镜像下载命令", () => {
    const digest = "c".repeat(64);
    const picked = preferAuthoritativeRelease(
      base("v1.1.0", "gitee"),
      base("v1.1.0", "github", digest),
    );
    expect(picked.info.source).toBe("gitee");
    expect(picked.info.digest).toBe(digest);
    expect(picked.info.command).toContain(`$h='${digest}'`);
    expect(picked.info.command).toContain("gitee.com/huaxudong/handscroll");
    expect(picked.note).toBeNull();
  });

  it("同版本镜像已有 digest 时不被覆盖；资产名不同时不误并 digest", () => {
    const mirrorDigest = "a".repeat(64);
    const githubDigest = "b".repeat(64);
    const kept = preferAuthoritativeRelease(
      base("v1.1.0", "gitee", mirrorDigest),
      base("v1.1.0", "github", githubDigest),
    );
    expect(kept.info.digest).toBe(mirrorDigest);

    const diffAsset = {
      ...base("v1.1.0", "github", githubDigest),
      asset: "handscroll-1.1.0-firefox.zip",
    };
    const noMerge = preferAuthoritativeRelease(base("v1.1.0", "gitee"), diffAsset);
    expect(noMerge.info.digest).toBeNull();
  });

  it("同版本镜像缺浏览器包而权威源完整 → 采用权威源", () => {
    const mirror = { ...base("v1.1.0", "gitee"), browser: "firefox" as const, mismatch: true };
    const auth = {
      ...base("v1.1.0", "github", "d".repeat(64)),
      browser: "firefox" as const,
      asset: "handscroll-1.1.0-firefox.zip",
      mismatch: false,
    };
    const picked = preferAuthoritativeRelease(mirror, auth);
    expect(picked.info.source).toBe("github");
    expect(picked.info.mismatch).toBe(false);
    expect(picked.note).toBeNull();
  });

  it("镜像版本高于权威源时附带告警说明", () => {
    const picked = preferAuthoritativeRelease(base("v1.3.0", "gitee"), base("v1.1.0", "github"));
    expect(picked.info.source).toBe("gitee");
    expect(picked.note).toContain("高于权威源 GitHub");
  });
});

describe("本地磁盘 manifest 版本比对", () => {
  it("parseManifestVersion 只接受合法版本号", () => {
    expect(parseManifestVersion({ version: "1.2.15" })).toBe("v1.2.15");
    expect(parseManifestVersion({ version: "v1.2.16" })).toBe("v1.2.16");
    expect(parseManifestVersion({ version: "dev" })).toBeNull();
    expect(parseManifestVersion({})).toBeNull();
    expect(parseManifestVersion(null)).toBeNull();
  });

  it("pendingReloadVersion 只在磁盘版本与运行版本不同时返回磁盘版本", () => {
    expect(pendingReloadVersion("v1.2.8", "v1.2.15")).toBe("v1.2.15");
    expect(pendingReloadVersion("v1.2.15", "v1.2.8")).toBe("v1.2.8");
    expect(pendingReloadVersion("v1.2.15", "v1.2.15")).toBeNull();
    expect(pendingReloadVersion("1.2.15", "v1.2.15")).toBeNull();
    expect(pendingReloadVersion("v1.2.15", null)).toBeNull();
    expect(pendingReloadVersion("v1.2.15", "bad")).toBeNull();
  });
});
