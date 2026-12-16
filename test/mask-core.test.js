const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  detectMask,
  detectMasks,
  inPoly,
  shiftMask,
} = require("../mask-core.js");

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
  const masks = detectMasks({ w, h, d });
  assert.equal(masks.length, 1);
  const [mask] = masks;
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

test("separate neighboring blue plates and a green plate without duplicate masks", () => {
  const w = 360,
    h = 180;
  const d = new Uint8ClampedArray(w * h * 4).fill(255);
  const sample = { w, h, d };
  const plates = [
    [35, 40, [10, 62, 181], "blue"],
    [35, 71, [18, 44, 106], "blue"],
    [180, 94, [100, 200, 120], "green"],
  ];
  for (const [left, top, color, type] of plates) {
    for (let y = 0; y < 30; y++)
      for (let x = 0; x < 94; x++) {
        const ink = y >= 6 && y < 24 && x % 12 < 4;
        const rgb = ink
          ? type === "green"
            ? [0, 0, 0]
            : [255, 255, 255]
          : color;
        d.set(rgb, ((top + y) * w + left + x) * 4);
      }
  }
  const masks = detectMasks(sample, w, h, 8);
  assert.deepEqual(
    masks.map((m) => m.id),
    [8, 9, 10],
  );
  for (const [x, y, , type] of plates) {
    const hits = masks.filter((m) => inPoly(m.q, [(x + 47) / w, (y + 15) / h]));
    assert.equal(hits.length, 1);
    assert.equal(hits[0].plate, type);
    assert.equal(hits[0].color, "#ffffff");
    for (const [dx, dy] of [
      [3, 3],
      [90, 26],
    ])
      assert.ok(inPoly(hits[0].q, [(x + dx) / w, (y + dy) / h]));
  }
  assert.deepEqual(detectMask(sample).q, masks[0].q);
});

test("edge drag keeps the opposite edge fixed and movement stops at image bounds", () => {
  const q = [
    [0.2, 0.3],
    [0.6, 0.4],
    [0.6, 0.7],
    [0.2, 0.6],
  ];
  const edge = shiftMask(q, 0, -0.1, 400, 200, 0);
  assert.deepEqual(edge.slice(2), q.slice(2));
  assert.ok(edge[0][1] < q[0][1]);
  const dx = (edge[0][0] - q[0][0]) * 400;
  const dy = (edge[0][1] - q[0][1]) * 200;
  assert.ok(Math.abs(dx * 160 + dy * 20) < 1e-8);
  const moved = shiftMask(q, -1, 1, 400, 200);
  assert.deepEqual(moved[0][0], 0);
  assert.equal(moved[2][1], 1);
  assert.ok(Math.abs(moved[2][0] - 0.4) < 1e-8);
});

test("ignore small color artifacts and muted bodywork beside a blue plate", () => {
  const w = 900,
    h = 360,
    d = new Uint8ClampedArray(w * h * 4).fill(255);
  function box(left, top, width, height, color) {
    for (let y = top; y < top + height; y++)
      for (let x = left; x < left + width; x++) d.set(color, (y * w + x) * 4);
  }
  box(100, 100, 16, 6, [30, 75, 180]);
  box(620, 220, 46, 12, [87, 109, 130]);
  box(300, 180, 144, 46, [7, 82, 196]);
  box(302, 182, 140, 42, [255, 255, 255]);
  box(304, 184, 136, 38, [7, 82, 196]);
  const masks = detectMasks({ w, h, d });
  assert.equal(masks.length, 1);
  assert.equal(masks[0].plate, "blue");
  assert.ok(inPoly(masks[0].q, [372 / w, 181 / h]));
});
