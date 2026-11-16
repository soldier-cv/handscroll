import "../../src/ui/app.css";
import { MSG, onMessages, send } from "../../src/shared/messages";
import { loadSettings, saveSettings, supportsMp4 } from "../../src/shared/settings";
import { PRESETS, type Settings } from "../../src/shared/types";
import {
  UPDATE_ORIGINS,
  FALLBACK_COMMAND,
  INSTALL_GUIDE,
  resolveGuide,
} from "../../src/shared/update";
import type { UpdateStatus } from "../../src/shared/update";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

function render(settings: Settings): void {
  for (const group of document.querySelectorAll<HTMLElement>(".opt-choices")) {
    const key = group.dataset.key as keyof Settings | undefined;
    if (!key) continue;
    const value = String(settings[key]);
    for (const button of group.querySelectorAll<HTMLButtonElement>("button")) {
      button.classList.toggle("on", button.dataset.value === value);
    }
  }
  $("overlapValue").textContent = `${PRESETS[settings.preset].overlapPx} px`;
}

const STATE_TEXT: Record<UpdateStatus["state"], string> = {
  unknown: "未检查",
  checking: "正在检查…",
  latest: "已是最新",
  available: "有新版本",
  failed: "检查失败",
  permission: "需要授权",
};

function renderUpdate(status: UpdateStatus): void {
  const available = status.state === "available";
  const hasCommand = available || status.state === "failed" || status.state === "permission";

  let text = STATE_TEXT[status.state];
  if (status.state === "latest" && status.remote) text += `（${status.remote}）`;
  if (available && status.remote) text = `有新版本 ${status.remote}（当前 ${status.current}）`;
  if (status.state === "failed" || status.state === "permission") {
    text += status.reason ? ` · ${status.reason}` : "";
  }
  if (status.checkedAt) {
    text += ` · ${new Date(status.checkedAt).toLocaleString("zh-CN", { hour12: false })}`;
  }
  $("updateStatus").textContent = text;

  $("updateCommandRow").hidden = !hasCommand;
  $("updateCommandBox").hidden = !hasCommand;
  $("updateActions").hidden = !hasCommand;
  $("updateCommand").textContent = status.command || FALLBACK_COMMAND;
  $("updateCommand").dataset.guide = resolveGuide(status.guide || INSTALL_GUIDE);
  $("copyUpdate").textContent = "复制更新命令";
  $("checkUpdate").textContent = status.state === "checking" ? "正在检查…" : "立即检查";
  $("checkUpdate").toggleAttribute("disabled", status.state === "checking");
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
        command: FALLBACK_COMMAND,
        guide: INSTALL_GUIDE,
        notes: "",
        checkedAt: Date.now(),
        reason: "没授予读取内网版本信息的权限，可直接复制下面的命令手动更新",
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
  const text = $("updateCommand").textContent || FALLBACK_COMMAND;
  try {
    await navigator.clipboard.writeText(text);
    $("copyUpdate").textContent = "已复制";
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
    $("copyUpdate").textContent = "已复制";
  }
}

async function init(): Promise<void> {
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

  for (const group of document.querySelectorAll<HTMLElement>(".opt-choices")) {
    group.addEventListener("click", async (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-value]");
      const key = group.dataset.key as keyof Settings | undefined;
      if (!button || !key) return;
      const raw = button.dataset.value!;
      const numeric =
        key === "retentionDays" ||
        key === "frameRate" ||
        key === "countdownSec" ||
        key === "autoStopMin";
      const value = numeric ? Number(raw) : raw;
      render(await saveSettings({ [key]: value } as Partial<Settings>));
    });
  }
  $("checkUpdate").addEventListener("click", () => void checkUpdate(true));
  $("copyUpdate").addEventListener("click", () => void copyCommand());
  $("openGuide").addEventListener("click", () => {
    const guide = $("updateCommand").dataset.guide || INSTALL_GUIDE;
    void chrome.tabs.create({ url: guide });
  });
  $("reloadExtension").addEventListener("click", () => chrome.runtime.reload());

  onMessages(["update:"], (msg) => {
    renderUpdate(msg.payload as UpdateStatus);
    return null;
  });
}

void init().catch((error) => {
  $("notice").hidden = false;
  $("notice").textContent = `设置没能读取：${String(error)}`;
});
