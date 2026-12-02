const assert = require("node:assert/strict");
const { test } = require("node:test");
const { detectMask, inPoly } = require("../mask-core.js");

test("detect a green plate and sample the surrounding body color without a DOM", () => {
  const w = 160, h = 100;
  const d = new Uint8ClampedArray(w * h * 4).fill(255);
  const sampler = { w, h, d };
  assert.equal(detectMask(sampler), null);
  for (let y = 45; y < 59; y++) {
    for (let x = 56; x < 104; x++) d.set([100, 200, 120, 255], (y * w + x) * 4);
  }
  const mask = detectMask(sampler, 1600, 1000);
  assert.ok(inPoly(mask.q, [0.5, 0.52]));
  assert.equal(mask.color, "#ffffff");
});
