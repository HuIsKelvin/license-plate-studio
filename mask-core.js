"use strict";
const PlateMask = (() => {
  const clamp = (a, l, h) => Math.min(h, Math.max(l, a)),
    copy = (a) => JSON.parse(JSON.stringify(a)),
    hex = (c) =>
      "#" +
      c
        .map((x) => clamp(Math.round(x), 0, 255).toString(16).padStart(2, "0"))
        .join(""),
    rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)),
    darken = (h, k = 0.83) => hex(rgb(h).map((x) => x * k));
  function pixels(q, W, H) {
    return q.map((p) => [p[0] * W, p[1] * H]);
  }
  function path(g, q) {
    g.beginPath();
    q.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)));
    g.closePath();
  }
  function mid(a, b) {
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  }
  function cross(a, b, c) {
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  }
  function convex(q) {
    return q.every((p, i) => cross(p, q[(i + 1) % 4], q[(i + 2) % 4]) > 1e-8);
  }
  function inPoly(q, p) {
    return q.every((a, i) => cross(a, q[(i + 1) % q.length], p) >= -1e-6);
  }
  // Expand a clockwise convex polygon by intersecting its outward-offset edge lines.
  function expanded(q, pad) {
    if (!pad) return q;
    let l = q.map((a, i) => {
      let b = q[(i + 1) % 4],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        n = Math.hypot(dx, dy) || 1;
      return { p: [a[0] + (dy / n) * pad, a[1] - (dx / n) * pad], d: [dx, dy] };
    });
    return l.map((b, i) => {
      let a = l[(i + 3) % 4],
        det = a.d[0] * b.d[1] - a.d[1] * b.d[0];
      if (Math.abs(det) < 1e-8) return q[i];
      let dx = b.p[0] - a.p[0],
        dy = b.p[1] - a.p[1],
        t = (dx * b.d[1] - dy * b.d[0]) / det;
      let r = [a.p[0] + t * a.d[0], a.p[1] + t * a.d[1]];
      return Math.hypot(r[0] - q[i][0], r[1] - q[i][1]) > pad * 8 ? q[i] : r;
    });
  }
  function paint(g, m, W, H) {
    let q = pixels(m.q, W, H),
      out = expanded(q, m.pad);
    let col = m.color;
    if (m.style === "gradient") {
      let a = m.dir === "vertical" ? mid(q[0], q[1]) : mid(q[0], q[3]),
        b = m.dir === "vertical" ? mid(q[3], q[2]) : mid(q[1], q[2]);
      let grad = g.createLinearGradient(...a, ...b);
      grad.addColorStop(0, m.color);
      grad.addColorStop(1, m.color2);
      col = grad;
    }
    g.save();
    // Feather only outside the opaque expanded polygon. Approximate a Gaussian
    // distance falloff with source-over compensated strokes; no Canvas.filter dependency.
    if (m.edgeMode === "gaussian" && m.feather > 0) {
      let radius = m.feather,
        sigma = radius / 3,
        steps = Math.min(48, Math.max(12, Math.ceil(radius)));
      let previous = 0;
      g.strokeStyle = col;
      g.lineJoin = "round";
      g.lineCap = "round";
      path(g, out);
      for (let i = steps; i >= 1; i--) {
        let d = (radius * i) / steps,
          midD = (radius * (i - 0.5)) / steps;
        let target = Math.exp(-0.5 * (midD / sigma) ** 2);
        g.globalAlpha = (target - previous) / (1 - previous);
        g.lineWidth = 2 * d;
        g.stroke();
        previous = target;
      }
      g.globalAlpha = 1;
    }
    path(g, out);
    g.fillStyle = col;
    g.fill();
    g.restore();
  }

  function getPixel(a, x, y) {
    let ix = clamp(Math.floor(x * a.w), 0, a.w - 1),
      iy = clamp(Math.floor(y * a.h), 0, a.h - 1),
      i = (iy * a.w + ix) * 4;
    return [a.d[i], a.d[i + 1], a.d[i + 2]];
  }
  function medianColor(arr) {
    if (!arr.length) return null;
    return [0, 1, 2].map((i) => {
      let a = arr.map((c) => c[i]).sort((x, y) => x - y);
      return a[Math.floor(a.length / 2)];
    });
  }
  function hsv(c) {
    let [r, g, b] = c.map((a) => a / 255),
      mx = Math.max(r, g, b),
      mn = Math.min(r, g, b),
      d = mx - mn,
      h =
        d === 0
          ? 0
          : mx === r
            ? 60 * (((g - b) / d) % 6)
            : mx === g
              ? 60 * ((b - r) / d + 2)
              : 60 * ((r - g) / d + 4);
    return [(h + 360) % 360, mx ? d / mx : 0, mx];
  }
  function sampleAround(m, aSampler, W, H) {
    let q = pixels(m.q, W, H),
      cent = q.reduce((a, b) => [a[0] + b[0] / 4, a[1] + b[1] / 4], [0, 0]),
      height =
        (Math.hypot(q[0][0] - q[3][0], q[0][1] - q[3][1]) +
          Math.hypot(q[1][0] - q[2][0], q[1][1] - q[2][1])) /
        2,
      groups = [];
    for (let i = 0; i < 4; i++) {
      let a = q[i],
        b = q[(i + 1) % 4],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        n = Math.hypot(dx, dy) || 1,
        arr = [];
      for (let t = 0.12; t < 0.9; t += 0.1)
        for (let k of [0.13, 0.27, 0.43]) {
          let x = a[0] + dx * t + (dy / n) * height * k,
            y = a[1] + dy * t - (dx / n) * height * k;
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          let c = getPixel(aSampler, x / W, y / H),
            [h, s, v] = hsv(c);
          if (h > 65 && h < 165 && s > 0.13 && v > 0.36) continue;
          arr.push(c);
        }
      let c = medianColor(arr);
      if (c) {
        let spread =
          arr.reduce(
            (a, b) => a + Math.hypot(...b.map((v, j) => v - c[j])),
            0,
          ) / arr.length;
        groups.push({ c, i, spread });
      }
    }
    if (!groups.length) return null;
    for (let a of groups) {
      a.score =
        groups.reduce(
          (s, b) =>
            s + Math.exp(-Math.hypot(...a.c.map((x, i) => x - b.c[i])) / 38),
          0,
        ) +
        (a.i === 0 ? 0.65 : a.i === 2 ? -0.35 : 0.1) -
        a.spread / 120;
    }
    groups.sort((a, b) => b.score - a.score);
    return hex(groups[0].c);
  }

  // Green segmentation, morphological closing, connected components, convex hull and quadrilateral fitting.
  function morph(a, w, h, r, dilate) {
    let b = new Uint8Array(w * h),
      out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      let count = 0;
      for (let x = -r; x < w + r; x++) {
        if (x + r < w && x + r >= 0) count += a[y * w + x + r];
        if (x - r - 1 >= 0 && x - r - 1 < w) count -= a[y * w + x - r - 1];
        if (x >= 0 && x < w)
          b[y * w + x] = dilate ? +(count > 0) : +(count === 2 * r + 1);
      }
    }
    for (let x = 0; x < w; x++) {
      let count = 0;
      for (let y = -r; y < h + r; y++) {
        if (y + r < h && y + r >= 0) count += b[(y + r) * w + x];
        if (y - r - 1 >= 0 && y - r - 1 < h) count -= b[(y - r - 1) * w + x];
        if (y >= 0 && y < h)
          out[y * w + x] = dilate ? +(count > 0) : +(count === 2 * r + 1);
      }
    }
    return out;
  }
  function hull(p) {
    p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let lo = [],
      up = [];
    for (let a of p) {
      while (lo.length > 1 && cross(lo.at(-2), lo.at(-1), a) <= 0) lo.pop();
      lo.push(a);
    }
    for (let a of p.slice().reverse()) {
      while (up.length > 1 && cross(up.at(-2), up.at(-1), a) <= 0) up.pop();
      up.push(a);
    }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  function area(p) {
    return (
      Math.abs(
        p.reduce((s, a, i) => {
          let b = p[(i + 1) % p.length];
          return s + a[0] * b[1] - a[1] * b[0];
        }, 0),
      ) / 2
    );
  }
  function quadFit(p) {
    let q = p.slice();
    while (q.length > 4) {
      let best = Infinity,
        k = 0;
      for (let i = 0; i < q.length; i++) {
        let a = Math.abs(
          cross(q[(i + q.length - 1) % q.length], q[i], q[(i + 1) % q.length]),
        );
        if (a < best) {
          best = a;
          k = i;
        }
      }
      q.splice(k, 1);
    }
    if (q.length !== 4) return null;
    let k = q.reduce((j, a, i) => (a[0] + a[1] < q[j][0] + q[j][1] ? i : j), 0);
    return q.slice(k).concat(q.slice(0, k));
  }
  function recoverPlateEdges(q, hp, a) {
    let { w, h, d } = a,
      short = Math.min(
        (Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) +
          Math.hypot(q[3][0] - q[2][0], q[3][1] - q[2][1])) /
          2,
        (Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1]) +
          Math.hypot(q[0][0] - q[3][0], q[0][1] - q[3][1])) /
          2,
      );
    function pixel(x, y) {
      x = Math.round(x);
      y = Math.round(y);
      if (x < 0 || y < 0 || x >= w || y >= h) return null;
      let i = (y * w + x) * 4;
      return [d[i], d[i + 1], d[i + 2]];
    }
    const med = (xs) =>
      xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    const lines = q.map((p, i) => {
      let b = q[(i + 1) % 4],
        dx = b[0] - p[0],
        dy = b[1] - p[1],
        n = Math.hypot(dx, dy) || 1,
        normal = [dy / n, -dx / n];
      return { p, dx, dy, n, normal, extra: 0 };
    });
    for (const line of lines) {
      const { p, dx, dy, n, normal } = line;
      const probe = Math.max(1, Math.min(3, short * 0.035));
      const longEdge = n > short * 1.5;
      const reach = Math.min(70, Math.max(3, short * 0.32));
      const step = Math.max(1, Math.round(short / 50));
      let bestScore = 0;
      // A fragmented corner can tilt a hull side. Fit each border against the
      // original pixels, allowing its endpoints to move by different amounts.
      for (const tilt of [0, -0.06, 0.06, -0.12, 0.12, -0.24, 0.24]) {
        for (
          let off = longEdge ? -Math.ceil(reach / 2) : -step;
          off <= reach;
          off += step
        ) {
          const contrasts = [];
          for (let j = 1; j <= 15; j++) {
            const t = j / 16;
            const shift = off + (t - 0.5) * n * tilt;
            const x = p[0] + dx * t + normal[0] * shift;
            const y = p[1] + dy * t + normal[1] * shift;
            const inside = pixel(x - normal[0] * probe, y - normal[1] * probe);
            const outside = pixel(x + normal[0] * probe, y + normal[1] * probe);
            if (!inside || !outside) continue;
            const tint = inside[1] - inside[0];
            const tintDrop = tint - (outside[1] - outside[0]);
            const contrast = Math.hypot(
              ...inside.map((v, k) => v - outside[k]),
            );
            contrasts.push(
              longEdge
                ? contrast * (tint >= 0 ? 1 : 0.35) + clamp(tintDrop, -40, 40)
                : contrast,
            );
          }
          if (contrasts.length < 12) continue;
          const score =
            med(contrasts) - Math.abs(off) * 2 - Math.abs(tilt) * 16;
          if (score <= Math.max(15, bestScore)) continue;
          bestScore = score;
          line.p = [
            p[0] - (normal[0] * n * tilt) / 2,
            p[1] - (normal[1] * n * tilt) / 2,
          ];
          line.dx = dx + normal[0] * n * tilt;
          line.dy = dy + normal[1] * n * tilt;
          line.extra = off;
        }
      }
      if (!bestScore) {
        line.extra = Math.min(
          reach,
          Math.max(
            0,
            ...hp.map(
              (v) => (v[0] - p[0]) * normal[0] + (v[1] - p[1]) * normal[1],
            ),
          ),
        );
      }
    }
    let out = lines.map((b, i) => {
      let a = lines[(i + 3) % 4],
        ap = [a.p[0] + a.normal[0] * a.extra, a.p[1] + a.normal[1] * a.extra],
        bp = [b.p[0] + b.normal[0] * b.extra, b.p[1] + b.normal[1] * b.extra],
        det = a.dx * b.dy - a.dy * b.dx;
      if (Math.abs(det) < 1e-8) return q[i];
      let t = ((bp[0] - ap[0]) * b.dy - (bp[1] - ap[1]) * b.dx) / det;
      return [ap[0] + t * a.dx, ap[1] + t * a.dy];
    });
    return convex(out) && area(out) < area(q) * 2.7
      ? out
      : expanded(q, Math.max(2, short * 0.1));
  }
  function detectQuad(a) {
    const { w, h, d } = a,
      N = w * h,
      raw = new Uint8Array(N);
    let greens = 0;
    for (let i = 0, j = 0; i < N; i++, j += 4) {
      let r = d[j],
        g = d[j + 1],
        b = d[j + 2],
        max = Math.max(r, g, b),
        min = Math.min(r, g, b),
        delta = max - min;
      // Night lighting can leave the plate almost gray, with a small green bias.
      if (g >= 85 && g >= r + 3 && g >= b - 8 && delta <= 32) {
        raw[i] = 1;
        greens++;
        continue;
      }
      if (
        g < 65 ||
        delta < 13 ||
        g < r + 5 ||
        g < b - 3 ||
        delta / max < 0.075 ||
        delta / max > 0.88
      )
        continue;
      let hue =
        max === r
          ? 60 * (((g - b) / delta) % 6)
          : max === g
            ? 60 * ((b - r) / delta + 2)
            : 60 * ((r - g) / delta + 4);
      if (hue >= 65 && hue <= 168) {
        raw[i] = 1;
        greens++;
      }
    }
    if (greens < 20) return null;
    let base = clamp(Math.round(Math.max(w, h) / 420), 1, 5),
      radii = [...new Set([base, base * 3, base * 6, base * 12])],
      queue = new Int32Array(N),
      candidates = [];
    // Closing across multiple gap sizes reconnects green fragments interrupted by
    // gray/black mosaic tiles, without using text recognition or a cloud model.
    for (let r of radii) {
      let mask = morph(morph(raw, w, h, r, true), w, h, r, false);
      for (let i = 0; i < N; i++) if (raw[i]) mask[i] = 1;
      for (let i = 0; i < N; i++) {
        if (!mask[i]) continue;
        let head = 0,
          tail = 1;
        queue[0] = i;
        mask[i] = 0;
        let x0 = w,
          y0 = h,
          x1 = 0,
          y1 = 0,
          nraw = 0,
          rows = new Map();
        while (head < tail) {
          let j = queue[head++],
            x = j % w,
            y = Math.floor(j / w);
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
          nraw += raw[j];
          let row = rows.get(y);
          if (row) {
            row[0] = Math.min(row[0], x);
            row[1] = Math.max(row[1], x);
          } else rows.set(y, [x, x]);
          for (let k of [
            x > 0 ? j - 1 : -1,
            x < w - 1 ? j + 1 : -1,
            y > 0 ? j - w : -1,
            y < h - 1 ? j + w : -1,
          ])
            if (k >= 0 && mask[k]) {
              mask[k] = 0;
              queue[tail++] = k;
            }
        }
        let bw = x1 - x0 + 1,
          bh = y1 - y0 + 1;
        if (
          nraw < 25 ||
          tail < 45 ||
          bw < 12 ||
          bh < 5 ||
          tail > N * 0.16 ||
          bw / bh > 12 ||
          bw / bh < 0.5
        )
          continue;
        let p = [];
        for (let [y, [l, rr]] of rows) p.push([l, y], [rr, y]);
        let hp = hull(p),
          q = quadFit(hp);
        if (!q || !convex(q)) continue;
        let ar = area(q),
          ha = area(hp);
        if (ar < 35 || ar / ha < 0.73 || tail / ha < 0.48) continue;
        let edge = q.map((p, i) =>
            Math.hypot(p[0] - q[(i + 1) % 4][0], p[1] - q[(i + 1) % 4][1]),
          ),
          ratio = Math.max(
            (edge[0] + edge[2]) / (edge[1] + edge[3]),
            (edge[1] + edge[3]) / (edge[0] + edge[2]),
          ),
          fill = nraw / Math.max(ar, 1);
        const oppositeBalance =
          (Math.min(edge[0], edge[2]) / Math.max(edge[0], edge[2])) *
          (Math.min(edge[1], edge[3]) / Math.max(edge[1], edge[3]));
        const rectangularity =
          (4 * ar) / ((edge[0] + edge[2]) * (edge[1] + edge[3]));
        if (
          ratio < 1.6 ||
          ratio > 6 ||
          fill < 0.2 ||
          rectangularity < 0.78 ||
          oppositeBalance < 0.42
        )
          continue;
        // Prefer coherent long plate shapes and actual green support rather than a
        // tiny, dense green fragment. Penalize large synthetic bridges.
        let score =
          (3 * ar) / ha +
          1.7 * Math.min(tail / ha, 1) +
          1.9 * Math.exp(-Math.abs(Math.log(ratio / 2.9))) +
          0.45 * Math.min(3, Math.log1p(nraw / 40)) +
          2 * Math.log(oppositeBalance) +
          Math.log(rectangularity) +
          0.45 * Math.min(1, fill / 0.55) -
          0.5 * Math.max(0, 0.32 - fill) -
          0.18 * Math.log2(r / base);
        candidates.push({ q, hp, score });
      }
    }
    candidates.sort((a, b) => b.score - a.score);

    for (let c of candidates.slice(0, 18)) {
      if (c.score < 5.6) break;
      let qp = recoverPlateEdges(c.q, c.hp, a).map((p) => [
        clamp(p[0] / w, 0, 1),
        clamp(p[1] / h, 0, 1),
      ]);
      if (convex(qp)) return qp;
    }
    return null;
  }

  function newMask(q, sampler, W, H, id, source = "manual") {
    let m = {
      id,
      q: copy(q),
      initial: copy(q),
      source,
      color: "#909ca8",
      color2: "#707b85",
      style: "solid",
      dir: "horizontal",
      edgeMode: "hard",
      feather: 12,
      pad: Math.min(40, Math.max(2, Math.round(Math.min(W, H) / 500))),
    };
    let c = sampleAround(m, sampler, W, H);
    if (c) {
      m.color = c;
      m.color2 = darken(c);
    }
    return m;
  }

  function detectMask(sampler, width = sampler.w, height = sampler.h, id = 1) {
    const quad = detectQuad(sampler);
    return quad ? newMask(quad, sampler, width, height, id, "auto") : null;
  }

  return {
    clamp,
    copy,
    hex,
    darken,
    pixels,
    path,
    mid,
    convex,
    inPoly,
    paint,
    getPixel,
    medianColor,
    sampleAround,
    detectMask,
    newMask,
  };
})();
if (typeof module === "object" && module.exports) module.exports = PlateMask;
