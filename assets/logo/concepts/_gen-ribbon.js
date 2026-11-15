// One-off generator: draws the "rolled sheet" ribbon as a filled polygon.
// A stroke can't be punched out of a solid tile without a mask, so the spiral is
// built as an outer edge + inner edge polygon and combined with the tile under
// fill-rule="evenodd". Output: assets/logo/concepts/g-*.svg
"use strict";
const fs = require("fs");

function ribbon({ R0, R1, turns, startDeg, width, cx = 128, cy = 128, N = 200 }) {
  const out = [];
  const inn = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const r = R0 + (R1 - R0) * t;
    const a = ((startDeg + 360 * turns * t) * Math.PI) / 180;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    out.push([cx + (r + width / 2) * ux, cy + (r + width / 2) * uy]);
    inn.push([cx + (r - width / 2) * ux, cy + (r - width / 2) * uy]);
  }
  const f = (p) => p[0].toFixed(2) + " " + p[1].toFixed(2);
  let d = "M" + f(out[0]);
  for (let i = 1; i < out.length; i++) d += "L" + f(out[i]);
  for (let i = inn.length - 1; i >= 0; i--) d += "L" + f(inn[i]);
  return d + "Z";
}

const cutA = ribbon({ R0: 24, R1: 64, turns: 1.05, startDeg: -90, width: 22 });
const tile =
  "M80 40 H176 A40 40 0 0 1 216 80 V176 A40 40 0 0 1 176 216 H80 A40 40 0 0 1 40 176 V80 A40 40 0 0 1 80 40 Z";
fs.writeFileSync(
  "assets/logo/concepts/g-seal-roll.svg",
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
  <title>长卷 · 印卷</title>
  <path fill="#221F18" fill-rule="evenodd" d="${tile} ${cutA}"/>
</svg>\n`
);

const sym = ribbon({ R0: 34, R1: 90, turns: 1.12, startDeg: -88, width: 30 });
fs.writeFileSync(
  "assets/logo/concepts/g-symbol.svg",
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
  <title>长卷 · 卷心（符号）</title>
  <path fill="#221F18" d="${sym}"/>
</svg>\n`
);
console.log("ok");
