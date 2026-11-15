// One-off: candidates for the 16 px cut, rendered at 16 px and upscaled 8x
// (nearest neighbour) so the pixel result is judgeable.
"use strict";
const fs = require("fs");
const dir = "assets/logo/refine";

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
  "M84 36 H172 A48 48 0 0 1 220 84 V172 A48 48 0 0 1 172 220 H84 A48 48 0 0 1 36 172 V84 A48 48 0 0 1 84 36 Z";

const small = {
  s1: { R0: 30, R1: 66, turns: 0.92, startDeg: -200, width: 34 },
  s2: { R0: 34, R1: 68, turns: 0.8, startDeg: -190, width: 40 },
  s3: { R0: 26, R1: 70, turns: 1.0, startDeg: -210, width: 30, widthEnd: 24 },
};

for (const [name, cfg] of Object.entries(small)) {
  fs.writeFileSync(
    `${dir}/${name}.svg`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
  <path fill="#221F18" fill-rule="evenodd" d="${tile} ${ribbon(cfg)}"/>
</svg>\n`
  );
}
console.log(Object.keys(small).join(" "));
