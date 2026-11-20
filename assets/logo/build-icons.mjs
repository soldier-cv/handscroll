/**
 * 从 handscroll-icon.svg 生成工具栏 PNG（透明底）。
 * 仓库里没有 SVG 光栅化依赖，用本机 Chrome 的 headless 截图，输出可复现。
 *
 * 用法：node assets/logo/build-icons.mjs
 * 可用 CHROME_PATH 指定 Chrome 可执行文件。
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(DIR, "..", "..");
const SIZES = [16, 32, 48, 128, 512];
const CHROME =
  process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const svg = readFileSync(join(DIR, "handscroll-icon.svg"), "utf8");
// 源图与运行时副本都要更新：public/icons 才是真正进扩展包的那份。
const outDirs = [join(ROOT, "assets", "icons"), join(ROOT, "public", "icons")];
for (const dir of outDirs) mkdirSync(dir, { recursive: true });

for (const size of SIZES) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;padding:0;background:transparent}
    svg{display:block;width:${size}px;height:${size}px}
  </style></head><body>${svg}</body></html>`;
  const htmlPath = join(DIR, `.icon-${size}.html`);
  writeFileSync(htmlPath, html);
  try {
    for (const outDir of outDirs) {
      const pngPath = join(outDir, `icon${size}.png`);
      execFileSync(
        CHROME,
        [
          "--headless=new",
          "--disable-gpu",
          "--no-sandbox",
          "--hide-scrollbars",
          "--force-device-scale-factor=1",
          "--default-background-color=00000000",
          `--window-size=${size},${size}`,
          `--screenshot=${pngPath}`,
          `file:///${htmlPath.replace(/\\/g, "/")}`,
        ],
        { stdio: "ignore" },
      );
      console.log(`wrote ${pngPath}`);
    }
  } finally {
    unlinkSync(htmlPath);
  }
}
