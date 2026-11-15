import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkForUpdate, updateStatus } from "../src/background/update";

const store = new Map<string, unknown>();
let permitted = true;
let endpoint: unknown = null;
let fetchCount = 0;

const COMMAND = "iwr http://100.64.0.88:8088/res/handscroll/handscroll-release.zip -OutFile hs.zip";

function makeEndpoint(version: string) {
  return {
    package: "handscroll",
    version,
    built_at: "2026-11-15 12:00",
    updated_at: "2026-11-15 12:00",
    channel: "main",
    source: "https://github.com/soldier-cv/handscroll",
    release_notes: "/res/handscroll/CHANGELOG.md",
    downloads: {},
    update: { command: COMMAND, guide: "/res/handscroll/INSTALL.md" },
  };
}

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

vi.stubGlobal("fetch", async () => {
  fetchCount += 1;
  if (endpoint === null) throw new Error("端点不可达");
  return { ok: true, json: async () => endpoint };
});

beforeEach(() => {
  store.clear();
  permitted = true;
  endpoint = makeEndpoint("v1.1.0");
  fetchCount = 0;
});

describe("background.checkForUpdate", () => {
  it("没授权时明确返回 permission，一次网络请求都不发", async () => {
    permitted = false;
    const status = await checkForUpdate(true);
    expect(status.state).toBe("permission");
    expect(fetchCount).toBe(0);
  });

  it("有更高版本 → available，命令来自端点而不是硬编码", async () => {
    const status = await checkForUpdate(true);
    expect(status.state).toBe("available");
    expect(status.remote).toBe("v1.1.0");
    expect(status.command).toBe(COMMAND);
    expect(status.guide).toBe("http://100.64.0.88:8088/res/handscroll/INSTALL.md");
    expect(fetchCount).toBe(1);
  });

  it("同版本 → latest，不误报", async () => {
    endpoint = makeEndpoint("v1.0.0");
    const status = await checkForUpdate(true);
    expect(status.state).toBe("latest");
  });

  it("更低版本 → latest", async () => {
    endpoint = makeEndpoint("v0.9.0");
    expect((await checkForUpdate(true)).state).toBe("latest");
  });

  it("端点不可达 → failed 且带原因，状态可查", async () => {
    endpoint = null;
    const status = await checkForUpdate(true);
    expect(status.state).toBe("failed");
    expect(status.reason).toContain("检查失败");
    expect((await updateStatus()).state).toBe("failed");
  });

  it("畸形端点 → failed，不写半截状态", async () => {
    endpoint = { package: "zeroomega", version: "v9.9.9" };
    expect((await checkForUpdate(true)).state).toBe("failed");
  });

  it("6 小时内复用缓存，不重复发请求", async () => {
    await checkForUpdate(true);
    expect(fetchCount).toBe(1);
    const cached = await checkForUpdate(false);
    expect(cached.state).toBe("available");
    expect(fetchCount).toBe(1);
  });

  it("force=true 穿透缓存", async () => {
    await checkForUpdate(true);
    await checkForUpdate(true);
    expect(fetchCount).toBe(2);
  });
});
