/**
 * 长卷 · logo 母版生成器
 *
 * 标记是「记录」的 R：一枚空心圆角印框，框内是一笔几何构造的实心 R。
 *   - 印框：外沿 176×176（inset 40），圆角 34，线宽 14，描边不填
 *   - R：竖笔 + 碗 + 斜腿，统一笔画宽度；碗心是真正的挖空，不是白纸遮盖
 *   - 一色一形，16px 下印框仍可见、R 仍读得出「R」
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
const PAPER = "#EDE6D6";
const SEAL = { inset: 40, radius: 34, stroke: 14 };
const LETTER = {
  stem: { x: 76, y: 72, w: 28, h: 112, radius: 2 },
  bowl: { x: 76, y: 72, w: 84, h: 58, radius: 28 },
  leg: "M112 118 L176 184 L150 184 L98 142 Z",
  hole: { x: 104, y: 96, w: 34, h: 22, radius: 7 },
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
  return roundRect({ x: inset + 7, y: inset + 7, w: 256 - 2 * inset - 14, h: 256 - 2 * inset - 14, radius: r });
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
    <path fill="#ffffff" d="${glyph}"/>
    <path fill="#000000" d="${roundRect(LETTER.hole)}"/>
  </mask>`;
}

function letterGroup(color) {
  return `<g mask="url(#r-cut)"><rect width="256" height="256" fill="${color}"/></g>`;
}

function sealOutline(color) {
  return `<path fill="none" stroke="${color}" stroke-width="${SEAL.stroke}" d="${sealPath(SEAL)}"/>`;
}

const svg = (title, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="${title}">
  <title>${title}</title>
  ${letterMask()}
  ${body}
</svg>
`;

const files = {
  // 主图标：空心印框 + 实心 R。工具栏、扩展管理页、商店都用它。
  "handscroll-icon.svg": svg(
    "长卷 handscroll",
    `${sealOutline(INDIGO)}\n  ${letterGroup(INDIGO)}`,
  ),
  // 符号：只有字母 R，用于文档、深色底另取 paper 版。
  "handscroll-mark.svg": svg("长卷 符号", letterGroup(INDIGO)),
  "handscroll-mark-paper.svg": svg("长卷 符号（反白）", letterGroup(PAPER)),
};

for (const [name, content] of Object.entries(files)) {
  writeFileSync(join(DIR, name), content);
}
console.log("wrote " + Object.keys(files).join(", "));
