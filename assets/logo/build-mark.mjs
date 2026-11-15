/**
 * 长卷 · logo 母版生成器
 *
 * 标记是"卷"：一条纸带绕着自己的心卷起来，纸头钝刀切在左上，收口处略收窄，
 * 暗示纸的厚度。整枚标志装进一方圆角墨印里，所以它在深色工具栏上也不会消失。
 *
 * 结构：外框（墨）+ 纸带（负形）。
 *   - 墨印：176 × 176 的正方形，圆角 40，居中于 256 的栅格
 *   - 纸带：从外圈半径 64 绕 1.1 周到内圈半径 24；带宽 24，收口收到 16
 *   - 因为纸带是从墨印上"挖"出来的，两者必须合进同一条 path，用 evenodd 填。
 *     描边无法参与这种挖空，所以纸带按"外沿正向 + 内沿反向"摊成一个多边形。
 *
 * 用法：node assets/logo/build-mark.mjs
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = dirname(fileURLToPath(import.meta.url));

const INK = "#221F18";
const TILE = {
  inset: 40,
  radius: 40,
};
const RIBBON = {
  radiusStart: 24,
  radiusEnd: 64,
  turns: 1.05,
  startDeg: -180,
  widthStart: 22,
  widthEnd: 22,
  samples: 120,
};

/** 折线路径：卷边是连续曲率，直接按采样点连线最稳，贝塞尔近似会在内圈自交。 */
function polylinePath(points) {
  const pt = ([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`;
  let d = "M" + pt(points[0]);
  for (let i = 1; i < points.length; i++) d += "L" + pt(points[i]);
  return d;
}

/** 纸带多边形：外沿顺着卷进去，内沿原路退回；两端做半圆收口，避免出现尖楔。 */
function ribbonPath({ radiusStart, radiusEnd, turns, startDeg, widthStart, widthEnd, samples, cx = 128, cy = 128 }) {
  const outerEdge = [];
  const innerEdge = [];
  let endWidth = widthStart;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const r = radiusStart + (radiusEnd - radiusStart) * t;
    const w = widthStart + (widthEnd - widthStart) * t;
    const a = ((startDeg + 360 * turns * t) * Math.PI) / 180;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    outerEdge.push([cx + (r + w / 2) * cos, cy + (r + w / 2) * sin]);
    innerEdge.push([cx + (r - w / 2) * cos, cy + (r - w / 2) * sin]);
    endWidth = w;
  }
  const pt = ([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`;
  const line = (points, first) => points.map((p, i) => (i === 0 && first ? "M" : "L") + pt(p)).join("");
  const capEnd = `A${(endWidth / 2).toFixed(2)} ${(endWidth / 2).toFixed(2)} 0 0 1 ${pt(innerEdge[innerEdge.length - 1])}`;
  const capStart = `A${(widthStart / 2).toFixed(2)} ${(widthStart / 2).toFixed(2)} 0 0 1 ${pt(outerEdge[0])}`;
  return (
    line(outerEdge, true) +
    capEnd +
    line([...innerEdge].reverse(), false) +
    capStart +
    "Z"
  );
}

/** 圆角方印，顺时针。 */
function tilePath({ inset, radius: r }) {
  const a = inset;
  const b = 256 - inset;
  return [
    `M${a + r} ${a}`,
    `H${b - r}`,
    `A${r} ${r} 0 0 1 ${b} ${a + r}`,
    `V${b - r}`,
    `A${r} ${r} 0 0 1 ${b - r} ${b}`,
    `H${a + r}`,
    `A${r} ${r} 0 0 1 ${a} ${b - r}`,
    `V${a + r}`,
    `A${r} ${r} 0 0 1 ${a + r} ${a}`,
    "Z",
  ].join(" ");
}

const svg = (title, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="${title}">
  <title>${title}</title>
${body}
</svg>
`;

const ribbon = ribbonPath(RIBBON);

const files = {
  // 主图标：墨印 + 挖空纸带。工具栏、扩展管理页、商店都用它。
  "handscroll-icon.svg": svg(
    "长卷 handscroll",
    `  <path fill="${INK}" fill-rule="evenodd" d="${tilePath(TILE)} ${ribbon}"/>`
  ),
  // 符号：只有纸带，用于纸底、文档页眉、深色背景上需要反白的场合另取 paper 版。
  "handscroll-mark.svg": svg("长卷 符号", `  <path fill="${INK}" d="${ribbon}"/>`),
  "handscroll-mark-paper.svg": svg(
    "长卷 符号（反白）",
    `  <path fill="#EDE6D6" d="${ribbon}"/>`
  ),
};

for (const [name, content] of Object.entries(files)) {
  writeFileSync(join(DIR, name), content);
}
console.log("wrote " + Object.keys(files).join(", "));
