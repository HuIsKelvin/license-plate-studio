const assert = require("node:assert/strict");
const { test } = require("node:test");
const { detectMask, inPoly } = require("../mask-core.js");

test("detect a green plate and sample the surrounding body color without a DOM", () => {
  const w = 160,
    h = 100;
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

test("locate a faint green plate beside a much larger irregular green region", () => {
  const w = 240,
    h = 120;
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tree = x > 6 && x < 138 && y < 48 - x * 0.27;
      const plate = x >= 155 && x < 211 && y >= 75 && y < 93;
      const ink = plate && y > 78 && y < 90 && x % 8 < 2;
      const color = tree
        ? [75, 115, 60]
        : plate && !ink
          ? [134, 140, 136]
          : [65, 45, 47];
      d.set([...color, 255], (y * w + x) * 4);
    }
  }
  const mask = detectMask({ w, h, d });
  assert.ok(mask);
  for (const [i, point] of [
    [155, 75],
    [211, 75],
    [211, 93],
    [155, 93],
  ].entries()) {
    assert.ok(
      Math.hypot(mask.q[i][0] * w - point[0], mask.q[i][1] * h - point[1]) < 4,
    );
  }
});
