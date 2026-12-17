/**
 * 长卷 · logo 母版生成器
 *
 * 标记是「记录」的 R：一枚实心圆角方印，R 从印里挖出来。
 *   - 印身：176×176（inset 40），圆角 40，实心靛蓝
 *   - R：竖笔 + 碗 + 斜腿，统一笔画宽度，负形挖空；碗心保留靛蓝
 *   - R 围绕印心 (128,128) 放大 1.15 倍：16px 工具栏上原来的 R 显得偏小
 *   - 一色一形；实心方印在 16px 工具栏上比空心框可靠得多（空心框会细到看不见）
 *
 * 为什么是 R：记录（Record / 存档）。印章本身就是「存下来」的动作。
 * 为什么用靛蓝不用朱砂：靛蓝是 primary 角色色；朱砂是「正在录制」的语义色，
 * 留给 REC 角标与录制 HUD，不做品牌色。
 *
 * 用法：node assets/logo/build-mark.mjs
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = dirname(fileURLToPath(import.meta.url));

const INDIGO = "#3B5BDB";
const MULTI = "url(#multi)";
const GRADIENT = `<defs>
    <linearGradient id="multi" x1="40" y1="40" x2="216" y2="216" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#2F4BFF"/>
      <stop offset="0.46" stop-color="#6A4DFF"/>
      <stop offset="1" stop-color="#E07A6A"/>
    </linearGradient>
  </defs>`;
const PAPER = "#EDE6D6";
const SEAL = { inset: 40, radius: 40 };
// R 相对初版放大 1.15×（绕印心 128,128）：工具栏 16px 下笔画更清楚。
const LETTER = {
  stem: { x: 68, y: 64, w: 32, h: 129, radius: 2 },
  bowl: { x: 68, y: 64, w: 97, h: 67, radius: 33 },
  leg: "M110 116 L183 192 L153 192 L94 144 Z",
  hole: { x: 100, y: 91, w: 39, h: 25, radius: 8 },
};

function roundRect({ x, y, w, h, radius: r }) {
  return [
    `M${x + r} ${y}`,
    `H${x + w - r}`,
    `A${r} ${r} 0 0 1 ${x + w} ${y + r}`,
    `V${y + h - r}`,
    `A${r} ${r} 0 0 1 ${x + w - r} ${y + h}`,
    `H${x + r}`,
    `A${r} ${r} 0 0 1 ${x} ${y + h - r}`,
    `V${y + r}`,
    `A${r} ${r} 0 0 1 ${x + r} ${y}`,
    "Z",
  ].join(" ");
}

function sealPath({ inset, radius: r }) {
  return roundRect({ x: inset, y: inset, w: 256 - 2 * inset, h: 256 - 2 * inset, radius: r });
}

/** 实心印的 mask：黑 = 挖掉。R 字形挖空，碗心再填回靛蓝。 */
function sealMask() {
  const glyph = [roundRect(LETTER.stem), roundRect(LETTER.bowl), LETTER.leg].join(" ");
  return `<mask id="seal-cut">
    <rect width="256" height="256" fill="#ffffff"/>
    <path transform="translate(7 0)" fill="#000000" d="${glyph}"/>
    <path transform="translate(7 0)" fill="#ffffff" d="${roundRect(LETTER.hole)}"/>
  </mask>`;
}

/** 碗心必须是挖空：mask 里黑 = 透明，用白色画字形、黑色挖洞。 */
function letterMask() {
  const glyph = [
    roundRect(LETTER.stem),
    roundRect(LETTER.bowl),
    LETTER.leg,
  ].join(" ");
  return `<mask id="r-cut">
    <rect width="256" height="256" fill="#000000"/>
    <path transform="translate(7 0)" fill="#ffffff" d="${glyph}"/>
    <path transform="translate(7 0)" fill="#000000" d="${roundRect(LETTER.hole)}"/>
  </mask>`;
}

function letterGroup(color) {
  return `<g mask="url(#r-cut)"><rect width="256" height="256" fill="${color}"/></g>`;
}

function sealFill(color) {
  return `<path fill="${color}" mask="url(#seal-cut)" d="${sealPath(SEAL)}"/>`;
}

const svg = (title, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="${title}">
  <title>${title}</title>${body.includes("url(#multi)") ? "\n  " + GRADIENT : ""}
  ${letterMask()}
  ${sealMask()}
  ${body}
</svg>
`;

const files = {
  // 主图标：原来的挖空 R，底色是蓝紫到暖珊瑚的渐变。工具栏、扩展管理页、商店都用它。
  "handscroll-icon.svg": svg("长卷 handscroll", sealFill(MULTI)),
  // 符号：只有字母 R，用于文档、深色底另取 paper 版。
  "handscroll-mark.svg": svg("长卷 符号", letterGroup(MULTI)),
  "handscroll-mark-paper.svg": svg("长卷 符号（反白）", letterGroup(PAPER)),
};

for (const [name, content] of Object.entries(files)) {
  writeFileSync(join(DIR, name), content);
}
console.log("wrote " + Object.keys(files).join(", "));
