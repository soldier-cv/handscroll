/**
 * 升级检查：只读地查询 GitHub / Gitee Releases 元数据，Gitee 优先、GitHub 降级。
 *
 * 边界（AGENTS.md 硬规则 1）：不做云服务 —— 不上传任何画面 / 音频 / 结果、
 * 不做账号 / 同步 / 遥测。这里只有只读 GET，取回几百字节的版本元数据；
 * 主机权限走 optional_host_permissions，用户点「检查更新」时才授予，
 * 默认安装是零网络权限。
 *
 * 未打包 MV3 扩展不能静默自更新：查到新版本后给出下载命令与下载页，
 * 由人下载、解压到固定目录并「重载扩展」。
 */

export const GITHUB_OWNER = "soldier-cv";
export const GITHUB_REPO = "handscroll";
export const GITEE_OWNER = "huaxudong";
export const GITEE_REPO = "handscroll";

export const GITEE_LATEST_API = `https://gitee.com/api/v5/repos/${GITEE_OWNER}/${GITEE_REPO}/releases/latest`;
export const GITHUB_LATEST_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
export const GITHUB_LATEST_PAGE = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
export const GITEE_RELEASES_PAGE = `https://gitee.com/${GITEE_OWNER}/${GITEE_REPO}/releases`;
export const GITHUB_RELEASES_PAGE = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;

/** 只申请这三个只读主机；没有 <all_urls>，默认安装零网络权限。 */
export const UPDATE_ORIGINS = [
  "https://gitee.com/*",
  "https://api.github.com/*",
  "https://github.com/*",
];

export type UpdateSource = "gitee" | "github" | "page";

/** 当前只发布 Chromium 构建；Firefox 适配完成前，FireFox 用户拿不到可用命令。 */
export type BrowserKind = "chrome" | "firefox";

/** 用 UA 判别浏览器；getBrowserInfo() 只有 Chromium 有，不能当唯一判据。 */
export function detectBrowser(userAgent: string): BrowserKind {
  return /Firefox\//i.test(userAgent) ? "firefox" : "chrome";
}

/** 从某条渠道解析出来的版本信息；URL 全部由本地的固定仓库拼出，不采信响应里的链接。 */
export interface ReleaseInfo {
  version: string;
  tag: string;
  notes: string;
  source: UpdateSource;
  browser: BrowserKind;
  /** 实际选中的资产名；与当前浏览器不一致时为 true（Firefox 适配前会发生）。 */
  mismatch: boolean;
  command: string;
  guide: string;
}

export type UpdateState = "unknown" | "checking" | "latest" | "available" | "failed" | "permission";

export interface UpdateStatus {
  state: UpdateState;
  /** 当前已安装版本，取自 chrome.runtime.getManifest().version。 */
  current: string;
  remote: string | null;
  /** 给出结论的渠道；镜像落后被 GitHub 复核纠正时会是 github。 */
  source: UpdateSource | null;
  /** 由 navigator.userAgent 判别，决定用哪个资产。 */
  browser: BrowserKind;
  command: string | null;
  guide: string;
  notes: string;
  checkedAt: number | null;
  reason: string | null;
  /** 已经通知过的版本，避免同一个版本反复弹通知。 */
  notifiedVersion: string | null;
}

export function initialUpdateStatus(
  current: string,
  browser: BrowserKind = "chrome",
): UpdateStatus {
  return {
    state: "unknown",
    current,
    remote: null,
    source: null,
    browser,
    command: null,
    guide: GITEE_RELEASES_PAGE,
    notes: "",
    checkedAt: null,
    reason: null,
    notifiedVersion: null,
  };
}

/** 只取数字段比较：v1.2.3-custom 与 1.2.3 等价，后缀是渠道信息不是版本。 */
export function parseVersion(raw: string): number[] {
  const cleaned = raw.trim().replace(/^[vV]/, "").split(/[-+]/, 1)[0] ?? "";
  return cleaned
    .split(".")
    .map((part) => Number.parseInt(part, 10))
    .map((value) => (Number.isFinite(value) ? value : 0));
}

/** a > b 返回正数，a < b 返回负数，相等返回 0。 */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function isNewer(remote: string, current: string): boolean {
  return compareVersions(remote, current) > 0;
}

/** tag_name -> 规范版本号。只认 vX.Y.Z，顺带挡住被用来拼任意 URL 的畸形响应。 */
export function parseTag(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const tag = raw.trim();
  if (!/^[vV]?\d+\.\d+\.\d+$/.test(tag)) return null;
  return /^[vV]/.test(tag) ? `v${tag.slice(1)}` : `v${tag}`;
}

/** 发布页跟着渠道走：在 Gitee 查到的就回 Gitee，国内用户不必跳回 GitHub。 */
export function releasePageFor(source: UpdateSource): string {
  return source === "gitee" ? GITEE_RELEASES_PAGE : GITHUB_RELEASES_PAGE;
}

/** wxt zip 的产物名：handscroll-<version>-<chrome|firefox>.zip。 */
export function assetName(version: string, browser: BrowserKind): string {
  return `handscroll-${version.replace(/^[vV]/, "")}-${browser}.zip`;
}

const ASSET_RE = /^handscroll-\d+\.\d+\.\d+-(chrome|firefox)\.zip$/;

/**
 * 从 Release 的 assets 里挑包：优先当前浏览器的，还没有就退回 Chrome（目前只发了 Chromium 版）。
 * 只认严格匹配的名字，不采信响应里的 download_url，避免被劫持的响应指向任意 exe/zip。
 */
export function pickAsset(
  assets: unknown,
  version: string,
  browser: BrowserKind,
): { name: string; browser: BrowserKind; mismatch: boolean } | null {
  if (!Array.isArray(assets)) return null;
  const names = assets
    .map((item) => {
      if (typeof item !== "object" || item === null) return "";
      const name = (item as { name?: unknown }).name;
      return typeof name === "string" ? name : "";
    })
    .filter((name) => ASSET_RE.test(name));
  if (!names.length) return null;

  const wanted = assetName(version, browser);
  const fallback = assetName(version, "chrome");
  const name = names.includes(wanted) ? wanted : fallback;
  if (!names.includes(name)) return null;
  const chosen = /-(chrome|firefox)\.zip$/.exec(name)?.[1] as BrowserKind;
  return { name, browser: chosen, mismatch: chosen !== browser };
}

/** 下载命令完全由本地常量 + 校验过的 tag / 资产名拼出，绝不接响应里的 download_url。 */
export function buildDownloadCommand(version: string, source: UpdateSource, name: string): string {
  const base =
    source === "gitee"
      ? `https://gitee.com/${GITEE_OWNER}/${GITEE_REPO}/releases/download/${version}`
      : `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/${version}`;
  return (
    `iwr ${base}/${name} -OutFile "$env:TEMP\\hs.zip"; ` +
    `Expand-Archive "$env:TEMP\\hs.zip" -DestinationPath "$env:LOCALAPPDATA\\handscroll" -Force; ` +
    // zip 内文件时间戳是 1980 年，Chrome 有时因此不认文件已变；强制刷新一次。
    `Get-ChildItem "$env:LOCALAPPDATA\\handscroll" -Recurse -File | ` +
    `ForEach-Object { $_.LastWriteTime = Get-Date }`
  );
}

/** 校验 Release API 的 DTO；只读需要的字段，不采信响应里的任何 URL。 */
export function parseReleaseDto(
  raw: unknown,
  source: UpdateSource,
  browser: BrowserKind,
): ReleaseInfo | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as Record<string, unknown>;
  const version = parseTag(value.tag_name);
  if (!version) return null;
  const notes = typeof value.body === "string" ? value.body.slice(0, 1500) : "";
  // Release 里暂时还没列资产时，按当前唯一发布的 Chromium 构建兜底。
  const picked = pickAsset(value.assets, version, browser);
  const name = picked?.name ?? assetName(version, "chrome");
  const mismatch = picked ? picked.mismatch : browser !== "chrome";
  return {
    version,
    tag: String(value.tag_name).trim(),
    notes,
    source,
    browser,
    mismatch,
    command: buildDownloadCommand(version, source, name),
    guide: releasePageFor(source),
  };
}

/** 三级兜底的 Releases 页面：从 /releases/latest 跟随 302 后的落地 URL 里读 tag。 */
export function parseTagFromReleaseUrl(rawUrl: string): string | null {
  const match = /\/releases\/tag\/([^/?#]+)/.exec(rawUrl);
  const tag = match?.[1];
  return tag ? parseTag(decodeURIComponent(tag)) : null;
}
