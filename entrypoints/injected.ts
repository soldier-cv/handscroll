import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";
import { bootstrapInjected } from "../src/content/index";

/**
 * 按需注入的页内脚本。它不在 manifest 的 content_scripts 里，
 * 由 background 用 chrome.scripting.executeScript 在用户点动作后才注入，
 * 这样安装时不会索要 <all_urls> 常驻权限，也不会常驻在每个页面上。
 */
export default defineUnlistedScript(() => {
  bootstrapInjected();
});
