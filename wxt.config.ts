import { defineConfig } from "wxt";
import { UPDATE_ORIGIN } from "./src/shared/update";

/**
 * 长卷 · MV3 构建配置
 *
 * 权限一律按需申请：不申请 <all_urls> 常驻主机权限，靠 activeTab + scripting
 * 在用户点下动作时才注入内容脚本。offscreen 只用于持有 MediaStream。
 * 更新检查用的主机权限放在 optional_host_permissions，只有用户点「检查更新」
 * 后才授予，默认安装是零网络权限（AGENTS.md 硬规则 1）。
 */
export default defineConfig({
  publicDir: "public",
  srcDir: ".",
  outDir: ".output",
  manifest: {
    name: "长卷 · handscroll",
    short_name: "长卷",
    description: "整页长截图、框选长截图与本地录制。所有内容只在你的浏览器里处理，不上传。",
    version: "1.0.0",
    minimum_chrome_version: "116",
    permissions: [
      "activeTab",
      "scripting",
      "storage",
      "tabCapture",
      "offscreen",
      "clipboardWrite",
      "unlimitedStorage",
    ],
    host_permissions: [],
    optional_host_permissions: [`${UPDATE_ORIGIN}/*`],
    icons: {
      "16": "icons/icon16.png",
      "32": "icons/icon32.png",
      "48": "icons/icon48.png",
      "128": "icons/icon128.png",
    },
    action: {
      default_title: "长卷 · 长截图与录制",
      default_icon: {
        "16": "icons/icon16.png",
        "32": "icons/icon32.png",
      },
    },
    commands: {
      "capture-full": {
        suggested_key: { default: "Alt+Shift+S" },
        description: "整页长截图",
      },
      "record-tab": {
        suggested_key: { default: "Alt+Shift+R" },
        description: "录制当前标签页",
      },
    },
  },
  vite: () => ({
    build: {
      target: "chrome116",
    },
  }),
  hooks: {
    // WXT 自己从 options 入口推导 options_ui，会覆盖 manifest 里写的值；
    // 设置页有 3 组共 9 行，用独立标签页打开比弹层舒服。
    "build:manifestGenerated": (_wxt, manifest) => {
      manifest.options_ui = { page: "options.html", open_in_tab: true };
    },
  },
});
