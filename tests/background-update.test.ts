import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  REOPEN_OPTIONS_KEY,
  checkForUpdate,
  consumeReopenOptionsFlag,
  reloadExtension,
  updateStatus,
} from "../src/background/update";
import {
  GITEE_LATEST_API,
  GITEE_RELEASES_PAGE,
  GITHUB_LATEST_API,
  GITHUB_LATEST_PAGE,
} from "../src/shared/update";

const store = new Map<string, unknown>();
let permitted = true;
/** null 表示这条渠道不可用（抛错），字符串表示它的最新 tag。 */
let giteeTag: string | null = "v1.1.0";
let githubTag: string | null = "v1.1.0";
let pageTag: string | null = null;
let calls: string[] = [];
let firefoxAsset = false;
/** 附件 HEAD 探测：默认 200；放进 set 的地址返回 404。 */
let missingAssets = new Set<string>();
/** 非 404 的 HEAD 状态（例如 405），默认 200。 */
let headStatus = 200;
let headCalls: string[] = [];

const assetUrl = (source: "gitee" | "github", tag: string) =>
  source === "gitee"
    ? `https://gitee.com/huaxudong/handscroll/releases/download/${tag}/handscroll-${tag.replace(/^v/, "")}-chrome.zip`
    : `https://github.com/soldier-cv/handscroll/releases/download/${tag}/handscroll-${tag.replace(/^v/, "")}-chrome.zip`;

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

let githubDigest: string | null = null;

const dto = (tag: string, digest: string | null = null) => {
  const v = tag.replace(/^[vV]/, "");
  return {
    tag_name: tag,
    body: "版本说明",
    assets: [
      { name: `handscroll-${v}-chrome.zip`, ...(digest ? { digest: `sha256:${digest}` } : {}) },
      ...(firefoxAsset
        ? [
            {
              name: `handscroll-${v}-firefox.zip`,
              ...(digest ? { digest: `sha256:${digest}` } : {}),
            },
          ]
        : []),
    ],
  };
};

let reloadCalls = 0;

vi.stubGlobal("chrome", {
  runtime: {
    getManifest: () => ({ version: "1.0.0" }),
    sendMessage: async () => null,
    reload: () => {
      reloadCalls += 1;
    },
  },
  storage: {
    local: {
      get: async (key: string) => ({ [key]: store.get(key) }),
      set: async (value: Record<string, unknown>) => {
        for (const [key, entry] of Object.entries(value)) store.set(key, entry);
      },
      remove: async (key: string) => {
        store.delete(key);
      },
    },
  },
  permissions: { contains: async () => permitted },
});

vi.stubGlobal("fetch", async (url: string, init?: { method?: string }) => {
  if (init?.method === "HEAD") {
    headCalls.push(url);
    if (missingAssets.has(url)) return { ok: false, status: 404 };
    return { ok: headStatus >= 200 && headStatus < 300, status: headStatus };
  }
  calls.push(url);
  if (url === GITEE_LATEST_API) {
    if (!giteeTag) throw new Error("Gitee 不可达");
    return { ok: true, json: async () => dto(giteeTag!) };
  }
  if (url === GITHUB_LATEST_API) {
    if (!githubTag) throw new Error("GitHub 不可达");
    return { ok: true, json: async () => dto(githubTag!, githubDigest) };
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
  missingAssets = new Set();
  headStatus = 200;
  headCalls = [];
  githubDigest = null;
  reloadCalls = 0;
});

describe("background.checkForUpdate", () => {
  it("没授权时明确返回 permission，一次网络请求都不发", async () => {
    permitted = false;
    const status = await checkForUpdate(true);
    expect(status.state).toBe("permission");
    expect(calls).toHaveLength(0);
  });

  it("Gitee 有更高版本且 GitHub 同版本 → available，来源仍是 gitee，会短超时复核", async () => {
    const status = await checkForUpdate(true);
    expect(status.state).toBe("available");
    expect(status.remote).toBe("v1.1.0");
    expect(status.source).toBe("gitee");
    expect(status.command).toContain("gitee.com/huaxudong/handscroll");
    expect(status.reason).toBeNull();
    expect(calls).toEqual([GITEE_LATEST_API, GITHUB_LATEST_API]);
  });

  it("Gitee 高于本机但仍落后 GitHub → 采用权威源", async () => {
    giteeTag = "v1.1.0";
    githubTag = "v1.2.0";
    const status = await checkForUpdate(true);
    expect(status.state).toBe("available");
    expect(status.remote).toBe("v1.2.0");
    expect(status.source).toBe("github");
    expect(status.command).toContain("github.com/soldier-cv/handscroll");
    expect(calls).toEqual([GITEE_LATEST_API, GITHUB_LATEST_API]);
  });

  it("Gitee 有更新、GitHub 复核失败 → 维持 Gitee 并标明仅确认到的来源", async () => {
    githubTag = null;
    const status = await checkForUpdate(true);
    expect(status.state).toBe("available");
    expect(status.remote).toBe("v1.1.0");
    expect(status.source).toBe("gitee");
    expect(status.reason).toContain("仅确认到 Gitee");
    expect(calls).toEqual([GITEE_LATEST_API, GITHUB_LATEST_API]);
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

  it("Gitee 说已是最新、GitHub 复核失败 → 维持已是最新并标明仅确认到 Gitee", async () => {
    giteeTag = "v1.0.0";
    githubTag = null;
    const status = await checkForUpdate(true);
    expect(status.state).toBe("latest");
    expect(status.source).toBe("gitee");
    expect(status.reason).toContain("仅确认到 Gitee");
    expect(calls).toEqual([GITEE_LATEST_API, GITHUB_LATEST_API]);
  });

  it("端到端：同版本且 GitHub 带 digest → 并进 Gitee 下载命令", async () => {
    githubDigest = "e".repeat(64);
    const status = await checkForUpdate(true);
    expect(status.state).toBe("available");
    expect(status.source).toBe("gitee");
    expect(status.command).toContain("gitee.com/huaxudong/handscroll");
    expect(status.command).toContain(`$h='${githubDigest}'`);
  });

  it("GitHub 版本更高但附件 404 → 回退 Gitee 并写明原因", async () => {
    giteeTag = "v1.1.0";
    githubTag = "v1.2.0";
    missingAssets.add(assetUrl("github", "v1.2.0"));
    const status = await checkForUpdate(true);
    expect(status.state).toBe("available");
    expect(status.source).toBe("gitee");
    expect(status.remote).toBe("v1.1.0");
    expect(status.reason).toContain("GitHub v1.2.0 安装包暂不可用");
  });

  it("Firefox 缺包且 GitHub 复核失败 → 保留适配中说明并拼接来源备注", async () => {
    ua = FIREFOX_UA;
    githubTag = null;
    const status = await checkForUpdate(true);
    expect(status.state).toBe("available");
    expect(status.command).toBeNull();
    expect(status.reason).toContain("Firefox");
    expect(status.reason).toContain("仅确认到 Gitee");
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
    expect(calls).toHaveLength(2);
    const cached = await checkForUpdate(false);
    expect(cached.state).toBe("available");
    expect(calls).toHaveLength(2);
  });

  it("force=true 穿透缓存", async () => {
    await checkForUpdate(true);
    await checkForUpdate(true);
    expect(calls).toHaveLength(4);
  });
});

describe("background：附件被清理 / 检查卡死 / 结论过期", () => {
  it("Gitee 有更新但附件 404 → 改用 GitHub 同版本，命令指向 GitHub", async () => {
    missingAssets.add(assetUrl("gitee", "v1.1.0"));

    const status = await checkForUpdate(true);
    expect(status.state).toBe("available");
    expect(status.remote).toBe("v1.1.0");
    expect(status.source).toBe("github");
    expect(status.command).toContain(
      "https://github.com/soldier-cv/handscroll/releases/download/v1.1.0/",
    );
    expect(headCalls).toEqual([assetUrl("gitee", "v1.1.0"), assetUrl("github", "v1.1.0")]);
  });

  it("Gitee 与 GitHub 的附件都不在了 → failed，不把死链交给用户", async () => {
    missingAssets.add(assetUrl("gitee", "v1.1.0"));
    missingAssets.add(assetUrl("github", "v1.1.0"));

    const status = await checkForUpdate(true);
    expect(status.state).toBe("failed");
    expect(status.reason).toContain("安装包已不在");
    expect(status.command).toBeNull();
  });

  it("服务端不支持 HEAD（405）→ 按「验不了」处理，不误报缺包", async () => {
    headStatus = 405;

    const status = await checkForUpdate(true);
    expect(status.state).toBe("available");
    expect(status.source).toBe("gitee");
  });

  it("状态卡在 checking（检查中途被关掉）→ 读出来是 unknown，按钮可再点", async () => {
    store.set("updateStatus", {
      state: "checking",
      current: "v1.0.0",
      remote: null,
      command: null,
      guide: GITEE_RELEASES_PAGE,
      checkedAt: Date.now(),
      source: "gitee",
      browser: "chrome",
    });
    const status = await updateStatus();
    expect(status.state).toBe("unknown");
    expect(status.reason).toContain("重新检查");
    expect(calls).toHaveLength(0);
  });

  it("结论超过 6 小时 → stale，旧命令不再暴露", async () => {
    store.set("updateStatus", {
      state: "available",
      current: "v1.0.0",
      remote: "v1.2.0",
      command: "iwr 三天前的命令",
      guide: GITEE_RELEASES_PAGE,
      checkedAt: Date.now() - 7 * 60 * 60 * 1000,
      source: "gitee",
      browser: "chrome",
    });
    const status = await updateStatus();
    expect(status.state).toBe("stale");
    expect(status.command).toBeNull();
    expect(status.reason).toContain("超过 6 小时");
  });

  it("检查失败时清掉上次记住的命令", async () => {
    store.set("updateStatus", {
      state: "available",
      current: "v1.0.0",
      remote: "v1.1.0",
      command: "iwr 上次的命令",
      guide: GITEE_RELEASES_PAGE,
      checkedAt: Date.now(),
      source: "gitee",
      browser: "chrome",
    });
    giteeTag = null;
    githubTag = null;
    pageTag = null;

    const status = await checkForUpdate(true);
    expect(status.state).toBe("failed");
    expect(status.command).toBeNull();
  });

  it("发布页版本不比当前新时，不因更早版本附件被清理而误报失败", async () => {
    giteeTag = null;
    githubTag = null;
    pageTag = "v1.0.0";
    // 更早版本的附件已经不在了，但页面读到的 tag 并不比已装版本新
    missingAssets.add(assetUrl("github", "v1.0.0"));

    const status = await checkForUpdate(true);
    expect(status.state).toBe("latest");
    expect(status.remote).toBe("v1.0.0");
    expect(status.reason).toBeNull();
    expect(headCalls).toHaveLength(0);
  });

  it("下载命令按版本命名临时包、失败即停，不再复用固定 hs.zip", async () => {
    const status = await checkForUpdate(true);
    expect(status.command).toContain("-ErrorAction Stop");
    expect(status.command).toContain("hs-1.1.0.zip");
    expect(status.command).not.toContain("hs.zip");
    expect(status.command).toContain("catch{");
  });
});

describe("background：重载扩展与自动重开设置页", () => {
  it("活跃任务期间拒绝重载，不写重开标记也不调 reload", async () => {
    for (const active of [
      "starting",
      "selecting",
      "capturing",
      "countdown",
      "recording",
      "paused",
      "saving",
    ] as const) {
      const reply = await reloadExtension(active, (fn) => fn());
      expect(reply.ok).toBe(false);
      expect(reply.reason).toContain("正在进行截图或录制");
    }
    expect(store.has(REOPEN_OPTIONS_KEY)).toBe(false);
    expect(reloadCalls).toBe(0);
  });

  it("空闲时写入重开标记并触发 runtime.reload", async () => {
    const reply = await reloadExtension("idle", (fn) => fn());
    expect(reply).toEqual({ ok: true });
    expect(store.get(REOPEN_OPTIONS_KEY)).toBe(true);
    expect(reloadCalls).toBe(1);
  });

  it("consumeReopenOptionsFlag 只消费一次，避免循环打开设置页", async () => {
    expect(await consumeReopenOptionsFlag()).toBe(false);
    store.set(REOPEN_OPTIONS_KEY, true);
    expect(await consumeReopenOptionsFlag()).toBe(true);
    expect(store.has(REOPEN_OPTIONS_KEY)).toBe(false);
    expect(await consumeReopenOptionsFlag()).toBe(false);
  });
});
