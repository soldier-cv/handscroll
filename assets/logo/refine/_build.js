// One-off: build a comparison sheet with the variant SVGs inlined (headless Chrome
// will not load <object> from file://), then it is screenshotted by render_png.py.
"use strict";
const fs = require("fs");
const dir = "assets/logo/refine";
const names = process.argv.slice(2).length ? process.argv.slice(2) : ["v1", "v2", "v3", "v4", "v5"];
const sizes = [128, 64, 32, 16];

const cell = (svg, label, size) =>
  `<div class="cell"><div class="pic" style="width:${size}px;height:${size}px">${svg}</div><div class="lbl">${label}</div></div>`;

const rows = names
  .map((n) => {
    const raw = fs.readFileSync(`${dir}/${n}.svg`, "utf8");
    const inner = raw.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
    const svg = (s) =>
      `<svg viewBox="0 0 256 256" width="${s}" height="${s}" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
    return (
      `<div class="row">` +
      sizes.map((s) => cell(svg(s), `${n} · ${s}`, s)).join("") +
      `</div>`
    );
  })
  .join("");

fs.writeFileSync(
  `${dir}/compare.html`,
  `<html><head><meta charset="utf-8"><style>
  body{margin:0;padding:28px;background:#fff;color:#221F18;font:13px/1.4 "Microsoft YaHei",sans-serif}
  .h{font-size:15px;margin-bottom:16px}
  .row{display:flex;gap:28px;align-items:flex-end;margin-bottom:16px}
  .cell{text-align:center;width:132px}
  .pic{display:flex;justify-content:center;align-items:flex-end;margin:0 auto 6px;height:128px}
  .lbl{font-size:11px;color:#8a8272}
  </style></head><body>
  <div class="h">A · 卷心 · 印 —— 五个变体，128 / 64 / 32 / 16</div>
  ${rows}
  </body></html>`
);
console.log("ok");
