import "../../src/ui/app.css";
import { bindChoices } from "../../src/ui/choices";
import { MSG, onMessages, send } from "../../src/shared/messages";
import type { ReloadReply } from "../../src/shared/messages";
import { captureConfig, loadSettings, saveSettings, supportsMp4 } from "../../src/shared/settings";
import {
  CAPTURE_SPEED_MAX,
  CAPTURE_SPEED_MIN,
  DEFAULT_SETTINGS,
  type Settings,
} from "../../src/shared/types";
import {
  GITEE_RELEASES_PAGE,
  GITHUB_REPO_PAGE,
  UPDATE_ORIGINS,
  compareVersions,
  detectBrowser,
  parseManifestVersion,
  pendingReloadVersion,
} from "../../src/shared/update";
import type { UpdateSource, UpdateStatus } from "../../src/shared/update";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

let snackTimer: number | null = null;
let resetArmed = false;
let resetTimer: number | null = null;
let lastUpdateStatus: UpdateStatus | null = null;
let diskVersion: string | null = null;

function toast(message: string): void {
  const bar = $("snackbar");
  bar.textContent = message;
  bar.classList.add("show");
  if (snackTimer !== null) window.clearTimeout(snackTimer);
  snackTimer = window.setTimeout(() => bar.classList.remove("show"), 2600);
}

function render(settings: Settings): void {
  for (const group of document.querySelectorAll<HTMLElement>(".opt-choices")) {
    const key = group.dataset.key as keyof Settings | undefined;
    if (!key) continue;
    const value = String(settings[key]);
    for (const button of group.querySelectorAll<HTMLButtonElement>("button")) {
      const on = button.dataset.value === value;
      button.tabIndex = on ? 0 : -1;
      button.classList.toggle("on", on);
      button.setAttribute("aria-checked", String(on));
    }
  }

  for (const input of document.querySelectorAll<HTMLInputElement>("input[data-switch]")) {
    const key = input.dataset.switch as "showClicks" | "quickMode" | undefined;
    if (!key) continue;
    input.checked = Boolean(settings[key]);
  }

  const pct = settings.captureSpeed;
  const { settleMs, overlapPx } = captureConfig(settings);
  $<HTMLInputElement>("captureSpeed").value = String(pct);
  const ratio = ((pct - CAPTURE_SPEED_MIN) / (CAPTURE_SPEED_MAX - CAPTURE_SPEED_MIN)) * 100;
  $("speedFill").style.width = `${Math.max(0, Math.min(100, ratio))}%`;
  $("speedValue").textContent = `${pct}%`;
  $("speedHint").textContent = `每屏最多等 ${(settleMs / 1000).toFixed(1)} 秒，重叠 ${overlapPx}px`;
}

const STATE_TEXT: Record<UpdateStatus["state"], string> = {
  unknown: "未检查",
  checking: "正在检查…",
  latest: "已是最新",
  available: "有新版本",
  stale: "需要重新检查",
  failed: "检查失败",
  permission: "需要授权",
};

const SOURCE_TEXT: Record<UpdateSource, string> = {
  gitee: "Gitee",
  github: "GitHub",
  page: "GitHub 发布页",
};

const BROWSER_TEXT: Record<UpdateStatus["browser"], string> = {
  chrome: "Chrome / Edge",
  firefox: "Firefox",
};

function renderUpdate(status: UpdateStatus): void {
  lastUpdateStatus = status;
  const available = status.state === "available";
  const pending = pendingReloadVersion(status.current, diskVersion);
  // 磁盘已经是远端版本（用户刚执行完命令）时不再展示重复的下载命令，只引导点重载。
  const alreadyOnDisk =
    pending !== null && status.remote !== null && compareVersions(pending, status.remote) >= 0;
  const hasCommand = available && Boolean(status.command) && !alreadyOnDisk;

  let text = STATE_TEXT[status.state];
  if (status.state === "latest" && status.remote) text += `（${status.remote}）`;
  if (available && status.remote) text = `有新版本 ${status.remote}（当前 ${status.current}）`;
  if (status.source) text += ` · 来源 ${SOURCE_TEXT[status.source]}`;
  text += ` · ${BROWSER_TEXT[status.browser] ?? "Chrome / Edge"}`;
  if (status.reason) text += ` · ${status.reason}`;
  if (status.checkedAt) {
    text += ` · ${new Date(status.checkedAt).toLocaleString("zh-CN", { hour12: false })}`;
  }
  if (pending) {
    text = `磁盘版本已更新为 ${pending}（当前运行 ${status.current}），重载后生效`;
  }
  $("updateStatus").textContent = text;

  const pendingHint = $("pendingReloadHint");
  pendingHint.hidden = !pending;
  pendingHint.textContent = pending
    ? `检测到磁盘上的 manifest.json 已是 ${pending}，当前运行的仍是 ${status.current}。点「重载扩展」即可载入新版本并保留现有设置。`
    : "";

  // 有待生效磁盘版本或查不到版本时都要展示操作面板。
  const showPanel =
    pending !== null ||
    available ||
    status.state === "stale" ||
    status.state === "failed" ||
    status.state === "permission";
  $("updatePanel").hidden = !showPanel;
  $("updateCommandHint").hidden = !hasCommand;
  $("updateCommand").hidden = !hasCommand;
  $("copyUpdate").hidden = !hasCommand;
  $("updateCommand").textContent = hasCommand ? status.command || "" : "";
  $("openGuide").dataset.guide = status.guide || GITEE_RELEASES_PAGE;
  $("copyUpdate").textContent = "复制下载命令";
  $("checkUpdate").textContent = status.state === "checking" ? "正在检查…" : "立即检查";
  $("checkUpdate").toggleAttribute("disabled", status.state === "checking");
}

/** 读取本地扩展目录里的 manifest.json（零网络），识别「已覆盖文件但尚未重载」。 */
async function refreshDiskVersion(): Promise<void> {
  try {
    const response = await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" });
    if (!response.ok) return;
    diskVersion = parseManifestVersion(await response.json());
  } catch {
    diskVersion = null;
  }
  if (lastUpdateStatus) renderUpdate(lastUpdateStatus);
}

async function triggerReload(): Promise<void> {
  const button = $("reloadExtension") as HTMLButtonElement;
  button.disabled = true;
  button.textContent = "正在重载…";
  try {
    const reply = await send<undefined, ReloadReply>(MSG.UI_RELOAD_EXTENSION);
    if (reply && !reply.ok) {
      toast(reply.reason || "当前无法重载，请稍后重试");
      button.disabled = false;
      button.textContent = "重载扩展";
      return;
    }
    if (!reply) {
      toast("未连接到后台，请点「打开扩展管理页」手动重载");
      button.disabled = false;
      button.textContent = "重载扩展";
    }
  } catch {
    toast("重载请求失败，请点「打开扩展管理页」手动重载");
    button.disabled = false;
    button.textContent = "重载扩展";
  }
}

/** 权限请求必须在用户手势里发起，不能放到 background 或页面加载时。 */
async function checkUpdate(force: boolean): Promise<void> {
  const button = $("checkUpdate");
  button.toggleAttribute("disabled", true);
  try {
    const granted = await chrome.permissions.request({ origins: UPDATE_ORIGINS });
    if (!granted) {
      renderUpdate({
        state: "permission",
        current: `v${chrome.runtime.getManifest().version}`,
        remote: null,
        source: null,
        browser: detectBrowser(navigator.userAgent),
        command: null,
        guide: GITEE_RELEASES_PAGE,
        notes: "",
        checkedAt: Date.now(),
        reason: "没授予读取版本信息的权限，可打开下载页手动更新",
        notifiedVersion: null,
      });
      return;
    }
    const status = await send<{ force: boolean }, UpdateStatus>(MSG.UI_CHECK_UPDATE, { force });
    if (status) renderUpdate(status);
  } finally {
    button.toggleAttribute("disabled", false);
  }
}

async function copyCommand(): Promise<void> {
  const text = $("updateCommand").textContent;
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    $("copyUpdate").textContent = "已复制";
    toast("下载命令已复制到剪贴板");
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
    $("copyUpdate").textContent = "已复制";
    toast("下载命令已复制到剪贴板");
  }
}

function bindRailNav(): void {
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>("#optionsNav .nav-item"));
  const setActive = (id: string) => {
    for (const link of links) link.classList.toggle("on", link.dataset.section === id);
  };
  for (const link of links) {
    link.addEventListener("click", () => {
      if (link.dataset.section) setActive(link.dataset.section);
    });
  }
  if (typeof IntersectionObserver === "undefined") return;
  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries.find((entry) => entry.isIntersecting);
      if (visible?.target.id) setActive(visible.target.id);
    },
    { rootMargin: "-18% 0px -68% 0px", threshold: 0 },
  );
  for (const section of document.querySelectorAll<HTMLElement>(".opt-section")) {
    observer.observe(section);
  }
}

function disarmReset(): void {
  resetArmed = false;
  if (resetTimer !== null) window.clearTimeout(resetTimer);
  resetTimer = null;
  const button = $("resetDefaults");
  button.textContent = "恢复默认";
  button.classList.remove("danger", "armed");
}

let revision = 0;
async function updateSettings(patch: Partial<Settings>): Promise<boolean> {
  const request = ++revision;
  try {
    const next = await saveSettings(patch, (days) =>
      window.confirm(`保留期将改为 ${days} 天。更早的截图和录制将立即删除，无法撤销。继续吗？`),
    );
    if (request === revision) render(next);
    return patch.retentionDays === undefined || next.retentionDays === patch.retentionDays;
  } catch {
    toast("保存失败，请重试");
    if (request === revision)
      await loadSettings()
        .then(render)
        .catch(() => {});
    return false;
  }
}
async function init(): Promise<void> {
  const version = `v${chrome.runtime.getManifest().version}`;
  $("version").textContent = version;
  $("currentVer").textContent = version;
  $<HTMLAnchorElement>("githubRepo").href = GITHUB_REPO_PAGE;
  bindRailNav();

  render(await loadSettings());
  if (!supportsMp4()) {
    const mp4 = document.querySelector<HTMLButtonElement>(
      '.opt-choices[data-key="videoFormat"] button[data-value="mp4"]',
    );
    if (mp4) {
      mp4.disabled = true;
      mp4.title = "当前浏览器不支持 MP4 录制";
    }
    $("formatNote").textContent = "当前浏览器不支持 MP4 录制，仍会输出 WebM";
  }
  const initial = await send<undefined, UpdateStatus>(MSG.UI_UPDATE_STATUS);
  if (initial) renderUpdate(initial);
  await refreshDiskVersion();

  for (const group of document.querySelectorAll<HTMLElement>(".opt-choices")) {
    bindChoices(group);
    group.addEventListener("click", async (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-value]");
      const key = group.dataset.key as keyof Settings | undefined;
      if (!button || button.disabled || !key) return;
      const raw = button.dataset.value!;
      const numeric =
        key === "retentionDays" ||
        key === "frameRate" ||
        key === "countdownSec" ||
        key === "autoStopMin";
      const value = numeric ? Number(raw) : raw;
      if (!(await updateSettings({ [key]: value } as Partial<Settings>)))
        group.querySelector<HTMLElement>(".on")?.focus();
    });
  }

  for (const input of document.querySelectorAll<HTMLInputElement>("input[data-switch]")) {
    input.addEventListener("change", async () => {
      const key = input.dataset.switch as "showClicks" | "quickMode" | undefined;
      if (!key) return;
      await updateSettings({ [key]: input.checked } as Partial<Settings>);
    });
  }

  $("captureSpeed").addEventListener("input", () => {
    const pct = Number(($("captureSpeed") as HTMLInputElement).value);
    void updateSettings({ captureSpeed: pct });
  });

  $("resetDefaults").addEventListener("click", async () => {
    if (!resetArmed) {
      resetArmed = true;
      const button = $("resetDefaults");
      button.textContent = "确认恢复？";
      button.classList.add("danger", "armed");
      resetTimer = window.setTimeout(disarmReset, 3000);
      return;
    }
    disarmReset();
    if (await updateSettings({ ...DEFAULT_SETTINGS })) toast("已恢复默认设置");
  });

  $("checkUpdate").addEventListener("click", () => void checkUpdate(true));
  $("copyUpdate").addEventListener("click", () => void copyCommand());
  $("openGuide").addEventListener("click", () => {
    const guide = $("openGuide").dataset.guide || GITEE_RELEASES_PAGE;
    void chrome.tabs.create({ url: guide });
  });
  $("openExtensions").addEventListener("click", () => {
    void chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
  });
  $("reloadExtension").addEventListener("click", () => void triggerReload());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void refreshDiskVersion();
  });

  onMessages(["update:"], (msg) => {
    renderUpdate(msg.payload as UpdateStatus);
    return null;
  });
}

void init().catch((error) => {
  $("notice").hidden = false;
  $("notice").textContent = `设置没能读取：${String(error)}`;
});
