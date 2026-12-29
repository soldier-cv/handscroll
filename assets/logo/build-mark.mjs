/**
 * 长卷 · logo 母版生成器
 *
 * 标记是「记录」的 R：一枚实心圆角方印，R 从印里挖出来。
 *   - 印身：224×224（inset 16），圆角 51，蓝紫到暖珊瑚的多色渐变（16px 工具栏精准对齐 1px 留白）
 *   - R：竖笔 + 碗 + 斜腿，统一笔画宽度，负形挖空；碗心保留印面
 *   - 印身与 R 相对旧版（176×176）同比例绕印心 (128,128) 放大约 1.27×，工具栏视觉大小与相邻图标齐平
 *   - 实心方印在 16px 工具栏上比空心框可靠得多（空心框会细到看不见）
 *
 * 为什么是 R：记录（Record / 存档）。印章本身就是「存下来」的动作。
 * 为什么不用朱砂：朱砂是「正在录制」的语义色，留给 REC 角标与录制 HUD，不做品牌色。
 *
 * 用法：node assets/logo/build-mark.mjs
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = dirname(fileURLToPath(import.meta.url));

const INDIGO = "#3B5BDB";
const MULTI = "url(#multi)";
const SEAL = { inset: 16, radius: 51 };
const SEAL_SIZE = 256 - 2 * SEAL.inset;
const SEAL_SCALE = (SEAL_SIZE / 176).toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
const GRADIENT = `<defs>
    <linearGradient id="multi" x1="${SEAL.inset}" y1="${SEAL.inset}" x2="${256 - SEAL.inset}" y2="${256 - SEAL.inset}" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#2F4BFF"/>
      <stop offset="0.46" stop-color="#6A4DFF"/>
      <stop offset="1" stop-color="#E07A6A"/>
    </linearGradient>
  </defs>`;
const PAPER = "#EDE6D6";
// 在旧版 176 印身坐标上定义 R，再随印身同比例绕印心 (128,128) 放大并向右光学居中。
const LETTER_TRANSFORM = `translate(128 128) scale(${SEAL_SCALE}) translate(-128 -128) translate(7 0)`;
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

/** 实心印的 mask：黑 = 挖掉。R 字形挖空，碗心再填回印面。 */
function sealMask() {
  const glyph = [roundRect(LETTER.stem), roundRect(LETTER.bowl), LETTER.leg].join(" ");
  return `<mask id="seal-cut">
    <rect width="256" height="256" fill="#ffffff"/>
    <path transform="${LETTER_TRANSFORM}" fill="#000000" d="${glyph}"/>
    <path transform="${LETTER_TRANSFORM}" fill="#ffffff" d="${roundRect(LETTER.hole)}"/>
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
    <path transform="${LETTER_TRANSFORM}" fill="#ffffff" d="${glyph}"/>
    <path transform="${LETTER_TRANSFORM}" fill="#000000" d="${roundRect(LETTER.hole)}"/>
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
