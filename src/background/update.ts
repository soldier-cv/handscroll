import { MSG, send } from "../shared/messages";
import type { BrowserKind, ReleaseInfo, UpdateSource, UpdateStatus } from "../shared/update";
import {
  GITEE_LATEST_API,
  GITEE_RELEASES_PAGE,
  GITHUB_LATEST_API,
  GITHUB_LATEST_PAGE,
  GITHUB_RELEASES_PAGE,
  UPDATE_ORIGINS,
  assetName,
  buildDownloadCommand,
  detectBrowser,
  initialUpdateStatus,
  isNewer,
  parseReleaseDto,
  parseTagFromReleaseUrl,
} from "../shared/update";

const STORAGE_KEY = "updateStatus";
const CACHE_MS = 6 * 60 * 60 * 1000;
/** 单条 API 的超时。三级通道串行，最坏 6s + 3s + 6s，总有一个终态。 */
const API_TIMEOUT_MS = 6000;
/** 镜像说「已是最新」时的 GitHub 复核：只用来证伪，失败就维持原结论。 */
const PROBE_TIMEOUT_MS = 3000;

function currentVersion(): string {
  return `v${chrome.runtime.getManifest().version}`;
}

function currentBrowser(): BrowserKind {
  return detectBrowser(navigator.userAgent);
}

async function readStatus(): Promise<UpdateStatus> {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const cached = stored[STORAGE_KEY] as Partial<UpdateStatus> | undefined;
  const browser = currentBrowser();
  const base = initialUpdateStatus(currentVersion(), browser);
  // 旧版缓存来自已下线的内网端点；留着会显示一条打不开的下载命令。
  const legacy = `${cached?.guide ?? ""}${cached?.command ?? ""}`.includes("100.64.0.88");
  const merged: UpdateStatus = legacy
    ? base
    : { ...base, ...cached, current: currentVersion(), browser };

  // 扩展文件已被换成新版，但缓存还是升级前那次「有新版本 vX」的结论 ——
  // 不重算的话，升级后会一直显示「有新版本 v1.2.4（当前 v1.2.4）」。
  if (merged.state === "available" && merged.remote && !isNewer(merged.remote, merged.current)) {
    return { ...merged, state: "latest", remote: merged.current, command: null, reason: null };
  }
  return merged;
}

async function writeStatus(next: UpdateStatus): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  void send(MSG.UPDATE_CHANGED, next);
}

/** 权限是按需的：没授予就明确告诉用户去点「检查更新」，绝不静默发请求。 */
async function hasPermission(): Promise<boolean> {
  return chrome.permissions.contains({ origins: UPDATE_ORIGINS });
}

export async function updateStatus(): Promise<UpdateStatus> {
  return readStatus();
}

/** 一次只读 GET + 严格校验。带超时，避免后台检查永远停在「正在检查」。 */
async function fetchRelease(
  url: string,
  source: UpdateSource,
  timeoutMs: number,
  browser: BrowserKind,
): Promise<ReleaseInfo> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      cache: "no-store",
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const info = parseReleaseDto(await response.json(), source, browser);
    if (!info) throw new Error("Release 响应格式不对");
    return info;
  } finally {
    clearTimeout(timer);
  }
}

/** 两条 API 都不通时的兜底：只用 HTML 与 302，完全不碰 API 限流。 */
async function tagFromGithubPage(browser: BrowserKind): Promise<ReleaseInfo> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  try {
    const response = await fetch(GITHUB_LATEST_PAGE, {
      cache: "no-store",
      signal: controller.signal,
      headers: { Accept: "text/html,application/xhtml+xml" },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const version = parseTagFromReleaseUrl(response.url);
    if (!version) throw new Error("Releases 页面里读不到 tag");
    const name = assetName(version, "chrome");
    return {
      version,
      tag: version,
      notes: "",
      source: "page",
      browser,
      mismatch: browser !== "chrome",
      command: buildDownloadCommand(version, "github", name),
      guide: GITHUB_RELEASES_PAGE,
    };
  } finally {
    clearTimeout(timer);
  }
}

function finish(info: ReleaseInfo, previous: UpdateStatus): UpdateStatus {
  return {
    state: isNewer(info.version, currentVersion()) ? "available" : "latest",
    current: currentVersion(),
    remote: info.version,
    source: info.source,
    browser: info.browser,
    // Firefox 适配完成前不发命令，免得给一条装不上的下载指令。
    command: info.mismatch ? null : info.command,
    guide: info.guide,
    notes: info.notes,
    checkedAt: Date.now(),
    reason: info.mismatch ? "当前 Release 只有 Chrome / Edge 版，Firefox 适配中" : null,
    notifiedVersion: previous.notifiedVersion,
  };
}

/**
 * 检查更新：只读 GET，不上传任何内容。
 * force=false 时 6 小时内复用缓存；force=true 是用户点「立即检查」。
 *
 * 渠道顺序照 feisuo：Gitee API → GitHub API → GitHub Releases 页面。
 * Gitee 是镜像且同步是 continue-on-error，所以它说「已是最新」时要用
 * GitHub 短超时复核；复核失败**维持**「已是最新」——拿不到证据不等于有更新。
 */
export async function checkForUpdate(force: boolean): Promise<UpdateStatus> {
  const previous = await readStatus();
  const browser = currentBrowser();
  if (!force && previous.checkedAt && Date.now() - previous.checkedAt < CACHE_MS) {
    return previous;
  }
  if (!(await hasPermission())) {
    const next: UpdateStatus = {
      ...previous,
      state: "permission",
      checkedAt: Date.now(),
      reason: "需要先授权读取 GitHub / Gitee 的版本信息",
    };
    await writeStatus(next);
    return next;
  }

  await writeStatus({ ...previous, state: "checking", reason: null });
  try {
    // 1. Gitee 主通道：国内直连快。
    let gitee: ReleaseInfo | null = null;
    try {
      gitee = await fetchRelease(GITEE_LATEST_API, "gitee", API_TIMEOUT_MS, browser);
    } catch {
      // 主通道不可用，降级 GitHub。
    }
    if (gitee && isNewer(gitee.version, currentVersion())) {
      const next = finish(gitee, previous);
      await writeStatus(next);
      return next;
    }

    // 2. GitHub API：Gitee 说「已是最新」时是复核，Gitee 不通时是正式兜底。
    let github: ReleaseInfo | null = null;
    try {
      github = await fetchRelease(
        GITHUB_LATEST_API,
        "github",
        gitee ? PROBE_TIMEOUT_MS : API_TIMEOUT_MS,
        browser,
      );
    } catch {
      // 两条 API 都不通时还有页面兜底。
    }
    if (github && isNewer(github.version, currentVersion())) {
      const next = finish(github, previous);
      await writeStatus(next);
      return next;
    }

    // 3. 两条 API 都没给出可用结果 → Releases 页面兜底。
    if (!gitee && !github) {
      const next = finish(await tagFromGithubPage(browser), previous);
      await writeStatus(next);
      return next;
    }

    // 至少一条 API 成功但都没发现更新 → 已是最新。
    const authoritative = gitee ?? github!;
    const next = finish(authoritative, previous);
    await writeStatus(next);
    return next;
  } catch (error) {
    const next: UpdateStatus = {
      ...previous,
      state: "failed",
      checkedAt: Date.now(),
      reason: `检查失败：${String(error)}`,
      guide: GITEE_RELEASES_PAGE,
    };
    await writeStatus(next);
    return next;
  }
}
