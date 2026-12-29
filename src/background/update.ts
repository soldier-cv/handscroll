import { MSG, send } from "../shared/messages";
import type { ReloadReply, SessionState } from "../shared/messages";
import type { BrowserKind, ReleaseInfo, UpdateSource, UpdateStatus } from "../shared/update";
import {
  GITEE_LATEST_API,
  GITEE_RELEASES_PAGE,
  GITHUB_LATEST_API,
  GITHUB_LATEST_PAGE,
  GITHUB_RELEASES_PAGE,
  UPDATE_CACHE_MS,
  UPDATE_ORIGINS,
  assetName,
  buildDownloadCommand,
  detectBrowser,
  initialUpdateStatus,
  isNewer,
  parseReleaseDto,
  parseTagFromReleaseUrl,
  preferAuthoritativeRelease,
  reconcileUpdateStatus,
  releaseAssetUrl,
} from "../shared/update";

const STORAGE_KEY = "updateStatus";
/** 点「重载扩展」前写下此标记；新进程启动后消费一次并重新打开设置页，避免用户以为扩展被关掉了。 */
export const REOPEN_OPTIONS_KEY = "reopenOptionsAfterReload";
/** 单条 API 的超时。含附件 HEAD 探测（4s）与复核（3s），串行最坏约 17s–22s，总有一个终态。 */
const API_TIMEOUT_MS = 6000;
/** 镜像有结论时的 GitHub 复核：权威源更高就采用；失败维持镜像结论。 */
const PROBE_TIMEOUT_MS = 3000;
/** 附件 HEAD 探测的超时：只用来发现「包已被清理」，不阻塞检查。 */
const ASSET_TIMEOUT_MS = 4000;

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

  // 检查卡死、升级后仍显示「有新版本」、结论过期，都在这一个函数里改判。
  return reconcileUpdateStatus(merged, currentVersion());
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

/** 启动时检查是否刚由设置页发起过重载；先删标记再返回，避免异常时循环弹窗。 */
export async function consumeReopenOptionsFlag(): Promise<boolean> {
  const stored = await chrome.storage.local.get(REOPEN_OPTIONS_KEY);
  if (!stored[REOPEN_OPTIONS_KEY]) return false;
  await chrome.storage.local.remove(REOPEN_OPTIONS_KEY);
  return true;
}

/**
 * 发起扩展重载以载入磁盘上已覆盖的新文件。
 * 若当前有采集 / 录制 / 倒计时等活跃任务则拒绝，避免把进行中的结果丢掉。
 */
export async function reloadExtension(
  state: SessionState,
  scheduleReload: (fn: () => void) => void = (fn) => {
    setTimeout(fn, 50);
  },
): Promise<ReloadReply> {
  if (state !== "idle") {
    return { ok: false, reason: "正在进行截图或录制，请先完成或取消后再重载" };
  }
  await chrome.storage.local.set({ [REOPEN_OPTIONS_KEY]: true });
  scheduleReload(() => chrome.runtime.reload());
  return { ok: true };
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
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("请求超时");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 两版之间的 gap：Gitee 有 1GB 总配额，历史附件会被清掉；镜像也可能只同步了 Release
 * 而漏了附件。拿到「有更新」时先 HEAD 一下包地址，404 就换另一条渠道，绝不把死链给人。
 * 405 / 403 / 网络错误按「验不了」处理 —— 拿不到证据不等于包不在。
 */
async function artifactReachable(url: string): Promise<"ok" | "missing" | "unknown"> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ASSET_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "HEAD",
      cache: "no-store",
      signal: controller.signal,
    });
    if (response.ok) return "ok";
    if (response.status === 404 || response.status === 410) return "missing";
    return "unknown";
  } catch {
    return "unknown";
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
      asset: name,
      assetUrl: releaseAssetUrl(version, "github", name),
      digest: null,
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

async function finishAndSave(info: ReleaseInfo, previous: UpdateStatus): Promise<UpdateStatus> {
  const next = finish(info, previous);
  await writeStatus(next);
  return next;
}

/**
 * 检查更新：只读 GET，不上传任何内容。
 * force=false 时 6 小时内复用缓存；force=true 是用户点「立即检查」。
 *
 * 渠道顺序照 feisuo：Gitee API → GitHub API → GitHub Releases 页面。
 * Gitee 是镜像且同步可能滞后，所以无论它报「有更新」还是「已是最新」，
 * 都要用 GitHub 短超时复核；权威源更高就采用权威源，复核失败维持镜像结论并标明仅确认到的来源。
 * 拿到「有更新」还要验包：附件被清 / 只同步了 Release 没同步附件时，换另一条渠道。
 */
export async function checkForUpdate(force: boolean): Promise<UpdateStatus> {
  const previous = await readStatus();
  const browser = currentBrowser();
  if (!force && previous.checkedAt && Date.now() - previous.checkedAt < UPDATE_CACHE_MS) {
    return previous;
  }
  if (!(await hasPermission())) {
    const next: UpdateStatus = {
      ...previous,
      state: "permission",
      // 旧命令指向的附件可能已经被清理，授权失败时不再展示它。
      command: null,
      checkedAt: Date.now(),
      reason: "需要先授权读取 GitHub / Gitee 的版本信息",
    };
    await writeStatus(next);
    return next;
  }

  await writeStatus({ ...previous, state: "checking", reason: null });
  try {
    /** 有更新但附件 404 的渠道，用于给出准确的失败原因。 */
    const gone: string[] = [];

    // 1. Gitee 主通道：国内直连快。
    let gitee: ReleaseInfo | null = null;
    try {
      gitee = await fetchRelease(GITEE_LATEST_API, "gitee", API_TIMEOUT_MS, browser);
    } catch {
      // 主通道不可用，降级 GitHub。
    }

    let giteeAvailable: ReleaseInfo | null = null;
    if (gitee && isNewer(gitee.version, currentVersion())) {
      if ((await artifactReachable(gitee.assetUrl)) !== "missing") {
        giteeAvailable = gitee;
      } else {
        gone.push(`Gitee ${gitee.version}`);
      }
    }

    // 2. GitHub：Gitee 已给出有效结论（有可用包或已是最新）时用短超时复核；
    //    Gitee 失败或附件 404 需走正式兜底时给足 API_TIMEOUT_MS。
    const giteeHasConclusion =
      giteeAvailable !== null || (gitee !== null && !isNewer(gitee.version, currentVersion()));
    let github: ReleaseInfo | null = null;
    let probeError: string | null = null;
    try {
      github = await fetchRelease(
        GITHUB_LATEST_API,
        "github",
        giteeHasConclusion ? PROBE_TIMEOUT_MS : API_TIMEOUT_MS,
        browser,
      );
    } catch (error) {
      probeError = error instanceof Error ? error.message : String(error);
    }

    // 镜像已给出可用新版本：与「已是最新」对称，限时对照权威源。
    if (giteeAvailable) {
      const preferred = preferAuthoritativeRelease(giteeAvailable, github, probeError);
      if (preferred.info !== giteeAvailable && preferred.info.source !== "gitee") {
        if ((await artifactReachable(preferred.info.assetUrl)) !== "missing") {
          return await finishAndSave(preferred.info, previous);
        }
        // 权威源更高或更完整但附件缺失：仍把镜像可用版本交给用户并说明原因。
        const fallback = finish(giteeAvailable, previous);
        const note = `GitHub ${preferred.info.version} 安装包暂不可用，当前仅提供 Gitee ${giteeAvailable.version}`;
        fallback.reason = fallback.reason ? `${fallback.reason}；${note}` : note;
        await writeStatus(fallback);
        return fallback;
      }
      const next = finish(preferred.info, previous);
      if (preferred.note && next.state === "available") {
        next.reason = next.reason ? `${next.reason}；${preferred.note}` : preferred.note;
      }
      await writeStatus(next);
      return next;
    }

    if (github && isNewer(github.version, currentVersion())) {
      if ((await artifactReachable(github.assetUrl)) !== "missing") {
        return await finishAndSave(github, previous);
      }
      gone.push(`GitHub ${github.version}`);
    }

    // 3. 两条 API 都没给出可用结果 → Releases 页面兜底。
    if (!gitee && !github) {
      const page = await tagFromGithubPage(browser);
      if (!isNewer(page.version, currentVersion())) {
        // 发布页也没有比当前更新的版本：直接按「已是最新」收尾，
        // 不能因为更早版本的附件被清理就报检查失败。
        return await finishAndSave(page, previous);
      }
      if ((await artifactReachable(page.assetUrl)) === "missing") {
        gone.push(`GitHub 发布页 ${page.version}`);
      } else {
        return await finishAndSave(page, previous);
      }
    }

    if (gone.length) {
      throw new Error(`${gone.join(" / ")} 的安装包已不在（可能被清理），请打开下载页确认`);
    }

    // 至少一条 API 成功但都没发现更新 → 已是最新。
    const authoritative = gitee ?? github!;
    const latest = finish(authoritative, previous);
    if (gitee && !github && probeError) {
      const note = `仅确认到 Gitee；GitHub 复核未完成：${probeError}`;
      latest.reason = latest.reason ? `${latest.reason}；${note}` : note;
    }
    await writeStatus(latest);
    return latest;
  } catch (error) {
    const next: UpdateStatus = {
      ...previous,
      state: "failed",
      // 失败时不复用上次记住的命令：它指向的附件可能已经不在了。
      command: null,
      checkedAt: Date.now(),
      reason: `检查失败：${String(error)}`,
      guide: GITEE_RELEASES_PAGE,
    };
    await writeStatus(next);
    return next;
  }
}
