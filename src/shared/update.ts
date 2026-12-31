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

export const GITHUB_REPO_PAGE = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`;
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

/** 版本端点 / Release 结论的复用窗口；超过它就必须重新查，旧命令不再交给用户。 */
export const UPDATE_CACHE_MS = 6 * 60 * 60 * 1000;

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
  /** 选中资产名（与下载命令里的文件名同源）。 */
  asset: string;
  /** 资产地址；同样只由固定仓库 + 校验过的 tag 拼出。 */
  assetUrl: string;
  /** GitHub 会给出 sha256:<hex>；Gitee 没有时为 null。 */
  digest: string | null;
  command: string;
  guide: string;
}

export type UpdateState =
  | "unknown"
  | "checking"
  | "latest"
  | "available"
  /** 上次结论已经过了复用窗口：附件可能已被清理，旧命令不能再给用户。 */
  | "stale"
  | "failed"
  | "permission";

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

/**
 * 把存档里的结论按「现在」重新判读，避免缓存骗人：
 *   - checking：检查中途浏览器被关掉，状态会永远停在「正在检查」并禁用按钮；
 *   - available 但已不比当前新：用户已经手动升级，不能再报有更新；
 *   - available / latest 超过复用窗口：Gitee 的历史附件会被清，旧命令不能再给用户。
 * 三种情况都不发网络请求，只把状态改成需要重新检查。
 */
export function reconcileUpdateStatus(status: UpdateStatus, current: string): UpdateStatus {
  const next: UpdateStatus = { ...status, current };
  if (next.state === "checking") {
    return {
      ...next,
      state: "unknown",
      command: null,
      reason: "上次检查没有完成，请重新检查",
    };
  }
  if (next.state === "available" && next.remote && !isNewer(next.remote, current)) {
    return { ...next, state: "latest", remote: current, command: null, reason: null };
  }
  if (
    (next.state === "available" || next.state === "latest") &&
    next.checkedAt &&
    Date.now() - next.checkedAt > UPDATE_CACHE_MS
  ) {
    return { ...next, state: "stale", command: null, reason: "上次检查已超过 6 小时" };
  }
  // UI 在失败 / 未授权时不展示命令，但存储里不该留着上一次下载命令的残留。
  if ((next.state === "failed" || next.state === "permission") && next.command) {
    return { ...next, command: null };
  }
  return next;
}

/** tag_name -> 规范版本号。只认 vX.Y.Z，顺带挡住被用来拼任意 URL 的畸形响应。 */
export function parseTag(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const tag = raw.trim();
  if (!/^[vV]?\d+\.\d+\.\d+$/.test(tag)) return null;
  return /^[vV]/.test(tag) ? `v${tag.slice(1)}` : `v${tag}`;
}

/** 磁盘 manifest.json 里的 version 字段 -> 规范版本号。 */
export function parseManifestVersion(raw: unknown): string | null {
  if (typeof raw !== "object" || raw === null) return null;
  return parseTag((raw as { version?: unknown }).version);
}

/** 对比运行中版本与磁盘 manifest 版本；不同时返回磁盘版本号（提示需重载），一致或未知返回 null。 */
export function pendingReloadVersion(running: string, disk: string | null): string | null {
  const current = parseTag(running);
  const next = disk ? parseTag(disk) : null;
  if (!current || !next) return null;
  return compareVersions(next, current) === 0 ? null : next;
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

/** 资产名 -> GitHub 给的 sha256（去掉前缀、校验成 64 位 hex）。Gitee 没有就返回 null。 */
function digestOf(assets: unknown[], name: string): string | null {
  for (const item of assets) {
    if (typeof item !== "object" || item === null) continue;
    const value = item as { name?: unknown; digest?: unknown };
    if (value.name !== name || typeof value.digest !== "string") continue;
    const digest = value.digest
      .trim()
      .replace(/^sha256:/i, "")
      .toLowerCase();
    return /^[0-9a-f]{64}$/.test(digest) ? digest : null;
  }
  return null;
}

/**
 * 从 Release 的 assets 里挑包：优先当前浏览器的，还没有就退回 Chrome（目前只发了 Chromium 版）。
 * 只认严格匹配的名字，不采信响应里的 download_url，避免被劫持的响应指向任意 exe/zip。
 */
export function pickAsset(
  assets: unknown,
  version: string,
  browser: BrowserKind,
): { name: string; browser: BrowserKind; mismatch: boolean; digest: string | null } | null {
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
  return { name, browser: chosen, mismatch: chosen !== browser, digest: digestOf(assets, name) };
}

/** Release 附件的固定地址：仓库常量 + 校验过的 tag + 严格匹配的资产名。 */
export function releaseAssetUrl(version: string, source: UpdateSource, name: string): string {
  const base =
    source === "gitee"
      ? `https://gitee.com/${GITEE_OWNER}/${GITEE_REPO}/releases/download/${version}`
      : `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/${version}`;
  return `${base}/${name}`;
}

/**
 * 下载命令：临时包按版本（有 sha256 就按哈希）命名，下载失败或校验不符直接停在 catch，
 * 绝不拿上一次留在 %TEMP% 的旧包去解压覆盖当前扩展。
 */
export function buildDownloadCommand(
  version: string,
  source: UpdateSource,
  name: string,
  digest: string | null = null,
): string {
  const url = releaseAssetUrl(version, source, name);
  const ver = version.replace(/^[vV]/, "");
  const temp = digest ? `hs-${digest}.zip` : `hs-${ver}.zip`;
  // zip 内文件时间戳是 1980 年，Chrome 有时因此不认文件已变；强制刷新一次。
  const refresh =
    `Get-ChildItem "$env:LOCALAPPDATA\\handscroll" -Recurse -File | ` +
    `ForEach-Object { $_.LastWriteTime = Get-Date }`;
  const install = `Expand-Archive $z -DestinationPath "$env:LOCALAPPDATA\\handscroll" -Force;${refresh}`;
  if (!digest) {
    return (
      `$u='${url}';$z="$env:TEMP\\${temp}";try{` +
      `iwr $u -OutFile $z -ErrorAction Stop;` +
      `${install}` +
      `}catch{Write-Host "更新失败: $_" -ForegroundColor Red;exit 1}`
    );
  }
  return (
    `$u='${url}';$h='${digest}';$z="$env:TEMP\\${temp}";try{` +
    `if(-not(Test-Path $z)-or(Get-FileHash $z -Algorithm SHA256).Hash -ne $h){` +
    `iwr $u -OutFile $z -ErrorAction Stop};` +
    `if((Get-FileHash $z -Algorithm SHA256).Hash -ne $h){throw 'sha256 不符'};` +
    `${install}` +
    `}catch{Write-Host "更新失败: $_" -ForegroundColor Red;exit 1}`
  );
}

/**
 * 镜像已给出高于本机的版本时，限时对照权威源：
 * - 权威源更高 → 采用权威源；
 * - 同版本但镜像缺当前浏览器包而权威源完整 → 采用权威源；
 * - 权威源同版本且带 digest、镜像没有 → 把摘要并进镜像下载命令（同一文件）；
 * - 镜像版本异常高于权威源 → 保留镜像但附带明确告警；
 * - 复核失败 → 维持镜像，并标明仅确认到的来源。
 */
export function preferAuthoritativeRelease(
  mirror: ReleaseInfo,
  authoritative: ReleaseInfo | null,
  probeError: string | null = null,
): { info: ReleaseInfo; note: string | null } {
  if (authoritative && isNewer(authoritative.version, mirror.version)) {
    return { info: authoritative, note: null };
  }

  let info = mirror;
  if (authoritative && compareVersions(authoritative.version, mirror.version) === 0) {
    if (mirror.mismatch && !authoritative.mismatch) {
      return { info: authoritative, note: null };
    }
    if (!mirror.digest && authoritative.digest && authoritative.asset === mirror.asset) {
      info = {
        ...mirror,
        digest: authoritative.digest,
        command: buildDownloadCommand(
          mirror.version,
          mirror.source,
          mirror.asset,
          authoritative.digest,
        ),
      };
    }
  }

  if (authoritative && compareVersions(mirror.version, authoritative.version) > 0) {
    return {
      info,
      note: `警告：Gitee 版本 ${mirror.version} 高于权威源 GitHub（${authoritative.version}）且无摘要校验，请先在发布页核实`,
    };
  }

  if (probeError) {
    return {
      info,
      note: `仅确认到 Gitee；GitHub 复核未完成：${probeError}`,
    };
  }
  return { info, note: null };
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
  const digest = picked?.digest ?? null;
  const mismatch = picked ? picked.mismatch : browser !== "chrome";
  return {
    version,
    tag: String(value.tag_name).trim(),
    notes,
    source,
    browser,
    mismatch,
    asset: name,
    assetUrl: releaseAssetUrl(version, source, name),
    digest,
    command: buildDownloadCommand(version, source, name, digest),
    guide: releasePageFor(source),
  };
}

/** 三级兜底的 Releases 页面：从 /releases/latest 跟随 302 后的落地 URL 里读 tag。 */
export function parseTagFromReleaseUrl(rawUrl: string): string | null {
  const match = /\/releases\/tag\/([^/?#]+)/.exec(rawUrl);
  const tag = match?.[1];
  return tag ? parseTag(decodeURIComponent(tag)) : null;
}
