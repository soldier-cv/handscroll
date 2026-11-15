import { MSG, send } from "../shared/messages";
import type { UpdateStatus } from "../shared/update";
import {
  FALLBACK_COMMAND,
  INSTALL_GUIDE,
  UPDATE_ENDPOINT,
  UPDATE_ORIGINS,
  initialUpdateStatus,
  isNewer,
  parseVersionEndpoint,
  resolveGuide,
} from "../shared/update";

const STORAGE_KEY = "updateStatus";
const CACHE_MS = 6 * 60 * 60 * 1000;

function currentVersion(): string {
  return `v${chrome.runtime.getManifest().version}`;
}

async function readStatus(): Promise<UpdateStatus> {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const cached = stored[STORAGE_KEY] as Partial<UpdateStatus> | undefined;
  return { ...initialUpdateStatus(currentVersion()), ...cached, current: currentVersion() };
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

/**
 * 检查更新：一次只读 GET，不上传任何内容。
 * force=false 时 6 小时内复用缓存；force=true 是用户点「立即检查」。
 */
export async function checkForUpdate(force: boolean): Promise<UpdateStatus> {
  const previous = await readStatus();
  if (!force && previous.checkedAt && Date.now() - previous.checkedAt < CACHE_MS) {
    return previous;
  }
  if (!(await hasPermission())) {
    const next: UpdateStatus = {
      ...previous,
      state: "permission",
      checkedAt: Date.now(),
      reason: "需要先授权读取内网版本信息",
    };
    await writeStatus(next);
    return next;
  }

  await writeStatus({ ...previous, state: "checking", reason: null });
  try {
    const response = await fetch(UPDATE_ENDPOINT, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const endpoint = parseVersionEndpoint(await response.json());
    if (!endpoint) throw new Error("版本端点格式不对");

    const next: UpdateStatus = {
      state: isNewer(endpoint.version, currentVersion()) ? "available" : "latest",
      current: currentVersion(),
      remote: endpoint.version,
      command: endpoint.update.command || FALLBACK_COMMAND,
      guide: resolveGuide(endpoint.update.guide),
      notes: endpoint.release_notes,
      checkedAt: Date.now(),
      reason: null,
      notifiedVersion: previous.notifiedVersion,
    };
    await writeStatus(next);
    return next;
  } catch (error) {
    const next: UpdateStatus = {
      ...previous,
      state: "failed",
      checkedAt: Date.now(),
      reason: `检查失败：${String(error)}`,
      guide: INSTALL_GUIDE,
    };
    await writeStatus(next);
    return next;
  }
}
