import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkForUpdate, updateStatus } from "../src/background/update";
import { GITEE_LATEST_API, GITHUB_LATEST_API, GITHUB_LATEST_PAGE } from "../src/shared/update";

const store = new Map<string, unknown>();
let permitted = true;
/** null 表示这条渠道不可用（抛错），字符串表示它的最新 tag。 */
let giteeTag: string | null = "v1.1.0";
let githubTag: string | null = "v1.1.0";
let pageTag: string | null = null;
let calls: string[] = [];
let firefoxAsset = false;

const CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const FIREFOX_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0";
let ua = CHROME_UA;

vi.stubGlobal("navigator", {
  get userAgent() {
    return ua;
  },
});

const dto = (tag: string) => {
  const v = tag.replace(/^[vV]/, "");
  return {
    tag_name: tag,
    body: "版本说明",
    assets: [
      { name: `handscroll-${v}-chrome.zip` },
      ...(firefoxAsset ? [{ name: `handscroll-${v}-firefox.zip` }] : []),
    ],
  };
};

vi.stubGlobal("chrome", {
  runtime: {
    getManifest: () => ({ version: "1.0.0" }),
    sendMessage: async () => null,
  },
  storage: {
    local: {
      get: async (key: string) => ({ [key]: store.get(key) }),
      set: async (value: Record<string, unknown>) => {
        for (const [key, entry] of Object.entries(value)) store.set(key, entry);
      },
    },
  },
  permissions: { contains: async () => permitted },
});

vi.stubGlobal("fetch", async (url: string) => {
  calls.push(url);
  if (url === GITEE_LATEST_API) {
    if (!giteeTag) throw new Error("Gitee 不可达");
    return { ok: true, json: async () => dto(giteeTag!) };
  }
  if (url === GITHUB_LATEST_API) {
    if (!githubTag) throw new Error("GitHub 不可达");
    return { ok: true, json: async () => dto(githubTag!) };
  }
  if (url === GITHUB_LATEST_PAGE) {
    if (!pageTag) throw new Error("页面不可达");
    return { ok: true, url: `https://github.com/soldier-cv/handscroll/releases/tag/${pageTag}` };
  }
  throw new Error(`未预期的 URL: ${url}`);
});

beforeEach(() => {
  store.clear();
  permitted = true;
  giteeTag = "v1.1.0";
  githubTag = "v1.1.0";
  pageTag = null;
  calls = [];
  ua = CHROME_UA;
  firefoxAsset = false;
});

describe("background.checkForUpdate", () => {
  it("没授权时明确返回 permission，一次网络请求都不发", async () => {
    permitted = false;
    const status = await checkForUpdate(true);
    expect(status.state).toBe("permission");
    expect(calls).toHaveLength(0);
  });

  it("Gitee 有更高版本 → available，不打扰 GitHub", async () => {
    const status = await checkForUpdate(true);
    expect(status.state).toBe("available");
    expect(status.remote).toBe("v1.1.0");
    expect(status.source).toBe("gitee");
    expect(status.command).toContain("gitee.com/huaxudong/handscroll");
    expect(calls).toEqual([GITEE_LATEST_API]);
  });

  it("Gitee 镜像落后 → 用 GitHub 复核纠正，来源标成 github", async () => {
    giteeTag = "v1.0.0";
    githubTag = "v1.2.0";
    const status = await checkForUpdate(true);
    expect(status.state).toBe("available");
    expect(status.remote).toBe("v1.2.0");
    expect(status.source).toBe("github");
    expect(calls).toEqual([GITEE_LATEST_API, GITHUB_LATEST_API]);
  });

  it("Gitee 说已是最新、GitHub 复核失败 → 维持已是最新", async () => {
    giteeTag = "v1.0.0";
    githubTag = null;
    const status = await checkForUpdate(true);
    expect(status.state).toBe("latest");
    expect(status.source).toBe("gitee");
    expect(calls).toEqual([GITEE_LATEST_API, GITHUB_LATEST_API]);
  });

  it("Gitee 不可用、GitHub 有更新 → available", async () => {
    giteeTag = null;
    githubTag = "v1.1.0";
    const status = await checkForUpdate(true);
    expect(status.state).toBe("available");
    expect(status.source).toBe("github");
    expect(calls).toEqual([GITEE_LATEST_API, GITHUB_LATEST_API]);
  });

  it("两条 API 都不通 → Releases 页面兜底", async () => {
    giteeTag = null;
    githubTag = null;
    pageTag = "v1.3.0";
    const status = await checkForUpdate(true);
    expect(status.state).toBe("available");
    expect(status.remote).toBe("v1.3.0");
    expect(status.source).toBe("page");
    expect(calls).toEqual([GITEE_LATEST_API, GITHUB_LATEST_API, GITHUB_LATEST_PAGE]);
  });

  it("两条 API 都已是最新 → latest", async () => {
    giteeTag = "v0.9.0";
    githubTag = "v0.9.0";
    expect((await checkForUpdate(true)).state).toBe("latest");
  });

  it("三渠道全失败 → failed 且带原因，状态可查", async () => {
    giteeTag = null;
    githubTag = null;
    const status = await checkForUpdate(true);
    expect(status.state).toBe("failed");
    expect(status.reason).toContain("检查失败");
    expect((await updateStatus()).state).toBe("failed");
  });

  it("畸形 tag → failed，不写半截状态", async () => {
    giteeTag = "nightly";
    githubTag = "nightly";
    expect((await checkForUpdate(true)).state).toBe("failed");
  });

  it("忽略旧版内网端点的缓存，不展示失效的下载命令", async () => {
    store.set("updateStatus", {
      state: "available",
      remote: "v9.9.9",
      command: "iwr http://100.64.0.88:8088/res/handscroll/handscroll-release.zip",
      guide: "http://100.64.0.88:8088/res/handscroll/INSTALL.md",
      checkedAt: Date.now(),
    });
    const status = await updateStatus();
    expect(status.state).toBe("unknown");
    expect(status.command).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("状态里记录判别出的浏览器", async () => {
    const status = await checkForUpdate(true);
    expect(status.browser).toBe("chrome");
  });

  it("Firefox 且 Release 只有 Chrome 包 → 报更新但不给命令", async () => {
    ua = FIREFOX_UA;
    const status = await checkForUpdate(true);
    expect(status.state).toBe("available");
    expect(status.browser).toBe("firefox");
    expect(status.command).toBeNull();
    expect(status.reason).toContain("Firefox");
  });

  it("Firefox 且有专属包 → 命令指向 firefox 资产", async () => {
    ua = FIREFOX_UA;
    firefoxAsset = true;
    const status = await checkForUpdate(true);
    expect(status.browser).toBe("firefox");
    expect(status.command).toContain("handscroll-1.1.0-firefox.zip");
    expect(status.reason).toBeNull();
  });

  it("升级后缓存里旧的「有新版本」结论要重算成已是最新", async () => {
    store.set("updateStatus", {
      state: "available",
      remote: "v1.0.0",
      current: "v1.0.0",
      command: "iwr 旧命令",
      guide: "https://gitee.com/huaxudong/handscroll/releases",
      checkedAt: Date.now(),
      source: "gitee",
      browser: "chrome",
    });
    const status = await updateStatus();
    expect(status.state).toBe("latest");
    expect(status.command).toBeNull();
    expect(status.remote).toBe("v1.0.0");
  });

  it("缓存里的目标版本比当前还低，也是已是最新", async () => {
    store.set("updateStatus", {
      state: "available",
      remote: "v0.9.0",
      current: "v0.9.0",
      checkedAt: Date.now(),
    });
    expect((await updateStatus()).state).toBe("latest");
  });

  it("6 小时内复用缓存，不重复发请求", async () => {
    await checkForUpdate(true);
    expect(calls).toHaveLength(1);
    const cached = await checkForUpdate(false);
    expect(cached.state).toBe("available");
    expect(calls).toHaveLength(1);
  });

  it("force=true 穿透缓存", async () => {
    await checkForUpdate(true);
    await checkForUpdate(true);
    expect(calls).toHaveLength(2);
  });
});
