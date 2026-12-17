/**
 * 长卷 · logo 母版
 *
 * 当前标志是靛蓝圆角方块上的展开长卷：上方卷轴、中间展开的纸、下方卷起的纸。
 * 母版是 assets/logo/handscroll-icon.svg，不要再用旧的「实心方印 + 挖空 R」覆盖它。
 *
 * 用法：node assets/logo/build-mark.mjs
 * 这个脚本只把当前母版同步到符号文件，不会重新生成旧的 R。
 */
import { copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = dirname(fileURLToPath(import.meta.url));
const master = join(DIR, "handscroll-icon.svg");
copyFileSync(master, join(DIR, "handscroll-mark.svg"));
console.log("kept current scroll master: handscroll-icon.svg");
