"use strict";
const {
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
} = PlateMask;
const $ = (id) => document.getElementById(id),
  v = $("view"),
  ctx = v.getContext("2d"),
  mag = $("mag").getContext("2d");
let img = null,
  name = "demo",
  W = 0,
  H = 0,
  cw = 0,
  ch = 0,
  dpr = 1,
  zoom = 1,
  tx = 0,
  ty = 0,
  tool = "edit",
  geometryTool = "edit",
  masks = [],
  selected = null,
  history = [],
  hi = -1,
  original = false,
  clean = false,
  drag = null,
  activeCorner = -1,
  pointers = new Map(),
  pinch = null,
  seq = 0,
  sampleTarget = 1,
  loadToken = 0,
  detectToken = 0,
  busy = false,
  activeImageURL = null,
  exporting = false,
  exportURL = null,
  shareData = null,
  exportEpoch = 0,
  snapHit = false;
const status = (t, w = false) => {
  $("status").textContent = t;
  $("status").className = "status" + (w ? " warn" : "");
};
const current = () => masks.find((m) => m.id === selected);
const scale = () => Math.min(cw / W, ch / H) * zoom;
const offset = () => [(cw - W * scale()) / 2 + tx, (ch - H * scale()) / 2 + ty];
function toScreen(p) {
  let [x, y] = offset(),
    s = scale();
  return [p[0] * W * s + x, p[1] * H * s + y];
}
function toNorm(x, y) {
  let [a, b] = offset(),
    s = scale();
  return [(x - a) / (W * s), (y - b) / (H * s)];
}
function normalize(q) {
  return q.map((p) => [p[0] / W, p[1] / H]);
}
function draw() {
  if (!img || !cw || !ch) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);
  let s = scale(),
    [x, y] = offset();
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.drawImage(img, 0, 0, W, H);
  if (!original) masks.forEach((m) => paint(ctx, m, W, H));
  ctx.restore();
  if (!clean && !original) {
    for (let m of masks) {
      let q = m.q.map(toScreen);
      path(ctx, q);
      ctx.strokeStyle = m.id === selected ? "#7db5ff" : "#b0e5c8";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (m.id === selected && (tool === "edit" || tool === "resize"))
        q.forEach(([a, b], i) => {
          ctx.beginPath();
          let r = i === activeCorner ? 8 : 6;
          if (tool === "resize") {
            ctx.rect(a - r, b - r, r * 2, r * 2);
          } else ctx.arc(a, b, r, 0, Math.PI * 2);
          ctx.fillStyle =
            i === activeCorner
              ? snapHit
                ? "#a8dfbf"
                : "#ffd29a"
              : tool === "resize"
                ? "#78cba2"
                : "#6ba5f8";
          ctx.fill();
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        });
    }
  }
}
function resize() {
  let r = v.getBoundingClientRect();
  cw = r.width;
  ch = r.height;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  v.width = Math.round(cw * dpr);
  v.height = Math.round(ch * dpr);
  draw();
}
if (typeof ResizeObserver !== "undefined")
  new ResizeObserver(resize).observe(v);
else window.addEventListener("resize", resize);
function refresh() {
  let m = current();
  $("masks").replaceChildren();
  masks.forEach((a, i) => {
    let b = document.createElement("button");
    b.textContent = i + 1 + " · " + (a.source === "auto" ? "自动" : "手动");
    b.className = a.id === selected ? "active" : "";
    b.onclick = () => {
      selected = a.id;
      activeCorner = -1;
      refresh();
      draw();
    };
    $("masks").append(b);
  });
  for (let id of [
    "remove",
    "autoColor",
    "pick",
    "color",
    "hex",
    "style",
    "color2",
    "hex2",
    "dir",
    "padding",
    "edgeMode",
    "feather",
    "resetShape",
    "center",
    "focusMask",
  ])
    $(id).disabled = !m;
  $("undo").disabled = hi <= 0;
  $("redo").disabled = hi >= history.length - 1;
  $("detect").disabled = !img || busy;
  $("export").disabled = exporting || !img || !masks.length;
  if (m) {
    $("color").value = m.color;
    $("hex").value = m.color.toUpperCase();
    $("color2").value = m.color2;
    $("hex2").value = m.color2.toUpperCase();
    $("style").value = m.style;
    $("dir").value = m.dir;
    $("padding").value = m.pad;
    $("padLabel").textContent = m.pad;
    $("edgeMode").value = m.edgeMode || "hard";
    $("feather").value = m.feather ?? 12;
    $("featherLabel").textContent = m.feather ?? 12;
    $("gradOptions").hidden = m.style !== "gradient";
  } else $("gradOptions").hidden = true;
  $("featherRow").hidden = !m || m.edgeMode !== "gaussian";
  draw();
}
function snapshot() {
  let state = { masks: copy(masks), selected };
  if (hi >= 0 && JSON.stringify(history[hi]) === JSON.stringify(state)) return;
  clearExport();
  history = history.slice(0, hi + 1);
  history.push(state);
  if (history.length > 80) history.shift();
  hi = history.length - 1;
  refresh();
}
function restore(i) {
  if (i < 0 || i >= history.length) return;
  clearExport();
  hi = i;
  masks = copy(history[i].masks);
  selected = history[i].selected;
  activeCorner = -1;
  refresh();
}
function fit() {
  zoom = 1;
  tx = ty = 0;
  zoomUI();
  draw();
}
function zoomUI() {
  $("zoom").value = zoom;
  $("zoomLabel").textContent = Math.round(zoom * 100) + "%";
}
function zoomAt(z, x = cw / 2, y = ch / 2) {
  if (!img) return;
  let p = toNorm(x, y);
  zoom = clamp(z, 1, 12);
  let s = scale();
  tx = x - p[0] * W * s - (cw - W * s) / 2;
  ty = y - p[1] * H * s - (ch - H * s) / 2;
  if (zoom === 1) tx = ty = 0;
  zoomUI();
  draw();
}
function setTool(t) {
  tool = t;
  if (t === "edit" || t === "resize") geometryTool = t;
  activeCorner = -1;
  snapStatus(false);
  original = false;
  clean = false;
  $("original").classList.remove("active");
  $("clean").classList.remove("active");
  document.querySelectorAll("[data-tool]").forEach((b) => {
    let on = b.dataset.tool === t;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  });
  $("hint").textContent = {
    edit: "拖动任意角独立调整；拖动内部移动",
    resize: "拖动方形角点等比缩放；拖动内部移动",
    pan: "拖动画布；双指或滚轮缩放",
    sample: "点击原图车身取色",
  }[t];
  v.style.cursor = t === "pan" ? "grab" : "crosshair";
  draw();
}
function add() {
  if (!img) return;
  let p = toNorm(cw / 2, ch / 2),
    w = Math.min(0.34, Math.max(0.025, 0.26 / zoom)),
    h = Math.min(0.24, (w * W) / H / 3.14),
    x = clamp(p[0], w / 2, 1 - w / 2),
    y = clamp(p[1], h / 2, 1 - h / 2);
  let m = newMask(
    [
      [x - w / 2, y - h / 2],
      [x + w / 2, y - h / 2],
      [x + w / 2, y + h / 2],
      [x - w / 2, y + h / 2],
    ],
    getSampler(),
    W,
    H,
    ++seq,
  );
  masks.push(m);
  selected = m.id;
  setTool("resize");
  snapshot();
  status("已新增色块，可等比缩放或切换四角编辑。");
}
let sampler = null;
function getSampler() {
  if (sampler) return sampler;
  let k = Math.min(1, 1400 / Math.max(W, H)),
    c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(W * k));
  c.height = Math.max(1, Math.round(H * k));
  let g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, 0, 0, c.width, c.height);
  let d = g.getImageData(0, 0, c.width, c.height);
  sampler = { w: c.width, h: c.height, d: d.data };
  c.width = c.height = 1;
  return sampler;
}
function pickAt(x, y) {
  let p = toNorm(x, y);
  if (!current() || p.some((a) => a < 0 || a > 1)) return;
  let a = getSampler(),
    arr = [];
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++)
      arr.push(getPixel(a, p[0] + dx / a.w, p[1] + dy / a.h));
  let col = hex(medianColor(arr));
  let m = current();
  if (sampleTarget === 2) m.color2 = col;
  else m.color = col;
  addSwatch(col);
  snapshot();
  setTool(geometryTool);
  status("已从原图采样 " + col.toUpperCase());
}
const palette = [
  "#919da9",
  "#dfe3e4",
  "#25292e",
  "#b1bac2",
  "#8e2f36",
  "#345a83",
];
function addSwatch(c) {
  if (!palette.includes(c)) palette.unshift(c);
  if (palette.length > 12) palette.pop();
  renderSwatches();
}
function renderSwatches() {
  $("swatches").replaceChildren();
  palette.forEach((c) => {
    let b = document.createElement("button");
    b.className = "swatch";
    b.style.background = c;
    b.title = c;
    b.setAttribute("aria-label", c);
    b.onclick = () => {
      let m = current();
      if (m) {
        m.color = c;
        snapshot();
      }
    };
    $("swatches").append(b);
  });
}
renderSwatches();
function loupe(p) {
  let z = +$("magnify").value;
  if (!z) return;
  let [x, y] = pixels([p], W, H)[0],
    size = 200 / (z * Math.max(scale(), 0.1));
  mag.fillStyle = "#171c22";
  mag.fillRect(0, 0, 200, 200);
  mag.save();
  mag.translate(100, 100);
  mag.scale(200 / size, 200 / size);
  mag.translate(-x, -y);
  mag.drawImage(img, 0, 0, W, H);
  mag.restore();
  mag.strokeStyle = "#7db5ff";
  mag.lineWidth = 2;
  mag.beginPath();
  mag.moveTo(0, 100);
  mag.lineTo(200, 100);
  mag.moveTo(100, 0);
  mag.lineTo(100, 200);
  mag.stroke();
  mag.strokeStyle = "#fff";
  mag.strokeRect(94, 94, 12, 12);
  $("loupe").style.display = "block";
}
function hideLoupe() {
  $("loupe").style.display = "none";
}
function snapCorner(q, i) {
  if (!$("snap").checked) return { q, hit: false };
  let p = pixels(q, W, H),
    a = p[i],
    prev = p[(i + 3) % 4],
    next = p[(i + 1) % 4],
    opp = p[(i + 2) % 4],
    limit = 14 / Math.max(scale(), 0.0001),
    candidates = [];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1],
    sub = (a, b) => [a[0] - b[0], a[1] - b[1]],
    len = (a) => Math.hypot(...a);
  function angleError(a, b) {
    let n = len(a) * len(b);
    return n
      ? Math.abs((Math.asin(clamp(dot(a, b) / n, -1, 1)) * 180) / Math.PI)
      : 90;
  }
  function add(b, priority) {
    let d = len(sub(a, b));
    if (d > limit || b[0] < 0 || b[0] > W || b[1] < 0 || b[1] > H) return;
    let t = copy(p);
    t[i] = b;
    let n = normalize(t);
    if (convex(n)) candidates.push({ q: n, d, priority });
  }
  let center = mid(prev, next),
    rad = len(sub(prev, next)) / 2,
    vec = sub(a, center),
    dist = len(vec);
  if (dist > 1e-6 && angleError(sub(prev, a), sub(next, a)) <= 8)
    add(
      [center[0] + (vec[0] * rad) / dist, center[1] + (vec[1] * rad) / dist],
      0,
    );
  // Snap moving vertex to perpendicular through either neighboring vertex.
  const projected = [];
  for (let b of [prev, next]) {
    let edge = sub(opp, b),
      n = len(edge);
    if (n < 1e-6) continue;
    let v = [-edge[1] / n, edge[0] / n],
      delta = sub(a, b),
      t = dot(delta, v);
    if (angleError(delta, edge) <= 8) {
      let f = [b[0] + v[0] * t, b[1] + v[1] * t];
      add(f, 1);
      projected.push({ b, v });
    }
  }
  if (projected.length === 2) {
    let [l, r] = projected,
      det = l.v[0] * r.v[1] - l.v[1] * r.v[0];
    if (Math.abs(det) > 1e-6) {
      let d = sub(r.b, l.b),
        t = (d[0] * r.v[1] - d[1] * r.v[0]) / det;
      add([l.b[0] + l.v[0] * t, l.b[1] + l.v[1] * t], -1);
    }
  }
  candidates.sort(
    (a, b) =>
      a.d + a.priority * limit * 0.35 - (b.d + b.priority * limit * 0.35),
  );
  return candidates.length
    ? { q: candidates[0].q, hit: true }
    : { q, hit: false };
}
function snapStatus(hit) {
  snapHit = hit;
  $("snapNote").textContent = hit
    ? "已吸附 90° 直角"
    : $("snap").checked
      ? "接近直角时吸附；透视调整可关闭。"
      : "自由四边形模式";
}
// Uniform image-space scaling about the opposite corner. Projection onto the
// original diagonal avoids aspect-ratio drift and respects rotated/trapezoid masks.
function uniformResize(q, i, target) {
  const anchor = q[(i + 2) % 4],
    a = q[i],
    vx = (a[0] - anchor[0]) * W,
    vy = (a[1] - anchor[1]) * H,
    den = vx * vx + vy * vy;
  if (den < 1e-8) return q;
  let k =
      ((target[0] - anchor[0]) * W * vx + (target[1] - anchor[1]) * H * vy) /
      den,
    max = Infinity;
  for (let p of q)
    for (let j = 0; j < 2; j++) {
      let d = p[j] - anchor[j];
      if (d > 1e-12) max = Math.min(max, (1 - anchor[j]) / d);
      else if (d < -1e-12) max = Math.min(max, -anchor[j] / d);
    }
  let minEdge = Math.min(
    ...q.map((p, j) =>
      Math.hypot(
        (p[0] - q[(j + 1) % 4][0]) * W,
        (p[1] - q[(j + 1) % 4][1]) * H,
      ),
    ),
  );
  let min = Math.max(0.001, Math.min(1, 4 / Math.max(minEdge, 0.001)));
  k = clamp(k, Math.min(min, max), max);
  let out = q.map((p) =>
    p.map((x, j) => clamp(anchor[j] + (x - anchor[j]) * k, 0, 1)),
  );
  return convex(out) ? out : q;
}
function pointerPos(e) {
  let r = v.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
}
function endDrag() {
  if (["corner", "resize", "move"].includes(drag?.type)) snapshot();
  drag = null;
  snapStatus(false);
  hideLoupe();
}
v.addEventListener("pointerdown", (e) => {
  if (!img || e.button > 0) return;
  e.preventDefault();
  let p = pointerPos(e);
  pointers.set(e.pointerId, p);
  v.setPointerCapture(e.pointerId);
  if (pointers.size === 2) {
    endDrag();
    let [a, b] = [...pointers.values()],
      c = mid(a, b);
    pinch = {
      dist: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1,
      z: zoom,
      anchor: toNorm(...c),
    };
    return;
  }
  if (pointers.size > 2) return;
  if (tool === "sample") {
    pickAt(...p);
    return;
  }
  if (tool === "pan" || clean || original) {
    drag = { type: "pan", p, tx, ty };
    return;
  }
  let m = current(),
    q = m?.q.map(toScreen),
    hit = q?.map((a) => Math.hypot(a[0] - p[0], a[1] - p[1]));
  if (hit && Math.min(...hit) < 25) {
    activeCorner = hit.indexOf(Math.min(...hit));
    drag = {
      type: tool === "resize" ? "resize" : "corner",
      id: m.id,
      i: activeCorner,
      p,
      base: copy(m.q),
    };
    loupe(m.q[activeCorner]);
    draw();
    return;
  }
  let n = toNorm(...p),
    found = [...masks].reverse().find((a) => inPoly(a.q, n));
  if (found) {
    selected = found.id;
    activeCorner = -1;
    drag = { type: "move", id: found.id, p, base: copy(found.q) };
    refresh();
  } else {
    activeCorner = -1;
    drag = { type: "pan", p, tx, ty };
    draw();
  }
});
v.addEventListener("pointermove", (e) => {
  if (!pointers.has(e.pointerId)) return;
  let p = pointerPos(e);
  pointers.set(e.pointerId, p);
  if (pinch && pointers.size >= 2) {
    let [a, b] = [...pointers.values()],
      c = mid(a, b);
    zoom = clamp(
      (pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1])) / pinch.dist,
      1,
      12,
    );
    let s = scale();
    tx = c[0] - pinch.anchor[0] * W * s - (cw - W * s) / 2;
    ty = c[1] - pinch.anchor[1] * H * s - (ch - H * s) / 2;
    if (zoom === 1) tx = ty = 0;
    zoomUI();
    draw();
    return;
  }
  if (!drag) return;
  if (drag.type === "pan") {
    tx = drag.tx + p[0] - drag.p[0];
    ty = drag.ty + p[1] - drag.p[1];
    draw();
    return;
  }
  let m = masks.find((a) => a.id === drag.id);
  if (!m) return;
  let dx = (p[0] - drag.p[0]) / (W * scale()),
    dy = (p[1] - drag.p[1]) / (H * scale()),
    q = copy(drag.base);
  if (drag.type === "resize") {
    let a = q[drag.i];
    m.q = uniformResize(q, drag.i, [a[0] + dx, a[1] + dy]);
    snapStatus(false);
    loupe(m.q[drag.i]);
  } else if (drag.type === "corner") {
    let a = q[drag.i];
    q[drag.i] = [clamp(a[0] + dx, 0, 1), clamp(a[1] + dy, 0, 1)];
    if (convex(q)) {
      let result = snapCorner(q, drag.i);
      m.q = result.q;
      snapStatus(result.hit);
      loupe(m.q[drag.i]);
    }
  } else {
    dx = clamp(
      dx,
      -Math.min(...q.map((a) => a[0])),
      1 - Math.max(...q.map((a) => a[0])),
    );
    dy = clamp(
      dy,
      -Math.min(...q.map((a) => a[1])),
      1 - Math.max(...q.map((a) => a[1])),
    );
    m.q = q.map((a) => [a[0] + dx, a[1] + dy]);
  }
  draw();
});
function pointerEnd(e) {
  pointers.delete(e.pointerId);
  if (pinch) {
    if (pointers.size < 2) {
      pinch = null;
      drag = null;
    }
    return;
  }
  endDrag();
}
for (let t of ["pointerup", "pointercancel", "lostpointercapture"])
  v.addEventListener(t, pointerEnd);
v.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    zoomAt(zoom * Math.exp(-e.deltaY * 0.002), ...pointerPos(e));
  },
  { passive: false },
);
async function detect() {
  if (!img || busy) return;
  let token = ++detectToken;
  busy = true;
  refresh();
  status("正在识别车牌…");
  await new Promise((r) => setTimeout(r, 30));
  if (token !== detectToken) return;
  try {
    let m = detectMask(getSampler(), W, H, ++seq);
    if (!m) {
      status("未发现可靠车牌候选，请手动新增色块。", true);
      return;
    }
    let c = current();
    if (c?.source === "auto") {
      m.id = c.id;
      masks[masks.indexOf(c)] = m;
    } else masks.push(m);
    selected = m.id;
    setTool("edit");
    snapshot();
    status("已定位车牌，请检查四角与颜色。");
  } catch (e) {
    status("自动识别失败：" + e.message + "。请使用手动模式。", true);
  } finally {
    busy = false;
    refresh();
  }
}
function setImage(source, n) {
  clearExport();
  detectToken++;
  busy = false;
  img = source;
  W = source.naturalWidth || source.width;
  H = source.naturalHeight || source.height;
  name = n;
  sampler = null;
  masks = [];
  selected = null;
  history = [];
  hi = -1;
  activeCorner = -1;
  setTool("edit");
  fit();
  snapshot();
  $("info").textContent = W + " × " + H + " px";
  $("exportStatus").textContent = "不上传照片，导出不保留原始 EXIF / GPS。";
  status("照片已加载，自动识别或手动新增色块。");
  refresh();
}
function importStatus(t, w = false) {
  $("importStatus").textContent = t;
  $("importStatus").className = w ? "warn" : "";
}
function releaseActiveURL() {
  if (activeImageURL) {
    URL.revokeObjectURL(activeImageURL);
    activeImageURL = null;
  }
}
function imageFromURL(src) {
  return new Promise((resolve, reject) => {
    let im = new Image(),
      done = false;
    const finish = (ok, err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      im.onload = im.onerror = null;
      if (ok && im.naturalWidth && im.naturalHeight) resolve(im);
      else reject(Error(err || "图片解码失败"));
    };
    let timer = setTimeout(() => finish(false, "图片读取超时"), 20000);
    im.onload = () => finish(true);
    im.onerror = () => finish(false, "浏览器无法解码此图片");
    im.src = src;
    if (im.complete && im.naturalWidth) finish(true);
  });
}
function readDataURL(f) {
  return new Promise((resolve, reject) => {
    let reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error("读取文件失败"));
    reader.onabort = () => reject(Error("读取文件已取消"));
    reader.readAsDataURL(f);
  });
}
async function loadFile(f) {
  if (!f) return;
  let token = ++loadToken,
    url = null,
    keep = false;
  importStatus("正在读取 " + f.name + "…");
  try {
    let im;
    try {
      url = URL.createObjectURL(f);
      im = await imageFromURL(url);
    } catch (e) {
      if (url) {
        URL.revokeObjectURL(url);
        url = null;
      }
      if (token !== loadToken) return;
      importStatus("正在尝试备用解码方式…");
      im = await imageFromURL(await readDataURL(f));
    }
    if (token !== loadToken) return;
    setImage(im, (f.name || "photo").replace(/\.[^.]+$/, ""));
    releaseActiveURL();
    activeImageURL = url;
    keep = true;
    importStatus("已导入 " + f.name + " · " + W + " × " + H + " px");
    requestAnimationFrame(() =>
      setTimeout(() => {
        if (token === loadToken) detect();
      }, 80),
    );
  } catch (e) {
    if (token === loadToken) {
      let message =
        "导入失败：" +
        (e.message || "无法读取图片") +
        "。请在 Safari/Chrome 中打开，或将 HEIC 转为 JPEG 后重试。";
      importStatus(message, true);
      status(message, true);
    }
  } finally {
    if (url && !keep) URL.revokeObjectURL(url);
  }
}

async function demo() {
  let token = ++loadToken;
  releaseActiveURL();
  importStatus("正在打开示例…");
  try {
    let im = await imageFromURL(DEMO_IMAGE);
    if (token !== loadToken) return;
    setImage(im, "plate-demo");
    importStatus("已打开示例。点击「导入照片」选择相册图片。");
    detect();
  } catch (e) {
    if (token === loadToken) importStatus("示例加载失败，请导入照片。", true);
  }
}
function bindColor(id, hid, key) {
  $(id).oninput = (e) => {
    let m = current();
    if (m) {
      m[key] = e.target.value;
      $(hid).value = m[key].toUpperCase();
      draw();
    }
  };
  $(id).onchange = () => {
    let m = current();
    if (m) {
      addSwatch(m[key]);
      snapshot();
    }
  };
  $(hid).onchange = (e) => {
    let m = current(),
      s = e.target.value.trim();
    if (/^#?[0-9a-f]{6}$/i.test(s) && m) {
      m[key] = "#" + s.replace("#", "").toLowerCase();
      addSwatch(m[key]);
      snapshot();
    } else refresh();
  };
}
bindColor("color", "hex", "color");
bindColor("color2", "hex2", "color2");
$("file").addEventListener("click", (e) => {
  e.currentTarget.value = "";
});
$("file").addEventListener("change", (e) => {
  const f = e.currentTarget.files && e.currentTarget.files[0];
  if (f) loadFile(f);
  else importStatus("没有选择图片，可重新导入。");
});
$("file").addEventListener("cancel", () =>
  importStatus("已取消选择，可重新导入照片。"),
);
window.addEventListener("error", (e) =>
  importStatus(
    "网页运行错误：" + e.message + "。请刷新或使用 Safari/Chrome 打开。",
    true,
  ),
);
$("demo").onclick = demo;
let drop = $("stage");
drop.ondragover = (e) => {
  e.preventDefault();
  $("dropHint").classList.add("on");
};
drop.ondragleave = () => $("dropHint").classList.remove("on");
drop.ondrop = (e) => {
  e.preventDefault();
  $("dropHint").classList.remove("on");
  loadFile(e.dataTransfer.files[0]);
};
document.querySelectorAll("[data-tool]").forEach(
  (b) =>
    (b.onclick = () => {
      if (b.dataset.tool === "sample") sampleTarget = 1;
      setTool(b.dataset.tool);
    }),
);
$("pick").onclick = () => {
  sampleTarget = 1;
  setTool("sample");
};
$("add").onclick = $("add2").onclick = add;
$("detect").onclick = detect;
$("remove").onclick = () => {
  masks = masks.filter((a) => a.id !== selected);
  selected = masks.at(-1)?.id ?? null;
  snapshot();
};
$("undo").onclick = () => restore(hi - 1);
$("redo").onclick = () => restore(hi + 1);
$("fit").onclick = fit;
$("zoom").oninput = (e) => zoomAt(+e.target.value);
$("plus").onclick = () => zoomAt(zoom * 1.35);
$("minus").onclick = () => zoomAt(zoom / 1.35);
$("original").onclick = () => {
  original = !original;
  clean = false;
  $("original").classList.toggle("active", original);
  $("clean").classList.remove("active");
  draw();
};
$("clean").onclick = () => {
  clean = !clean;
  original = false;
  $("clean").classList.toggle("active", clean);
  $("original").classList.remove("active");
  draw();
};
$("autoColor").onclick = () => {
  let m = current(),
    c = m && sampleAround(m, getSampler(), W, H);
  if (c) {
    m.color = c;
    m.color2 = darken(c);
    addSwatch(c);
    snapshot();
    status("已取色 " + c.toUpperCase() + "，可手动修正。");
  } else status("没有可靠颜色，请用吸管。", true);
};
$("style").onchange = (e) => {
  let m = current();
  if (m) {
    m.style = e.target.value;
    snapshot();
  }
};
$("dir").onchange = (e) => {
  let m = current();
  if (m) {
    m.dir = e.target.value;
    snapshot();
  }
};
$("padding").oninput = (e) => {
  let m = current();
  if (m) {
    m.pad = +e.target.value;
    $("padLabel").textContent = m.pad;
    draw();
  }
};
$("padding").onchange = snapshot;
$("edgeMode").onchange = (e) => {
  let m = current();
  if (m) {
    m.edgeMode = e.target.value;
    snapshot();
  }
};
$("feather").oninput = (e) => {
  let m = current();
  if (m) {
    m.feather = +e.target.value;
    $("featherLabel").textContent = m.feather;
    draw();
  }
};
$("feather").onchange = snapshot;
$("snap").onchange = () => {
  snapStatus(false);
  draw();
};
$("resetShape").onclick = () => {
  let m = current();
  if (m) {
    m.q = copy(m.initial);
    snapshot();
  }
};
$("focusMask").onclick = $("center").onclick = () => {
  let m = current();
  if (!m) return;
  let q = m.q,
    edge = m.pad + (m.edgeMode === "gaussian" ? m.feather : 0),
    center = q.reduce((a, b) => [a[0] + b[0] / 4, a[1] + b[1] / 4], [0, 0]),
    bw =
      (Math.max(...q.map((a) => a[0])) - Math.min(...q.map((a) => a[0]))) * W,
    bh =
      (Math.max(...q.map((a) => a[1])) - Math.min(...q.map((a) => a[1]))) * H;
  zoom = clamp(
    Math.min((cw * 0.65) / (bw + 2 * edge), (ch * 0.65) / (bh + 2 * edge)) /
      Math.min(cw / W, ch / H),
    1,
    12,
  );
  let s = scale();
  tx = (0.5 - center[0]) * W * s;
  ty = (0.5 - center[1]) * H * s;
  zoomUI();
  draw();
};
$("quality").oninput = (e) =>
  ($("qualityLabel").textContent = e.target.value + "%");
$("format").onchange = (e) =>
  ($("qualityRow").style.display =
    e.target.value === "image/png" ? "none" : "flex");
window.addEventListener("keydown", (e) => {
  if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName))
    return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
    e.preventDefault();
    restore(hi + (e.shiftKey ? 1 : -1));
    return;
  }
  let m = current(),
    d = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[e.key];
  if (m && d) {
    e.preventDefault();
    let q = copy(m.q),
      k = e.shiftKey ? 10 : 1;
    q = q.map((a, i) =>
      tool === "resize" || activeCorner === -1 || i === activeCorner
        ? [
            clamp(a[0] + (d[0] * k) / W, 0, 1),
            clamp(a[1] + (d[1] * k) / H, 0, 1),
          ]
        : a,
    );
    if (convex(q)) {
      m.q = q;
      snapshot();
    }
  }
});
function clearExport() {
  exportEpoch++;
  if (exportURL) {
    URL.revokeObjectURL(exportURL);
    exportURL = null;
  }
  shareData = null;
  $("exportActions").hidden = true;
  $("savePreview").removeAttribute("src");
  $("savePreview").classList.remove("visible");
  $("downloadFile").removeAttribute("href");
  $("openFile").removeAttribute("href");
  $("shareFile").hidden = true;
  $("exportStatus").textContent = "不上传照片，导出不保留原始 EXIF / GPS。";
}
function dataURLBlob(c, mime, quality) {
  let u = c.toDataURL(mime, quality);
  if (!u.startsWith("data:image/") || !u.includes(","))
    throw Error("画布尺寸超过浏览器限制");
  let parts = u.split(","),
    type = parts[0].match(/data:([^;]+)/)[1],
    bin = atob(parts[1]),
    bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}
function encodeCanvas(c, mime, quality) {
  return new Promise((resolve, reject) => {
    let done = false,
      timer;
    function finish(err, blob) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(blob);
    }
    function fallback(reason) {
      if (done) return;
      if (c.width * c.height > 12000000) {
        finish(Error(reason + "；请尝试较小尺寸"));
        return;
      }
      try {
        finish(null, dataURLBlob(c, mime, quality));
      } catch (e) {
        finish(Error(reason + "；备用编码失败：" + e.message));
      }
    }
    timer = setTimeout(() => fallback("图片编码超时"), 12000);
    if (typeof c.toBlob !== "function") {
      fallback("浏览器不支持 Blob 编码");
      return;
    }
    try {
      c.toBlob(
        (b) => (b && b.size ? finish(null, b) : fallback("图片编码返回空数据")),
        mime,
        quality,
      );
    } catch (e) {
      fallback(e.message);
    }
  });
}
function waitPaint() {
  return new Promise((r) => setTimeout(r, 60));
}
async function renderExport(source, sw, sh, maskList, mime, quality, limit) {
  let k = limit ? Math.min(1, limit / Math.max(sw, sh)) : 1,
    ow = Math.max(1, Math.round(sw * k)),
    oh = Math.max(1, Math.round(sh * k)),
    c = document.createElement("canvas");
  try {
    c.width = ow;
    c.height = oh;
    let g = c.getContext("2d");
    if (!g) throw Error("无法创建导出画布");
    if (mime === "image/jpeg") {
      g.fillStyle = "#fff";
      g.fillRect(0, 0, ow, oh);
    }
    g.drawImage(source, 0, 0, ow, oh);
    g.save();
    g.scale(ow / sw, oh / sh);
    maskList.forEach((m) => paint(g, m, sw, sh));
    g.restore();
    $("exportStatus").textContent = "正在编码 " + ow + " × " + oh + " px…";
    await waitPaint();
    let blob = await encodeCanvas(c, mime, quality);
    if (!blob.size) throw Error("生成了空文件");
    return { blob, ow, oh };
  } finally {
    c.width = c.height = 1;
  }
}
$("exportSize").onchange = () => {
  clearExport();
};
$("format").addEventListener("change", clearExport);
$("quality").addEventListener("change", clearExport);
$("export").onclick = async () => {
  if (!img || !masks.length || exporting) return;
  clearExport();
  let epoch = exportEpoch,
    source = img,
    sw = W,
    sh = H,
    maskList = copy(masks),
    base = name,
    mime = $("format").value,
    quality = +$("quality").value / 100,
    limit = +$("exportSize").value;
  exporting = true;
  refresh();
  $("exportStatus").textContent = "准备合成照片…";
  try {
    await waitPaint();
    if (epoch !== exportEpoch) return;
    let result = await renderExport(
      source,
      sw,
      sh,
      maskList,
      mime,
      quality,
      limit,
    );
    if (epoch !== exportEpoch) return;
    let { blob, ow, oh } = result;
    const exportFilename =
      base + "-masked." + (blob.type === "image/png" ? "png" : "jpg");
    exportURL = URL.createObjectURL(blob);
    let a = $("downloadFile");
    a.href = exportURL;
    a.download = exportFilename;
    $("openFile").href = exportURL;
    $("savePreview").src = exportURL;
    $("savePreview").classList.add("visible");
    $("exportActions").hidden = false;
    const mobile =
      matchMedia("(pointer: coarse)").matches ||
      /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (navigator.share && navigator.canShare) {
      try {
        const data = {
          files: [new File([blob], exportFilename, { type: blob.type })],
        };
        if (navigator.canShare(data)) shareData = data;
      } catch {
        // The exported image remains available through its object URL.
      }
    }
    const share = $("shareFile");
    share.hidden = !shareData;
    share.textContent = mobile ? "保存到相册" : "分享 / 存储";
    share.classList.toggle("primary", mobile);
    a.hidden = mobile;
    $("openFile").textContent = mobile ? "打开图片长按保存" : "打开图片";
    $("exportStatus").textContent =
      "已生成 " +
      ow +
      " × " +
      oh +
      " px · " +
      (blob.size / 1048576).toFixed(2) +
      (mobile
        ? shareData
          ? " MB。点「保存到相册」，在系统菜单中选择「存储图像」或相应的保存选项。"
          : " MB。打开图片后长按，选择保存到相册。"
        : " MB。可下载文件或打开图片。");
  } catch (e) {
    if (epoch === exportEpoch)
      $("exportStatus").textContent =
        "导出失败：" + e.message + "。请选择长边 4096 或 2560 后重试。";
  } finally {
    exporting = false;
    refresh();
  }
};
$("shareFile").onclick = async () => {
  const data = shareData;
  if (!data) return;
  try {
    await navigator.share(data);
  } catch (error) {
    if (error.name !== "AbortError" && shareData === data)
      $("exportStatus").textContent =
        "系统分享暂不可用，可打开图片后长按保存。";
  }
};

resize();
demo();

const panelTabs = document.querySelectorAll(".mobile-tabs button");
for (const tab of panelTabs) {
  tab.onclick = () => {
    for (const button of panelTabs) {
      const selected = button === tab;
      button.setAttribute("aria-pressed", String(selected));
      $(button.getAttribute("aria-controls")).classList.toggle(
        "selected-panel",
        selected,
      );
    }
    document.querySelector(".panel").scrollTop = 0;
  };
}

for (const toggle of document.querySelectorAll(".panel-toggle")) {
  toggle.onclick = () => {
    const expanded = toggle.getAttribute("aria-expanded") === "true";
    toggle.setAttribute("aria-expanded", String(!expanded));
  };
}
