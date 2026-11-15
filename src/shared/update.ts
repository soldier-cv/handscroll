/**
 * 本地升级：只读地查询内网 static-deploy 的版本端点。
 *
 * 边界（AGENTS.md 硬规则 1）：不做云服务 —— 不上传任何画面 / 音频 / 结果、
 * 不做账号 / 同步 / 遥测。这里只有一个 GET，取回几百字节的版本元数据；
 * 主机权限走 optional_host_permissions，用户点「检查更新」时才授予，
 * 默认安装是零网络权限。
 */

export const UPDATE_ORIGIN = "http://100.64.0.88:8088";
export const UPDATE_ORIGINS = [`${UPDATE_ORIGIN}/*`];
export const UPDATE_ENDPOINT = `${UPDATE_ORIGIN}/res/handscroll/version.json`;
export const INSTALL_GUIDE = `${UPDATE_ORIGIN}/res/handscroll/INSTALL.md`;

/** version.json 里没有 update.command 时的兜底：与 INSTALL.md 里的同一条命令。 */
export const FALLBACK_COMMAND =
  "iwr http://100.64.0.88:8088/res/handscroll/handscroll-release.zip " +
  '-OutFile "$env:TEMP\\hs.zip"; ' +
  'Expand-Archive "$env:TEMP\\hs.zip" -DestinationPath "$env:LOCALAPPDATA\\handscroll" -Force';

export interface VersionEndpoint {
  package: string;
  version: string;
  built_at: string;
  updated_at: string;
  channel: string;
  source: string;
  release_notes: string;
  downloads: Record<string, { url: string; sha256: string }>;
  update: { command: string; guide: string };
}

export type UpdateState = "unknown" | "checking" | "latest" | "available" | "failed" | "permission";

export interface UpdateStatus {
  state: UpdateState;
  /** 当前已安装版本，取自 chrome.runtime.getManifest().version。 */
  current: string;
  remote: string | null;
  command: string | null;
  guide: string;
  notes: string;
  checkedAt: number | null;
  reason: string | null;
  /** 已经通知过的版本，避免同一个版本反复弹通知。 */
  notifiedVersion: string | null;
}

export function initialUpdateStatus(current: string): UpdateStatus {
  return {
    state: "unknown",
    current,
    remote: null,
    command: null,
    guide: INSTALL_GUIDE,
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

/** 校验版本端点，拒绝畸形数据；只读取需要的字段，不做任何上报。 */
export function parseVersionEndpoint(raw: unknown): VersionEndpoint | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as Record<string, unknown>;
  if (value.package !== "handscroll") return null;
  if (
    typeof value.version !== "string" ||
    !/^v?\d+(?:\.\d+)*(?:[-+][0-9A-Za-z.-]+)?$/.test(value.version)
  ) {
    return null;
  }
  const update = value.update as { command?: unknown; guide?: unknown } | undefined;
  const command =
    typeof update?.command === "string" && update.command.trim()
      ? update.command
      : FALLBACK_COMMAND;
  const guide =
    typeof update?.guide === "string" && update.guide.trim() ? update.guide : INSTALL_GUIDE;
  const notes = typeof value.release_notes === "string" ? value.release_notes : "";
  return {
    package: value.package,
    version: value.version.startsWith("v") ? value.version : `v${value.version}`,
    built_at: typeof value.built_at === "string" ? value.built_at : "",
    updated_at: typeof value.updated_at === "string" ? value.updated_at : "",
    channel: typeof value.channel === "string" ? value.channel : "",
    source: typeof value.source === "string" ? value.source : "",
    release_notes: notes,
    downloads: {},
    update: { command, guide },
  };
}

/** 把绝对/相对的 guide 路径补成可点开的完整地址。 */
export function resolveGuide(guide: string): string {
  if (/^https?:\/\//.test(guide)) return guide;
  if (guide.startsWith("/")) return `${UPDATE_ORIGIN}${guide}`;
  return INSTALL_GUIDE;
}
