// One-off: rotate the tile-with-spiral cut to find the least letter-like rotation.
"use strict";
const fs = require("fs");
const { execFileSync } = require("child_process");

function ribbon({ R0, R1, turns, startDeg, width, cx = 128, cy = 128, N = 200 }) {
  const out = [];
  const inn = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const r = R0 + (R1 - R0) * t;
    const a = ((startDeg + 360 * turns * t) * Math.PI) / 180;
    out.push([cx + (r + width / 2) * Math.cos(a), cy + (r + width / 2) * Math.sin(a)]);
    inn.push([cx + (r - width / 2) * Math.cos(a), cy + (r - width / 2) * Math.sin(a)]);
  }
  const f = (p) => p[0].toFixed(2) + " " + p[1].toFixed(2);
  let d = "M" + f(out[0]);
  for (let i = 1; i < out.length; i++) d += "L" + f(out[i]);
  for (let i = inn.length - 1; i >= 0; i--) d += "L" + f(inn[i]);
  return d + "Z";
}

const tile =
  "M80 40 H176 A40 40 0 0 1 216 80 V176 A40 40 0 0 1 176 216 H80 A40 40 0 0 1 40 176 V80 A40 40 0 0 1 80 40 Z";

for (const deg of [-180, -90, 0, 90]) {
  const cut = ribbon({ R0: 24, R1: 64, turns: 1.05, startDeg: deg, width: 22 });
  const name = "assets/logo/concepts/rot-" + (deg < 0 ? "m" + Math.abs(deg) : deg) + ".svg";
  fs.writeFileSync(
    name,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
  <path fill="#221F18" fill-rule="evenodd" d="${tile} ${cut}"/>
</svg>\n`
  );
}
console.log("ok");
