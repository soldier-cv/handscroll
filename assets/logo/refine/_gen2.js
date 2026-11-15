// One-off: second round of shape variants (rotation + tapered paper edge).
"use strict";
const fs = require("fs");
const outDir = "assets/logo/refine";

function ribbon({ R0, R1, turns, startDeg, width, widthEnd, cx = 128, cy = 128, N = 240 }) {
  const end = widthEnd === undefined ? width : widthEnd;
  const out = [];
  const inn = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const r = R0 + (R1 - R0) * t;
    const w = width + (end - width) * t;
    const a = ((startDeg + 360 * turns * t) * Math.PI) / 180;
    out.push([cx + (r + w / 2) * Math.cos(a), cy + (r + w / 2) * Math.sin(a)]);
    inn.push([cx + (r - w / 2) * Math.cos(a), cy + (r - w / 2) * Math.sin(a)]);
  }
  const f = (p) => p[0].toFixed(2) + " " + p[1].toFixed(2);
  let d = "M" + f(out[0]);
  for (let i = 1; i < out.length; i++) d += "L" + f(out[i]);
  for (let i = inn.length - 1; i >= 0; i--) d += "L" + f(inn[i]);
  return d + "Z";
}

const tile =
  "M80 40 H176 A40 40 0 0 1 216 80 V176 A40 40 0 0 1 176 216 H80 A40 40 0 0 1 40 176 V80 A40 40 0 0 1 80 40 Z";

const variants = {
  v5: { R0: 26, R1: 62, turns: 1.2, startDeg: -205, width: 21 },
  v6: { R0: 24, R1: 64, turns: 1.1, startDeg: -230, width: 24, widthEnd: 16 },
  v7: { R0: 26, R1: 63, turns: 1.22, startDeg: -208, width: 24, widthEnd: 17 },
  v8: { R0: 24, R1: 64, turns: 1.35, startDeg: -218, width: 23, widthEnd: 17 },
};

for (const [name, cfg] of Object.entries(variants)) {
  const cut = ribbon(cfg);
  fs.writeFileSync(
    `${outDir}/${name}.svg`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
  <path fill="#221F18" fill-rule="evenodd" d="${tile} ${cut}"/>
</svg>\n`
  );
}
console.log(Object.keys(variants).join(" "));
