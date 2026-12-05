const root = document.documentElement;
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const PAL = ["#f0582e", "#e0305a", "#7b4bd8", "#3d5fd6", "#2fbf8a", "#e8c23a", "#ff7aa8"];
const PAL_DAY = ["#f26a3d", "#e2456e", "#8a63e0", "#4f74e6", "#36b88c", "#e9bd36", "#ff8fb6"];
const GLOW = 5;
const SPEC = ["#e03a3a", "#f08a2a", "#f2d24a", "#3ab36a", "#3a7ad8", "#7a4ad8"];
let seed = 7, dpr = Math.min(devicePixelRatio, 2);
const R = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const pick = (a) => a[R() * a.length | 0];
const between = ([a, b]) => a + R() * (b - a);
const clamp = (v, m) => Math.max(-m, Math.min(m, v));
const isDark = () => root.dataset.theme === "dark";
// 字体加载失败时不中断绘制，退回备用字体
const loadFont = (spec, text) => document.fonts.load(spec, text).catch(() => []);

// 两种主题是同一幅画的两种状态：黑夜是黑底虹彩，白天是粉彩画在白纸上
function theme() {
  return isDark()
    ? { sheet: "#0b0810", hatch: "#07050a", hatchA: [.55, .95], hatchN: 260, pal: PAL, colA: [.25, .8], eyeA: .8, ink: "#f3eee4", smudge: "#07050a", smudgeA: [.45, .85], tile: "#1f1826", tileA: [.3, .55] }
    : { sheet: "#f6f1e6", hatch: "#2e2238", hatchA: [.16, .46], hatchN: 640, pal: PAL_DAY, colA: [.3, .75], eyeA: .6, ink: "#1d1622", smudge: "#f6f1e6", smudgeA: [.6, .92], tile: "#2a2230", tileA: [.02, .04] };
}

// ---- 绘制工具 ----
function prep(c, w, h, scale) {
  c.width = Math.round(w * scale); c.height = Math.round(h * scale);
  const x = c.getContext("2d"); x.setTransform(scale, 0, 0, scale, 0, 0); x.lineCap = "round"; x.lineJoin = "round";
  return x;
}
function scribble(c, x, y, len, ang, width, color, alpha) {
  c.strokeStyle = color; c.globalAlpha = alpha; c.lineWidth = width;
  c.beginPath(); c.moveTo(x, y);
  const n = 3 + (len / 18 | 0);
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    c.lineTo(x + Math.cos(ang) * len * t + (R() - .5) * width, y + Math.sin(ang) * len * t + (R() - .5) * width);
  }
  c.stroke();
}
// 毛边遮罩：轮廓沿周长低频起伏（不是矩形），边缘再涂一圈油画棒毛刺
function edgeMask(w, h, inset, amp, wave = 0) {
  const m = document.createElement("canvas"), c = prep(m, w, h, dpr);
  const per = 2 * (w + h), ph = [R() * 6.28, R() * 6.28, R() * 6.28];
  const at = (s) => {
    if (s < w) return [s, 0, 0, -1];
    if (s < w + h) return [w, s - w, 1, 0];
    if (s < 2 * w + h) return [w - (s - w - h), h, 0, 1];
    return [0, h - (s - 2 * w - h), -1, 0];
  };
  const pts = [];
  for (let s = 0; s < per; s += amp * .5) {
    const u = s / per, n = .5 * Math.sin(u * 6.28 * 3 + ph[0]) + .3 * Math.sin(u * 6.28 * 7 + ph[1]) + .2 * Math.sin(u * 6.28 * 13 + ph[2]);
    const [x, y, nx, ny] = at(s), d = inset + wave * (.5 + .5 * n);
    pts.push([x - nx * d, y - ny * d, nx, ny]);
  }
  c.fillStyle = "#000"; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill();
  for (const [x, y, nx, ny] of pts) scribble(c, x - nx * amp * .4, y - ny * amp * .4, R() * amp + amp * .4, Math.atan2(ny, nx) + (R() - .5) * .9, amp * (.5 + R() * .6), "#000", 1);
  return m;
}
// 颗粒：一块随机明暗的噪点贴片，只叠在已有颜料上（source-atop），画一次就固定
let grainTile;
function grain(c, x, y, w, h) {
  if (!grainTile) {
    grainTile = document.createElement("canvas"); grainTile.width = grainTile.height = 256;
    const g = grainTile.getContext("2d"), d = g.createImageData(256, 256);
    for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.random() < .5 ? 0 : 255; d.data[i + 3] = Math.random() * 255; }
    g.putImageData(d, 0, 0);
  }
  const pat = c.createPattern(grainTile, "repeat"); pat.setTransform(new DOMMatrix().scale(1 / dpr));
  c.save(); c.globalCompositeOperation = "source-atop"; c.globalAlpha = isDark() ? .14 : .1; c.fillStyle = pat; c.fillRect(x, y, w, h); c.restore();
}
function applyMask(c, m, w, h) {
  c.globalAlpha = 1; c.globalCompositeOperation = "destination-in"; c.drawImage(m, 0, 0, w, h); c.globalCompositeOperation = "source-over";
}
function wobble(points, close) {
  return "M" + points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(" L") + (close ? " Z" : "");
}
function wobblyCircle(cx, cy, r, jit, n = 22, turns = 1) {
  const a0 = R() * 6.28;
  return wobble(Array.from({ length: Math.round(n * turns) + 1 }, (_, i) => {
    const a = a0 + i / n * 6.28, rr = r + (R() - .5) * jit;
    return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr];
  }));
}

// ---- 手绘装饰：只生成一次 ----
function decorate() {
  seed = 101;
  // 正文里的分隔线、引用、代码块，也用同一套手绘语言
  document.querySelectorAll(".prose hr").forEach((hr) => { const d = document.createElement("div"); d.className = "line"; d.dataset.line = ""; hr.replaceWith(d); });
  document.querySelectorAll(".prose blockquote, .prose .highlight").forEach((el) => { el.dataset.scrap = ""; });
  document.querySelectorAll("[data-line]").forEach((el) => {
    const pts = (amp) => Array.from({ length: 15 }, (_, i) => [i / 14 * 1000, 6 + (R() - .5) * amp]);
    el.innerHTML = `<svg viewBox="0 0 1000 12" preserveAspectRatio="none" aria-hidden="true">
      <path d="${wobble(pts(5))}" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
      <path d="${wobble(pts(7).slice(1, 13))}" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity=".55" vector-effect="non-scaling-stroke"/></svg>`;
  });
  document.querySelectorAll("[data-scrap]").forEach((el) => {
    const p = [], j = () => (R() * 4).toFixed(1);
    for (let i = 0; i <= 12; i++) p.push(`${(i / 12 * 100).toFixed(1)}% ${j()}px`);
    for (let i = 1; i <= 5; i++) p.push(`calc(100% - ${j()}px) ${(i / 6 * 100).toFixed(1)}%`);
    for (let i = 12; i >= 0; i--) p.push(`${(i / 12 * 100).toFixed(1)}% calc(100% - ${j()}px)`);
    for (let i = 5; i >= 1; i--) p.push(`${j()}px ${(i / 6 * 100).toFixed(1)}%`);
    el.style.clipPath = `polygon(${p.join(",")})`;
  });
  document.querySelectorAll(".track .no").forEach((el) => {
    const a0 = R() * 6.28, pts = Array.from({ length: 30 }, (_, i) => {
      const a = a0 + i / 26 * 6.28, j = 1 + (R() - .5) * .12;
      return [50 + Math.cos(a) * 46 * j, 50 + Math.sin(a) * 44 * j];
    });
    el.insertAdjacentHTML("beforeend", `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${wobble(pts)}" pathLength="100" vector-effect="non-scaling-stroke"/></svg>`);
  });
  document.querySelectorAll(".knob").forEach((k) => {
    const color = k.dataset.fx === "gain" ? "var(--ember)" : "var(--violet)";
    const ticks = Array.from({ length: 11 }, (_, i) => {
      const a = (-135 + i * 27) * Math.PI / 180, s = Math.sin(a), c = -Math.cos(a);
      return `<line x1="${30 + s * 24}" y1="${30 + c * 24}" x2="${30 + s * (28 + R() * 2)}" y2="${30 + c * (28 + R() * 2)}"/>`;
    }).join("");
    k.innerHTML = `<svg viewBox="0 0 60 60" aria-hidden="true">
      <g stroke="var(--scrap-ink)" stroke-width="1.6" stroke-linecap="round">${ticks}</g>
      <path d="${wobblyCircle(30, 30, 18, 1.6)}" fill="var(--scrap)" stroke="var(--scrap-ink)" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="${wobblyCircle(30, 30, 18.8, 2, 22, .8)}" fill="none" stroke="var(--scrap-ink)" stroke-width="1" opacity=".6"/>
      <g class="ptr"><line x1="30" y1="30" x2="30" y2="15" stroke="${color}" stroke-width="3.6" stroke-linecap="round"/></g></svg>`;
  });
  const strokes = Array.from({ length: 16 }, () => {
    const a = R() * 6.28, d = R() * 22, x = 40 + Math.cos(a) * d, y = 42 + Math.sin(a) * d;
    return `<line x1="${x}" y1="${y}" x2="${x + 6 + R() * 6}" y2="${y - 4 - R() * 6}"/>`;
  }).join("");
  document.querySelector(".stomp svg").innerHTML = `
    <path d="${wobblyCircle(40, 40, 34, 2.4)}" fill="currentColor" stroke="var(--scrap-ink)" stroke-width="2.4" stroke-linejoin="round"/>
    <g stroke="#000" stroke-opacity=".16" stroke-width="3" stroke-linecap="round">${strokes}</g>
    <path d="${wobblyCircle(40, 40, 35.2, 2.6, 22, .7)}" fill="none" stroke="var(--scrap-ink)" stroke-width="1" opacity=".6"/>
    <circle class="led-glow" cx="40" cy="13" r="7" fill="#ff9a6a"/><circle class="led" cx="40" cy="13" r="3.2" fill="#ffe0c8"/>`;
  // 日月同盘：上半太阳带火舌，下半一弯新月
  const flames = Array.from({ length: 9 }, (_, i) => {
    const a = Math.PI + (i + .5) / 9 * Math.PI, r1 = 12.5, r2 = 17 + R() * 3, b = a + .12 + R() * .1;
    return `<path d="M${(20 + Math.cos(a - .1) * r1).toFixed(1)} ${(20 + Math.sin(a - .1) * r1).toFixed(1)} Q${(20 + Math.cos(a) * (r2 - 2)).toFixed(1)} ${(20 + Math.sin(a) * (r2 - 2)).toFixed(1)} ${(20 + Math.cos(b) * r2).toFixed(1)} ${(20 + Math.sin(b) * r2).toFixed(1)}"/>`;
  }).join("");
  document.querySelector(".toggle svg").innerHTML = `
    <g fill="none" stroke="var(--ember)" stroke-width="2.2" stroke-linecap="round">${flames}</g>
    <path d="M7.6 20 A12.4 12.4 0 0 1 32.4 20 Z" fill="var(--ember)"/>
    <path d="M7.6 20 A12.4 12.4 0 0 0 32.4 20 Z" fill="var(--violet)"/>
    <path d="M22.6 22.6 A4.6 4.6 0 1 0 25.4 29.4 A3.7 3.7 0 1 1 22.6 22.6 Z" fill="#f2d24a"/>
    <path d="${wobblyCircle(20, 20, 12.6, 1.2)}" fill="none" stroke="currentColor" stroke-width="2"/>
    <path d="M6.5 20.2 L33.5 19.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`;
  // 棱镜（Dark Side 式）：白光入射，光谱出射
  document.querySelectorAll(".prism").forEach((el) => {
    const rays = SPEC.map((c, i) => `<path d="M27.5 ${12.6 + i * .5} L46 ${7 + i * 3.2 + (R() - .5)}" stroke="${c}" stroke-width="2.4"/>`).join("");
    el.innerHTML = `<path d="M0 19 L18.5 13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
      <g stroke-linecap="round">${rays}</g>
      <path d="${wobble([[23 + (R() - .5), 2], [33, 25.5 + (R() - .5)], [12.5, 25.5 + (R() - .5)]], true)}" fill="var(--bg)" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M18.5 13 L27.5 13.8" stroke="currentColor" stroke-width="1" opacity=".5"/>`;
  });
  // 导航小图标：唱片 / 棱镜 / 眼 / 电波
  const ICON = {
    vinyl: () => `<path d="${wobblyCircle(9, 9, 8, 1)}" fill="currentColor"/><path d="${wobblyCircle(9, 9, 5.5, .6, 16, .6)}" fill="none" stroke="var(--bg)" stroke-width=".8" opacity=".6"/><circle cx="9" cy="9" r="2.6" fill="var(--ember)"/><circle cx="9" cy="9" r=".8" fill="var(--bg)"/>`,
    prism: () => `<path d="${wobble([[9, 2], [16.5, 15.5], [1.5, 15.5]], true)}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M11.5 9 L18 7.5" stroke="#e03a3a" stroke-width="1.6"/><path d="M11.8 10 L18 10.5" stroke="#f2d24a" stroke-width="1.6"/><path d="M12 11 L18 13.5" stroke="#3a7ad8" stroke-width="1.6"/>`,
    eye: () => `<path d="M1 9 Q9 1.5 17 9 Q9 16.5 1 9 Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="${wobblyCircle(9, 9, 3.4, .8, 12)}" fill="currentColor"/><circle cx="10" cy="8" r="1" fill="var(--bg)"/>`,
    // 一只板条箱，两张唱片从里面探出头
    dig: () => `<path d="${wobblyCircle(6.5, 7.5, 4.6, .5, 14)}" fill="currentColor"/><path d="${wobblyCircle(11.5, 6, 4.6, .5, 14)}" fill="currentColor" opacity=".55"/><circle cx="11.5" cy="6" r="1.4" fill="var(--ember)"/><path d="${wobble([[1.5, 9.5], [16.5, 9.5], [16, 16.5], [2, 16.5]], true)}" fill="var(--bg)" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M4.5 13 H13.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity=".7"/>`,
    waves: () => `<circle cx="3" cy="15" r="1.8" fill="currentColor"/><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M2.5 9.5 Q8.5 9.2 8.5 15.5"/><path d="M2.5 4.5 Q13.5 4 13.5 15.5"/></g>`,
  };
  document.querySelectorAll("[data-icon]").forEach((el) => { el.innerHTML = ICON[el.dataset.icon](); });
  const sl = document.querySelector(".setlist-btn svg");
  if (sl) sl.innerHTML = `<g class="lines" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">${[5, 12, 19].map((y, i) => `<path d="${wobble([[2 + R() * 2, y + (R() - .5) * 1.5], [15, y + (R() - .5) * 2], [28 - i * 5 - R() * 2, y + (R() - .5) * 1.5]])}"/>`).join("")}</g>
    <g class="x" fill="none" stroke="var(--ember)" stroke-width="2.8" stroke-linecap="round"><path d="${wobble([[6, 3], [15, 12.5], [24, 21]])}"/><path d="${wobble([[24, 3], [14.5, 12], [6, 21]])}"/></g>`;
  // 唱片中心贴标：首页 bio，digs 的特推也贴这一张
  const label = (svg, id) => { svg.innerHTML = `
    <defs><path id="${id}" d="M90 90 m-66 0 a66 66 0 1 1 132 0 a66 66 0 1 1 -132 0"/></defs>
    <path d="${wobblyCircle(90, 90, 88, 2.4, 30)}" fill="#141016"/>
    <path d="${wobblyCircle(90, 90, 82, 1.4, 30, .9)}" fill="none" stroke="#3a3340" stroke-width=".8"/>
    <path d="${wobblyCircle(90, 90, 76, 1.4, 30)}" fill="var(--scrap)" stroke="var(--scrap-ink)" stroke-width="1.6"/>
    <path d="${wobblyCircle(90, 90, 58, 1.2, 26, .85)}" fill="none" stroke="var(--crimson)" stroke-width="1.2" opacity=".7"/>
    <text class="ring"><textPath href="#${id}">BOOZER RECORDS · SIDE A · 33⅓ RPM · VOL.00 ·</textPath></text>
    <text class="vol" x="90" y="58">— ba-001 —</text>
    <text class="say" x="90" y="78">code by day,</text>
    <circle cx="90" cy="96" r="3.4" fill="#141016"/>
    <text class="say" x="90" y="118">booze by night.</text>`; };
  const bio = document.querySelector(".bio svg");
  if (bio) label(bio, "ring");
  document.querySelectorAll(".pick svg").forEach((svg, i) => label(svg, `ring-pick-${i}`));
}

// ---- 页面底纹：很淡的油画棒笔触，按主题生成一次 ----
function paintTile() {
  const t = theme(), size = 640, tile = document.createElement("canvas"), c = prep(tile, size, size, 1);
  seed = 55;
  for (let i = 0; i < 46; i++) scribble(c, R() * size, R() * size, 20 + R() * 60, 1.1 + (R() - .5) * .8, 3 + R() * 6, t.tile, between(t.tileA));
  for (let i = 0; i < 24; i++) scribble(c, R() * size, R() * size, 6 + R() * 14, -.8 + (R() - .5), 2 + R() * 3, pick(t.pal), isDark() ? .14 : .1);
  const url = `url(${tile.toDataURL()})`;
  document.body.style.backgroundImage = url;
  root.style.setProperty("--tile", url);
}

// ---- 首屏：一幅抽象表现主义大画。Rothko 色域 + Kline 黑色巨笔 + Pollock 滴画网络，只在加载/切主题/改尺寸时画一次 ----
const hero = document.querySelector(".hero");
const paintCv = document.getElementById("paint"), bleedCv = document.getElementById("bleed"), trailCv = document.getElementById("trail"), glowCv = document.getElementById("glow");
const presence = hero?.querySelector(".presence");
let W, H, tctx, bctx, gctx, inkMask, maskW, gesture = 0, lastP = null, bleeds = [], lastMove = 0, rafOn = false, lastTick = 0;
let figs = [], lastFig = null, pickup = null, hoverFig = null;

// 白天：赭橙、镉红、深蓝；黑夜：深栗、紫黑、午夜蓝。Kline 的笔触白天是墨黑，夜里反成骨白
function abex() {
  return isDark()
    ? { base: "#140a10", bands: [[.06, .38, "#4a1220", "#5c1a2a", "#3a0c18"], [.43, .55, "#1b0c18", "#24101f", "#120810"], [.6, .94, "#1d2a4a", "#26365a", "#14203a"]],
        kline: "#efe6d4", drips: ["#efe6d4", "#e8a640", "#2fbf9a", "#c8432a", "#0a0608"], trail: ["#efe6d4", "#e8a640", "#2fbf9a", "#ff6a4a"] }
    : { base: "#e9dcc4", bands: [[.06, .4, "#e6a13c", "#efb554", "#d98e2c"], [.45, .57, "#b8342a", "#c8452e", "#a02a22"], [.62, .94, "#22324e", "#2c3f60", "#18243a"]],
        kline: "#121010", drips: ["#121010", "#f6efe2", "#2f8f8a", "#e6a13c", "#b8342a"], trail: ["#121010", "#f6efe2", "#b8342a", "#2f8f8a"] };
}

// Rothko：每条色带是多层半透明薄涂，边缘柔软
function softRect(c, x0, y0, x1, y1, amp) {
  const ph = R() * 6, edge = (a, f) => a + Math.sin(f * 7 + ph) * amp * .6 + Math.sin(f * 19 + ph * 2) * amp * .4 + (R() - .5) * amp * .4;
  c.beginPath();
  for (let i = 0; i <= 30; i++) { const f = i / 30, x = x0 + (x1 - x0) * f; i ? c.lineTo(x, edge(y0, f)) : c.moveTo(x, edge(y0, f)); }
  for (let i = 0; i <= 12; i++) { const f = i / 12; c.lineTo(edge(x1, f + 3), y0 + (y1 - y0) * f); }
  for (let i = 30; i >= 0; i--) { const f = i / 30; c.lineTo(x0 + (x1 - x0) * f, edge(y1, f + 5)); }
  for (let i = 12; i >= 0; i--) { const f = i / 12; c.lineTo(edge(x0, f + 7), y0 + (y1 - y0) * f); }
  c.closePath();
}
function paintBands(c, w, h, P, blur) {
  c.fillStyle = P.base; c.fillRect(0, 0, w, h);
  for (const [a, b, ...cols] of P.bands) {
    const tmp = document.createElement("canvas"), t = prep(tmp, w, h, dpr);
    const x0 = w * .03, x1 = w * .97, y0 = h * a, y1 = h * b, amp = Math.min(14, h * .02);
    for (let layer = 0; layer < 6; layer++) { t.globalAlpha = .2; t.fillStyle = cols[layer % 3]; softRect(t, x0 - layer * 2, y0 - layer, x1 + layer * 2, y1 + layer, amp); t.fill(); }
    for (let i = 0; i < (y1 - y0) * (x1 - x0) / 900; i++) {
      const y = y0 + R() * (y1 - y0), x = x0 + R() * (x1 - x0) * .9, len = 60 + R() * w * .2;
      t.globalAlpha = .04 + R() * .08; t.strokeStyle = pick(cols); t.lineWidth = 4 + R() * h * .03;
      t.beginPath(); t.moveTo(x, y); t.quadraticCurveTo(x + len / 2, y + (R() - .5) * 8, x + len, y + (R() - .5) * 6); t.stroke();
    }
    c.filter = `blur(${blur}px)`; c.drawImage(tmp, 0, 0, w, h); c.filter = "none";
    c.globalAlpha = .45; c.drawImage(tmp, 0, 0, w, h); c.globalAlpha = 1;
  }
}

// Kline：几十根鬃毛各走一遍的干笔，有轻重起伏，末段飞白
function catmull(pts, n) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((d) => .5 * (2 * p1[d] + (-p0[d] + p2[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 + (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * t3)));
    }
  }
  out.push(pts[pts.length - 1]);
  return out.map((p, i) => {
    const q = out[Math.min(out.length - 1, i + 1)], o = out[Math.max(0, i - 1)], dx = q[0] - o[0], dy = q[1] - o[1], L = Math.hypot(dx, dy) || 1;
    return [p[0], p[1], -dy / L, dx / L];
  });
}
function brush(c, pts, w0, w1, col, fly) {
  const path = catmull(pts, 24), N = Math.max(10, Math.min(52, Math.round(w0 * .8))), ph = R() * 6;
  const width = (t) => (w0 + (w1 - w0) * t) * (1 + .2 * Math.sin(t * 7 + ph)) * (t < .08 ? .75 + t * 3 : 1);
  c.strokeStyle = col;
  const pass = (n, upTo, alpha) => {
    for (let j = 0; j < n; j++) {
      const o = j / (n - 1) - .5 + (R() - .5) * .03, dry = R();
      const start = Math.abs(o) * .12 * R(), end = Math.min(upTo, 1 - Math.abs(o) * .55 * R());
      c.globalAlpha = alpha * (.45 + R() * .55); c.lineWidth = .8 + R() * 2.8 * Math.max(1, w0 / 55);
      c.beginPath();
      let pen = false;
      for (let i = 0; i < path.length; i++) {
        const t = i / (path.length - 1);
        if (t < start) continue;
        if (t > end) break;
        if (t > fly && R() < (t - fly) * 1.8 * (.3 + dry)) { pen = false; continue; }
        const [x, y, nx, ny] = path[i], w = width(t);
        const px = x + nx * o * w + (R() - .5) * 1.6, py = y + ny * o * w + (R() - .5) * 1.6;
        pen ? c.lineTo(px, py) : c.moveTo(px, py); pen = true;
      }
      c.stroke();
    }
  };
  pass(N, 1, 1);
  pass(N * .6 | 0, .22, .7);
}
// 纯抽象的黑色巨笔：像 Kline 的《Painting No. 7》，不对称的脚手架式粗梁，冲出画框，不构成任何字形
// 竖屏版：竖梁落在唱片贴标和恶魔之间，横梁从恶魔和酒神之间穿过，底部一笔斜出画外
const KLINE_P = [
  [[[.36, -.04], [.39, .12], [.34, .3]], .055, .035, .6],
  [[[.28, .43], [.6, .4], [.98, .45]], .035, .028, .55],
  [[[.38, .93], [.66, .9], [1.04, .95]], .05, .035, .45],
  [[[.06, .76], [.18, .74], [.28, .78]], .012, .01, .5],
];
const KLINE = [
  [[[.39, -.05], [.41, .22], [.38, .5]], .11, .07, .6],
  [[[.12, .2], [.3, .17], [.47, .21]], .07, .05, .55],
  [[[.68, .82], [.77, .8], [.86, .85]], .12, .09, .45],
  [[[.54, .58], [.72, .55], [.9, .6]], .022, .016, .5],
];
function paintKline(c, w, h, col, strokes) {
  for (const [pts, w0, w1, fly] of strokes) brush(c, pts.map(([u, v]) => [u * w, v * h]), w0 * h, w1 * h, col, fly);
}
// ---- 五个角色：用 de Kooning《Woman》式的抽象表现主义笔法直接画进这幅画，和色带、黑笔、滴画同一种笔触 ----
// de Kooning 式的色块：平头、细长的刮削笔触沿两个主方向交叠，边缘硬朗、松散
function patch(c, cx, cy, rx, ry, cols, dens = 1) {
  const n = Math.round((12 + rx * ry / 140) * dens), bias = R() * 3.14;
  c.lineCap = "butt";
  for (let i = 0; i < n; i++) {
    const a = R() * 6.28, d = Math.sqrt(R()), x = cx + Math.cos(a) * rx * d * .75, y = cy + Math.sin(a) * ry * d * .75;
    const ang = bias + (R() < .5 ? 0 : 1.2) + (R() - .5) * .5, L = (rx + ry) * (.25 + R() * .3), dx = Math.cos(ang) * L / 2, dy = Math.sin(ang) * L / 2;
    const w = Math.min(rx, ry) * (.12 + R() * .2), col = pick(cols);
    c.strokeStyle = col; c.globalAlpha = .6 + R() * .35; c.lineWidth = w;
    c.beginPath(); c.moveTo(x - dx, y - dy); c.lineTo(x + dx + (R() - .5) * L * .1, y + dy + (R() - .5) * L * .1); c.stroke();
    // 刮刀拖过留下的浅色肌理
    c.strokeStyle = "#fff"; c.globalAlpha = .12; c.lineWidth = w * .3;
    c.beginPath(); c.moveTo(x - dx * .8, y - dy * .8 - w * .2); c.lineTo(x + dx * .7, y + dy * .7 - w * .2); c.stroke();
  }
  c.lineCap = "round"; c.globalAlpha = 1;
}
// 一点颜料：几团错开的小椭圆
function dab(c, x, y, r, col, a = .9) {
  c.fillStyle = col;
  for (let i = 0; i < 3; i++) { c.globalAlpha = a * (.6 + R() * .4); c.beginPath(); c.ellipse(x + (R() - .5) * r * .5, y + (R() - .5) * r * .5, r * (.7 + R() * .4), r * (.6 + R() * .4), R() * 3, 0, 7); c.fill(); }
}
const arc = (cx, cy, rx, ry, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
// Pollock 式的回环线（酒神的褶领）
function loops(c, x0, x1, y, r, col, n) {
  c.strokeStyle = col; c.lineWidth = Math.max(1.6, r * .16); c.globalAlpha = .9; c.beginPath();
  for (let i = 0; i <= n * 16; i++) {
    const t = i / (n * 16), th = t * n * 6.283, px = x0 + (x1 - x0) * t + Math.cos(th) * r * .9, py = y + Math.sin(th) * r + Math.sin(t * 3.14) * r * .8;
    i ? c.lineTo(px, py) : c.moveTo(px, py);
  }
  c.stroke();
}
// 往下淌的几道颜料
function pollockAt(c, cx, cy, r, cols, n, scale) {
  for (let k = 0; k < n; k++) {
    let x = cx + (R() - .5) * r, y = cy + (R() - .5) * r * .5, a = Math.PI / 2 + (R() - .5);
    c.strokeStyle = cols[k % cols.length];
    for (let i = 0; i < 18; i++) {
      a += (R() - .5) * .6;
      const L = (6 + R() * 14) * scale, nx = x + Math.cos(a) * L, ny = y + Math.sin(a) * L;
      c.globalAlpha = .8; c.lineWidth = (.8 + R() * 1.6) * scale; c.beginPath(); c.moveTo(x, y); c.lineTo(nx, ny); c.stroke();
      x = nx; y = ny;
    }
  }
}
const DARK = "#1a1020";
const FIGS = {
  // 1 蓝发少女：风里的长发从左缘卷进画面，苍白的脸，滴着蓝色颜料
  drift(c, x, y, s) {
    patch(c, x - s * .08, y + s * .26, s * .2, s * .26, ["#16304a", "#1d3a5a", "#2a5a7a", "#0e2236"], 1.2);
    patch(c, x + s * .02, y - s * .12, s * .2, s * .2, ["#1d4f86", "#2a6a9a", "#16406e"], 1);
    for (let i = 0; i < 13; i++) {
      const a = -1.1 + i * .17, r0 = s * .12;
      brush(c, [[x + Math.cos(a) * r0, y - s * .12 + Math.sin(a) * r0], [x + s * (.2 + i * .01), y - s * .25 + i * s * .035], [x + s * (.38 + R() * .1), y - s * .05 + i * s * .04], [x + s * (.48 + R() * .1), y + s * .1 + i * s * .035]],
        s * (.03 + R() * .02), s * .008, pick(["#3d8fd6", "#2fbfbf", "#7fb8ff", "#4f74e6"]), .55);
    }
    patch(c, x + s * .08, y - s * .14, s * .085, s * .11, ["#c8d0a0", "#e0d8a8", "#a9c48a"], 1.6);
    brush(c, [[x + s * .04, y - s * .15], [x + s * .065, y - s * .156]], s * .014, s * .01, DARK, .9);
    brush(c, [[x + s * .1, y - s * .152], [x + s * .125, y - s * .158]], s * .014, s * .01, DARK, .9);
    brush(c, [[x + s * .2, y + s * .05], [x + s * .34, y + s * .08], [x + s * .44, y + s * .06]], s * .05, s * .03, "#1d4f86", .7);
    patch(c, x + s * .46, y + s * .06, s * .035, s * .03, ["#c8d0a0", "#a9c48a"]);
    pollockAt(c, x + s * .3, y + s * .15, s * .35, ["#2fbfbf", "#3d8fd6"], 3, .8);
  },
  // 2 酒神：红润的脸、橙金光晕、绿叶红花的花冠、眯眼大笑、白色回环褶领
  bacchus(c, x, y, s) {
    patch(c, x, y, s * .42, s * .42, ["#f0a030", "#e8c23a", "#f07a30"], .5);
    patch(c, x, y, s * .26, s * .27, ["#dc5068", "#f07a6a", "#e8955a", "#c03a5a"], 2);
    dab(c, x - s * .14, y + s * .06, s * .07, "#ff7f8f", .55); dab(c, x + s * .14, y + s * .06, s * .07, "#ff7f8f", .55);
    for (let i = 0; i < 16; i++) { const a = Math.PI * (1.05 + i * .058), px = x + Math.cos(a) * s * .27, py = y - s * .03 + Math.sin(a) * s * .25; brush(c, [[px - s * .03, py + s * .02], [px + s * .03, py - s * .02]], s * .035, s * .02, pick(["#2fbf8a", "#5ec46a", "#1f8a5a"]), .5); }
    for (let i = 0; i < 7; i++) { const a = Math.PI * (1.12 + i * .13); dab(c, x + Math.cos(a) * s * .28, y - s * .06 + Math.sin(a) * s * .26, s * .035, pick(["#e0305a", "#ff7aa8", "#f6f1e6", "#e0305a"])); }
    for (const sx of [-1, 1]) brush(c, [[x + sx * s * .15, y - s * .04], [x + sx * s * .1, y - s * .065], [x + sx * s * .045, y - s * .045]], s * .03, s * .022, DARK, .7);
    brush(c, [[x - s * .15, y + s * .11], [x, y + s * .17], [x + s * .15, y + s * .11]], s * .07, s * .06, "#4a0f1e", .7);
    for (let i = 0; i < 6; i++) dab(c, x - s * .1 + i * s * .04, y + s * .11 + Math.abs(i - 2.5) * s * .012, s * .015, "#f6f1e6", .95);
    loops(c, x - s * .3, x + s * .3, y + s * .33, s * .045, "#f6f1e6", 12);
  },
  // 3 月亮祭司：Kline 式黑色重笔的齐发、蓝脸、白色新月、青色珠串
  moon(c, x, y, s) {
    for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) {
      const o = i * s * .035;
      brush(c, [[x + sx * (s * .04 + o * .3), y - s * .36], [x + sx * (s * .22 + o), y - s * .16], [x + sx * (s * .25 + o), y + s * .12], [x + sx * (s * .18 + o * .5), y + s * .3]], s * .075, s * .05, "#141018", .55);
      brush(c, [[x + sx * (s * .1 + o), y - s * .3], [x + sx * (s * .2 + o), y]], s * .01, s * .005, pick(["#3d5fd6", "#4f74e6"]), .5);
    }
    brush(c, [[x - s * .22, y - s * .23], [x, y - s * .27], [x + s * .22, y - s * .23]], s * .1, s * .09, "#141018", .5);
    patch(c, x, y + s * .04, s * .16, s * .2, ["#5a7cf0", "#3d5fd6", "#7b9bff", "#8a63e0"], 2);
    brush(c, arc(x, y - s * .46, s * .09, s * .06, .2, Math.PI - .2, 8), s * .04, s * .02, "#f3eee4", .5);
    for (const sx of [-1, 1]) { dab(c, x + sx * s * .065, y, s * .026, "#eef0ff"); dab(c, x + sx * s * .065, y, s * .012, "#141018"); }
    dab(c, x, y + s * .13, s * .03, "#f0582e");
    for (let i = 0; i < 11; i++) dab(c, x - s * .2 + i * s * .04, y + s * .33 + Math.sin(i) * s * .01, s * .014, "#2fbfbf", .9);
  },
  // 4 角盔恶魔：红橙大弧笔的犄角、灰色盔箍、红脸、Kline 式黑梁眼罩、卷曲的黑胡子
  horned(c, x, y, s) {
    for (const sx of [-1, 1]) brush(c, [[x + sx * s * .2, y - s * .18], [x + sx * s * .34, y - s * .3], [x + sx * s * .38, y - s * .48], [x + sx * s * .3, y - s * .58]], s * .09, s * .02, pick(["#d8402a", "#f06a3a"]), .6);
    patch(c, x, y - s * .2, s * .26, s * .07, ["#a8a2b4", "#d0cad8", "#7a7486"], 1.4);
    patch(c, x, y + s * .06, s * .24, s * .27, ["#c63c2a", "#e05a3a", "#a02a20", "#f07a50"], 2);
    brush(c, [[x - s * .32, y - s * .02], [x, y - s * .05], [x + s * .32, y - s * .01]], s * .09, s * .08, "#121010", .6);
    for (const sx of [-1, 1]) dab(c, x + sx * s * .09, y - s * .03, s * .022, "#efe6d4");
    for (const sx of [-1, 1]) brush(c, [[x, y + s * .12], [x + sx * s * .12, y + s * .14], [x + sx * s * .2, y + s * .09], [x + sx * s * .18, y + s * .03]], s * .04, s * .015, "#121010", .5);
    for (let i = 0; i < 5; i++) dab(c, x - s * .07 + i * s * .035, y + s * .2, s * .016, "#f6f1e6");
  },
  // 5 小丑：金色扫笔的双角帽、菱格戏服的交错斜笔，伸手把一抹酒红的杯子举向画面中央
  jester(c, x, y, s) {
    patch(c, x + s * .05, y + s * .3, s * .22, s * .26, ["#c0402a", "#d0503a", "#e0305a"], 1.2);
    for (let i = 0; i < 7; i++) {
      const u = x - s * .22 + i * s * .09;
      brush(c, [[u, y + s * .02], [u + s * .25, y + s * .55]], s * .018, s * .012, pick(["#e8c23a", "#2a1838"]), .5);
      brush(c, [[u + s * .25, y + s * .02], [u, y + s * .55]], s * .018, s * .012, pick(["#e8c23a", "#2a1838"]), .5);
    }
    brush(c, [[x - s * .15, y + s * .1], [x - s * .33, y + s * .16], [x - s * .48, y + s * .15]], s * .06, s * .04, "#e8c23a", .6);
    dab(c, x - s * .52, y + s * .09, s * .05, "#5a0f2a"); brush(c, [[x - s * .58, y + s * .06], [x - s * .46, y + s * .06]], s * .012, s * .01, "#e8c23a", .8);
    patch(c, x - s * .02, y - s * .16, s * .11, s * .13, ["#e8955a", "#f0a878", "#d07848", "#c06848"], 1.6);
    brush(c, [[x - s * .5, y - s * .26], [x - s * .15, y - s * .48], [x + s * .2, y - s * .46], [x + s * .45, y - s * .28]], s * .13, s * .07, "#e8c23a", .55);
    dab(c, x - s * .02, y - s * .4, s * .035, "#f0582e");
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; brush(c, [[x - s * .02 + Math.cos(a) * s * .05, y - s * .4 + Math.sin(a) * s * .05], [x - s * .02 + Math.cos(a) * s * .08, y - s * .4 + Math.sin(a) * s * .08]], s * .01, s * .006, "#f0582e", .9); }
    for (const sx of [-1, 1]) brush(c, [[x + sx * s * .07 - s * .04, y - s * .17], [x + sx * s * .07 + s * .03, y - s * .19]], s * .016, s * .01, DARK, .9);
    brush(c, [[x - s * .07, y - s * .05], [x + s * .02, y - s * .04], [x + s * .08, y - s * .08]], s * .016, s * .01, "#6a2a20", .8);
  },
};
// 布局：2/3/4 在画面中间上下错落；1/5 更大，贴着左右边缘，一部分在屏幕外
// col 是角色的“颜料”：你的笔经过它时会蘸上这个颜色
// 竖屏（手机 / 平板竖放）：两位大个子从左右边缘探进来，中间三位上下错开
function layoutFigsPortrait() {
  const u = Math.min(W, H * .62);
  return [
    { id: "drift", x: W * .04, y: H * .36, s: u * .78, col: "#2fbfbf" },
    { id: "horned", x: W * .6, y: H * .22, s: u * .5, col: "#f0582e" },
    { id: "bacchus", x: W * .34, y: H * .6, s: u * .52, col: "#c8243e" },
    { id: "moon", x: W * .7, y: H * .8, s: u * .44, col: "#e8c23a" },
    { id: "jester", x: W * .94, y: H * .52, s: u * .78, col: "#e8a640" },
  ].map((f) => ({ rx: f.s * .32, ry: f.s * .36, ...f }));
}
const portrait = () => H > W * .95;
function layoutFigs() {
  if (portrait()) return layoutFigsPortrait();
  const big = H * .95, side = W >= 760;
  return [
    side && { id: "drift", x: big * .1, y: H * .52, s: big, rx: big * .3, ry: big * .38, col: "#2fbfbf" },
    { id: "bacchus", x: W * .27, y: H * .64, s: H * .34, col: "#c8243e" },
    { id: "moon", x: W * .49, y: H * .72, s: H * .3, col: "#e8c23a" },
    { id: "horned", x: W * .6, y: H * .4, s: H * .32, col: "#f0582e" },
    side && { id: "jester", x: W - big * .12, y: H * .52, s: big, rx: big * .32, ry: big * .4, col: "#e8a640" },
  ].filter(Boolean).map((f) => ({ rx: f.s * .32, ry: f.s * .36, ...f }));
}

// Pollock：随机游走的颜料细线，粗细交替，带溅点
function pollock(c, w, h, cols, n, scale = 1) {
  for (let k = 0; k < n; k++) {
    let x = R() * w, y = R() * h, a = R() * 6.28;
    c.strokeStyle = c.fillStyle = cols[k % cols.length];
    const steps = 40 + R() * 80 | 0;
    for (let i = 0; i < steps; i++) {
      a += (R() - .5) * 1.1;
      const L = (8 + R() * 22) * scale, nx = x + Math.cos(a) * L, ny = y + Math.sin(a) * L;
      c.globalAlpha = .7 + R() * .3; c.lineWidth = (R() < .15 ? 2.5 + R() * 2.5 : .6 + R() * 1.4) * scale;
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo((x + nx) / 2 + (R() - .5) * L * .5, (y + ny) / 2 + (R() - .5) * L * .5, nx, ny); c.stroke();
      if (R() < .12) { c.beginPath(); c.arc(nx + (R() - .5) * 20 * scale, ny + (R() - .5) * 20 * scale, (.6 + R() * 2.4) * scale, 0, 7); c.fill(); }
      x = nx; y = ny;
    }
  }
}
function build() {
  if (!hero) return;
  dpr = Math.min(devicePixelRatio, 2);
  W = hero.clientWidth; H = hero.clientHeight;
  const P = abex(), c = prep(paintCv, W, H, dpr);
  seed = 21; paintBands(c, W, H, P, 10);
  // Kline 先画在单独一层，顺便算出墨迹遮罩，用来判断你的线有没有穿过黑色巨笔
  const kl = document.createElement("canvas"), kc = prep(kl, W, H, dpr);
  seed = 63; paintKline(kc, W, H, P.kline, portrait() ? KLINE_P : KLINE);
  maskW = Math.ceil(W / 8);
  const m = document.createElement("canvas"); m.width = maskW; m.height = Math.ceil(H / 8);
  const mc = m.getContext("2d", { willReadFrequently: true }); mc.drawImage(kl, 0, 0, m.width, m.height);
  inkMask = mc.getImageData(0, 0, m.width, m.height).data;
  c.drawImage(kl, 0, 0, W, H);
  seed = 91; pollock(c, W, H, P.drips, Math.round(W / 70));
  // 上下两边是油画棒毛边，和页面其余部分的语言一致
  seed = 3; const edge = edgeMask(W, H, 22, 16, 34);
  // 盖在角色身上的滴画：整层画一次，再加几道从角色身上淌进背景的线；椭圆内归角色，椭圆外归大画
  hero.querySelectorAll(".fig").forEach((el) => el.remove());
  figs = layoutFigs();
  const veil = document.createElement("canvas"), vc = prep(veil, W, H, dpr);
  seed = 97; pollock(vc, W, H, P.drips, Math.round(W / 160));
  figs.forEach((f, i) => { seed = 500 + i; vc.save(); vc.translate(f.x - f.rx * 1.3, f.y - f.ry * 1.3); pollock(vc, f.rx * 2.6, f.ry * 2.6, P.drips, 3, .8); vc.restore(); });
  const zone = (x, f) => { x.beginPath(); x.ellipse(f.x, f.y, f.rx * 1.15, f.ry * 1.15, 0, 0, 7); };
  // 角色用同一种笔法画在各自的小画布上：静止时和大画浑然一体，需要时才能动
  figs.forEach((f, i) => {
    const x0 = Math.max(0, f.x - f.s * .62), y0 = Math.max(0, f.y - f.s * .62), w = Math.min(W, f.x + f.s * .62) - x0, h = Math.min(H, f.y + f.s * .62) - y0;
    const el = f.el = document.createElement("canvas"), fc = prep(el, w, h, dpr);
    el.className = "fig";
    Object.assign(el.style, { left: x0 + "px", top: y0 + "px", width: w + "px", height: h + "px", transformOrigin: `${f.x - x0}px ${f.y + f.s * .35 - y0}px` });
    fc.translate(-x0, -y0); seed = 300 + i * 37; FIGS[f.id](fc, f.x, f.y, f.s);
    fc.save(); zone(fc, f); fc.clip(); fc.globalAlpha = 1; fc.drawImage(veil, 0, 0, W, H); fc.restore();
    applyMask(fc, edge, W, H); grain(fc, x0, y0, w, h);
    hero.insertBefore(el, bleedCv);
  });
  vc.globalCompositeOperation = "destination-out"; vc.globalAlpha = 1;
  figs.forEach((f) => { zone(vc, f); vc.fill(); });
  c.globalAlpha = 1; c.drawImage(veil, 0, 0, W, H);
  applyMask(c, edge, W, H); grain(c, 0, 0, W, H);
  tctx = prep(trailCv, W, H, dpr); bctx = prep(bleedCv, W, H, dpr); gctx = prep(glowCv, W, H, 1 / GLOW); bleeds = [];
}
const inkAt = (x, y) => inkMask && inkMask[((y / 8 | 0) * maskW + (x / 8 | 0)) * 4 + 3] > 90;

// 文章色块：同一套画法缩小成一幅小画
function paintSwatches() {
  const P = abex();
  // 曲目单的小画和 tags 页的唱片封面是同一种画法；封面上还坐着一位酒客
  document.querySelectorAll(".track canvas, canvas.cover").forEach((cvs) => {
    const w = cvs.clientWidth || 190, h = cvs.clientHeight || 106, c = prep(cvs, w, h, dpr), n = +cvs.dataset.seed;
    seed = n;
    const bands = [[.08, .5, pick(P.drips), pick(P.drips), pick(P.drips)], [.56, .92, ...P.bands[(seed / 7 | 0) % 3].slice(2)]];
    paintBands(c, w, h, { base: P.base, bands }, 3);
    paintKline(c, w, h, P.kline, [[[[.15 + R() * .3, .2 + R() * .2], [.5, .5], [.6 + R() * .3, .7 + R() * .2]], .1, .06, .5]]);
    pollock(c, w, h, P.drips, 4, .45);
    // 封面小，只请三位身形紧凑的酒客
    if (cvs.classList.contains("cover")) FIGS[["bacchus", "moon", "horned"][(n >> 3) % 3]](c, w * .55, h * .5, h * .6);
    applyMask(c, edgeMask(w, h, 12, 7, 24), w, h); grain(c, 0, 0, w, h);
  });
}

// ---- 文章页顶部：按标题生成的一条窄幅抽象画，画里坐着这首歌的一位酒客 ----
const bandCv = document.getElementById("band");
function paintBand() {
  if (!bandCv) return;
  const w = bandCv.clientWidth, h = bandCv.clientHeight, c = prep(bandCv, w, h, dpr), P = abex();
  const n = seed = +bandCv.dataset.seed;
  const b1 = P.bands[n % 3], b2 = P.bands[(n + 1) % 3];
  paintBands(c, w, h, { base: P.base, bands: [[.06, .52, ...b1.slice(2)], [.58, .94, ...b2.slice(2)]] }, 8);
  paintKline(c, w, h, P.kline, [[[[.06 + R() * .16, .3 + R() * .3], [.3 + R() * .1, .5], [.5 + R() * .08, .2 + R() * .5]], .16, .1, .5]]);
  pollock(c, w, h, P.drips, Math.round(w / 140), .8);
  const id = Object.keys(FIGS)[n % 5];
  FIGS[id](c, w * .8, h * .55, h * (id === "drift" || id === "jester" ? 1.1 : .9));
  pollock(c, w, h, P.drips, 3, .6);
  applyMask(c, edgeMask(w, h, 16, 12, 22), w, h); grain(c, 0, 0, w, h);
}

// ---- 黑胶：不是工业品，是用同一套干笔画出来的一张唱片 ----
// 外缘是不规整的手绘圆；唱纹是一圈圈带飞白的干笔弧线；中心贴标是 Rothko 两色色域（about 页换成头像），外面一道油画棒橙圈
function paintVinyl(cvs) {
  const S = cvs.clientWidth;
  if (!S) return;
  const c = prep(cvs, S, S, dpr), P = abex(), cx = S / 2, cy = S / 2, R0 = S / 2 - 3, n = +cvs.dataset.seed || 7;
  seed = n;
  const disc = new Path2D(wobblyCircle(cx, cy, R0, R0 * .016, 64));
  c.fillStyle = "#151117"; c.fill(disc);
  c.save(); c.clip(disc);
  // 唱片本身也是几道宽大的干笔绕出来的
  for (let i = 0; i < 4; i++) { const r = R0 * (.5 + i * .14), a0 = R() * 6.28; brush(c, arc(cx, cy, r, r, a0, a0 + 2 + R() * 3, 16), R0 * .22, R0 * .16, pick(["#0b080d", "#231c27", "#1a1420"]), .55); }
  // 唱纹：夜里是骨白，白天是灰紫，长短断续都不一样
  c.strokeStyle = isDark() ? "#efe6d4" : "#8a8190";
  for (let r = R0 * .4; r < R0 * .96; r += R0 * (.028 + R() * .03)) {
    const a0 = R() * 6.28, pts = arc(cx, cy, r, r, a0, a0 + 1.5 + R() * 4, 40);
    c.globalAlpha = .18 + R() * .3; c.lineWidth = .7 + R() * 1.1; c.beginPath();
    pts.forEach(([x, y], i) => (i && R() > .06 ? c.lineTo(x + (R() - .5) * .8, y + (R() - .5) * .8) : c.moveTo(x, y)));
    c.stroke();
  }
  pollockAt(c, cx + (R() - .5) * R0, cy + (R() - .5) * R0, R0 * 1.2, P.drips, 3, S / 360);
  c.restore();
  // 中心贴标
  const lr = R0 * .32, label = new Path2D(wobblyCircle(cx, cy, lr, lr * .06, 24));
  const ring = () => brush(c, arc(cx, cy, lr * 1.04, lr * 1.04, R() * 6.28, R() * 6.28 + 6.6, 24), S * .022, S * .016, "#f0582e", .8);
  c.save(); c.clip(label);
  const b1 = P.bands[n % 3], b2 = P.bands[(n + 1) % 3];
  paintBands(c, S, S, { base: P.base, bands: [[.3, .5, ...b1.slice(2)], [.52, .72, ...b2.slice(2)]] }, 3);
  c.restore();
  ring();
  const hole = () => { c.globalAlpha = 1; c.fillStyle = getComputedStyle(document.body).backgroundColor; c.beginPath(); c.arc(cx, cy, S * .016, 0, 7); c.fill(); };
  hole(); grain(c, 0, 0, S, S);
  // about 页：贴标换成头像
  if (cvs.dataset.img) {
    const im = new Image();
    im.src = cvs.dataset.img;
    im.decode().then(() => {
      c.save(); c.clip(label); c.globalAlpha = 1; c.drawImage(im, cx - lr, cy - lr, lr * 2, lr * 2); c.restore();
      ring(); hole(); grain(c, cx - lr * 1.2, cy - lr * 1.2, lr * 2.4, lr * 2.4);
    }).catch(() => {});
  }
}
const paintVinyls = () => document.querySelectorAll("canvas.vinyl, canvas.disc").forEach(paintVinyl);

// ---- 效果器状态：FUZZ 开关 + GAIN / VERB 0..1，持久化 ----
const fx = { on: localStorage.getItem("fuzz") !== "off", gain: +(localStorage.getItem("gain") ?? .6), verb: +(localStorage.getItem("verb") ?? .5) };
const stomp = document.getElementById("stomp"), knobs = [...document.querySelectorAll(".knob")];
function applyFx() {
  document.body.classList.toggle("clean", !fx.on);
  stomp.setAttribute("aria-pressed", fx.on);
  document.getElementById("stomp-state").textContent = fx.on ? "on" : "off";
  root.style.setProperty("--gain", fx.gain);
  root.style.setProperty("--verb", fx.verb);
  for (const k of knobs) {
    k.querySelector(".ptr").style.transform = `rotate(${-135 + fx[k.dataset.fx] * 270}deg)`;
    k.setAttribute("aria-valuenow", Math.round(fx[k.dataset.fx] * 10));
  }
  localStorage.setItem("fuzz", fx.on ? "on" : "off");
  localStorage.setItem("gain", fx.gain);
  localStorage.setItem("verb", fx.verb);
}

decorate();
// ---- 唱片转速：逐帧调 CSS 旋转动画的 playbackRate，线性变到目标速率，停下时由快到慢、起转时由慢到快 ----
function spinTo(el, to, ms) {
  const a = el.getAnimations()[0];
  if (!a) return; // 减弱动态效果时没有动画
  if (a.playState === "paused") a.playbackRate = 0;
  a.play();
  cancelAnimationFrame(el.spinRaf);
  const from = a.playbackRate, t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms);
    a.playbackRate = from + (to - from) * k;
    if (k < 1) el.spinRaf = requestAnimationFrame(step);
  };
  el.spinRaf = requestAnimationFrame(step);
}
// 首页贴标、唱片墙特推标：悬停转起来，移开后慢慢停下
[[".bio", "svg"], [".dig-wall .sleeve", ".pick svg"]].forEach(([hover, sel]) => document.querySelectorAll(hover).forEach((h) => {
  const el = h.querySelector(sel);
  if (!el) return;
  h.addEventListener("mouseenter", () => spinTo(el, 1, 300));
  h.addEventListener("mouseleave", () => spinTo(el, 0, 1500));
}));
// 专辑页黑胶：进页面就在转，点一下慢慢停，再点慢慢转起来
document.querySelectorAll(".dig-sleeve .vinyl").forEach((el) => {
  let on = true;
  el.addEventListener("click", () => { on = !on; spinTo(el, on ? 1 : 0, on ? 1200 : 1500); });
});
// ---- 窄屏：导航收进一张手写 setlist ----
const topNav = document.querySelector(".top"), setBtn = document.querySelector(".setlist-btn");
function setMenu(open) {
  topNav.classList.toggle("open", open);
  root.classList.toggle("menu-open", open);
  setBtn.setAttribute("aria-expanded", open);
  setBtn.setAttribute("aria-label", open ? "关闭导航" : "打开导航");
}
setBtn.addEventListener("click", () => setMenu(!topNav.classList.contains("open")));
addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });
matchMedia("(min-width: 981px)").addEventListener("change", () => setMenu(false));
// 窄屏上目录默认收起
const toc = document.querySelector("details.toc");
if (toc && innerWidth <= 1100) toc.open = false;
stomp.addEventListener("click", () => { fx.on = !fx.on; applyFx(); if (fx.on) jolt(); });
for (const k of knobs) {
  const key = k.dataset.fx, set = (v) => { fx[key] = Math.min(1, Math.max(0, v)); applyFx(); nudge(key); };
  k.addEventListener("pointerdown", (e) => {
    k.setPointerCapture(e.pointerId);
    const x0 = e.clientX, y0 = e.clientY, v0 = fx[key];
    const move = (ev) => set(v0 + ((ev.clientX - x0) - (ev.clientY - y0)) / 150);
    k.addEventListener("pointermove", move);
    k.addEventListener("pointerup", () => k.removeEventListener("pointermove", move), { once: true });
  });
  k.addEventListener("wheel", (e) => { e.preventDefault(); set(fx[key] - e.deltaY / 1000); }, { passive: false });
  k.addEventListener("keydown", (e) => {
    const d = { ArrowUp: .1, ArrowRight: .1, ArrowDown: -.1, ArrowLeft: -.1 }[e.key];
    if (d) { e.preventDefault(); set(fx[key] + d); }
  });
}
// ---- 文章里的媒体：视频、B 站装进拍立得；音频、网易云是一张手绘黑胶单曲。都在下面统一绘制之前搭好 ----
// 播放键：一块侧放的手绘棱镜，白光从左边射进来，右边散成光谱
const prismPlay = () => `<svg viewBox="0 0 66 48" aria-hidden="true"><path d="M1 25 L20 24" stroke="#f3eee4" stroke-width="2.4" stroke-linecap="round"/>
  ${SPEC.map((c, i) => `<path d="M40 ${21.5 + i} L65 ${10 + i * 5.6 + (R() - .5) * 2}" stroke="${c}" stroke-width="3" stroke-linecap="round"/>`).join("")}
  <path d="${wobble([[15, 5 + R()], [45, 24], [15, 43 - R()]], true)}" fill="#151117" stroke="#f3eee4" stroke-width="2.6" stroke-linejoin="round"/></svg>`;
const hashSeed = (s) => { let h = 7; for (const ch of s) h = (h * 31 + ch.codePointAt(0)) % 9973; return h + 1; };
const fmt = (t) => isFinite(t) ? `${t / 60 | 0}:${String(t % 60 | 0).padStart(2, "0")}` : "–:––";
document.querySelectorAll(".prose video").forEach((v) => {
  const fig = document.createElement("figure"), ph = document.createElement("span"), go = document.createElement("button");
  fig.className = "reel"; ph.className = "ph"; go.className = "go"; go.ariaLabel = "播放"; go.innerHTML = prismPlay();
  v.replaceWith(fig); ph.append(v, go); fig.append(ph);
  if (v.title) { const cap = document.createElement("figcaption"); cap.textContent = v.title; fig.append(cap); }
  // 没给封面时停在 0.1 秒那一帧，iOS 才不会是一块黑
  if (!v.poster && v.getAttribute("src") && !v.getAttribute("src").includes("#")) v.src = v.getAttribute("src") + "#t=0.1";
  v.controls = false;
  go.addEventListener("click", () => { go.remove(); v.controls = true; v.play(); });
});
document.querySelectorAll(".prose audio").forEach((a) => {
  const name = a.title || decodeURIComponent(a.getAttribute("src") || "").split("/").pop().replace(/\.\w+$/, "");
  const el = document.createElement("div");
  el.className = "single";
  el.innerHTML = `<button class="spin" aria-label="播放 / 暂停"><canvas class="vinyl" data-seed="${hashSeed(name)}"></canvas><span class="cue">${prismPlay()}</span></button>
    <span class="meta"><b class="name"></b><span class="groove" role="slider" aria-label="进度" tabindex="0"></span><span class="time">0:00 / –:––</span></span>`;
  el.querySelector(".name").textContent = name;
  a.replaceWith(el); el.append(a); a.controls = false; a.hidden = true;
  const groove = el.querySelector(".groove"), time = el.querySelector(".time");
  const tick = () => { groove.style.setProperty("--p", (a.currentTime / a.duration || 0) * 100 + "%"); time.textContent = `${fmt(a.currentTime)} / ${fmt(a.duration)}`; };
  el.querySelector(".spin").addEventListener("click", () => (a.paused ? a.play() : a.pause()));
  groove.addEventListener("click", (e) => { const r = groove.getBoundingClientRect(); if (a.duration) a.currentTime = (e.clientX - r.left) / r.width * a.duration; });
  groove.addEventListener("keydown", (e) => { const d = { ArrowRight: 5, ArrowLeft: -5 }[e.key]; if (d) { e.preventDefault(); a.currentTime += d; } });
  a.addEventListener("play", () => el.classList.add("on"));
  for (const ev of ["pause", "ended"]) a.addEventListener(ev, () => el.classList.remove("on"));
  for (const ev of ["timeupdate", "loadedmetadata"]) a.addEventListener(ev, tick);
});
// 外站播放器（B 站 / 网易云）：点了才加载
document.querySelectorAll(".prose .onair .go, .prose .single .cue:empty").forEach((el) => { el.innerHTML = prismPlay(); });
document.querySelectorAll(".prose .onair .go, .prose .single[data-embed] .spin").forEach((go) => go.addEventListener("click", (e) => {
  e.preventDefault();
  const box = go.closest(".ph, .single"), f = document.createElement("iframe");
  f.src = go.dataset.embed || box.dataset.embed; f.allow = "autoplay; fullscreen"; f.allowFullscreen = true;
  if (box.classList.contains("single")) f.height = 86;
  box.replaceChildren(f);
}));
// 拍立得相纸（正文配图、digs 封面）：边是用旧了的毛边、四角磨得不一样，按图片生成，每张不同；图片再随手歪一点、贴段胶带
document.querySelectorAll(".prose figure, figure.polaroid").forEach((f) => {
  seed = hashSeed(f.querySelector("[src], canvas")?.getAttribute("src") || f.textContent);
  const paper = document.createElement("span");
  paper.className = "paper"; paper.append(...f.childNodes); f.append(paper);
  // 每条边从一个角走到下一个角：角上往里磨掉一点，中间的点各自往里缩 0~2px
  const j = () => (R() * 2.2).toFixed(1), c = () => (1 + R() * 3).toFixed(1), mid = (fn) => Array.from({ length: 12 }, (_, i) => fn(((i + 1) / 13 * 100).toFixed(1)));
  const pts = [
    `${c()}px 0`, ...mid((t) => `${t}% ${j()}px`), `calc(100% - ${c()}px) 0`,
    `100% ${c()}px`, ...mid((t) => `calc(100% - ${j()}px) ${t}%`), `100% calc(100% - ${c()}px)`,
    `calc(100% - ${c()}px) 100%`, ...mid((t) => `${100 - t}% calc(100% - ${j()}px)`), `${c()}px 100%`,
    `0 calc(100% - ${c()}px)`, ...mid((t) => `${j()}px ${100 - t}%`), `0 ${c()}px`,
  ];
  paper.style.clipPath = `polygon(${pts.join(",")})`;
  if (f.matches(".reel, .onair")) return;
  f.style.setProperty("--tilt", `${(R() < .5 ? -1 : 1) * (.4 + R() * .8)}deg`);
  f.style.setProperty("--tape-x", `${30 + R() * 40}%`);
  f.style.setProperty("--tape-r", `${(R() - .5) * 10}deg`);
});
applyFx();
paintTile();
paintSwatches();
paintVinyls();
paintBand();

// ---- LATEST NOISE：鼠标停留处像蜡烛一样慢慢塌陷、垂下蜡滴，离开后慢慢凝固 ----
const meltCv = document.getElementById("melt");
let mlt = null, meltRunning = false;
async function buildMelt() {
  if (!meltCv) return;
  await Promise.all([loadFont('900 100px "Londrina Solid"', "LATEST"), loadFont('100px "Londrina Outline"', "NOISE")]);
  const w = meltCv.parentElement.clientWidth, fs = Math.round(Math.min(116, Math.max(52, w * .1))), h = Math.round(fs * 1.55), base = fs * .92;
  meltCv.style.height = h + "px";
  const ink = isDark() ? "#efe8dc" : "#1d1622", ghost = isDark() ? "rgba(123,75,216,.6)" : "rgba(224,48,90,.24)";
  const glyph = document.createElement("canvas"), gc = prep(glyph, w, h, dpr);
  gc.fillStyle = ink; gc.textBaseline = "alphabetic";
  gc.font = `900 ${fs}px "Londrina Solid", "Anton", sans-serif`; gc.fillText("LATEST", 0, base);
  const x2 = gc.measureText("LATEST ").width;
  gc.font = `${fs}px "Londrina Outline", "Anton", sans-serif`; gc.fillText("NOISE", x2, base);
  // 盯鞋式重影：静态生成一次
  const ghostCv = document.createElement("canvas"), hc = prep(ghostCv, w, h, dpr);
  // 两个词都用实心字形生成重影，深浅一致
  const solid = document.createElement("canvas"), sc = prep(solid, w, h, dpr);
  sc.textBaseline = "alphabetic"; sc.font = `900 ${fs}px "Londrina Solid", "Anton", sans-serif`;
  sc.fillText("LATEST", 0, base); sc.fillText("NOISE", x2, base);
  hc.filter = "blur(6px)"; hc.drawImage(solid, 7, 4, w, h); hc.filter = "none";
  hc.globalCompositeOperation = "source-in"; hc.fillStyle = ghost; hc.fillRect(0, 0, w, h);
  // 每一列字形的最低点，蜡滴从这里垂下
  const probe = document.createElement("canvas"); probe.width = w; probe.height = h;
  const pc = probe.getContext("2d", { willReadFrequently: true }); pc.drawImage(glyph, 0, 0, w, h);
  const data = pc.getImageData(0, 0, w, h).data, bottom = new Int16Array(w).fill(-1);
  for (let x = 0; x < w; x++) for (let y = h - 1; y >= 0; y--) if (data[(y * w + x) * 4 + 3] > 140) { bottom[x] = y; break; }
  mlt = { w, h, fs, ink, glyph, ghostCv, bottom, x2, ctx: prep(meltCv, w, h, dpr), sag: new Float32Array(w), drips: [], mx: -1 };
  drawMelt();
}
function drawMelt() {
  const { w, h, ctx: c, glyph, ghostCv, sag, drips, fs, ink } = mlt;
  c.clearRect(0, 0, w, h);
  c.drawImage(ghostCv, 0, 0, w, h);
  // 按 2px 竖条重组字形，塌陷的列整体下移；不塌陷的连续列合并成一次绘制
  for (let x = 0; x < w;) {
    let x1 = x + 2;
    if (sag[x] < .3) { while (x1 < w && sag[x1] < .3) x1 += 2; c.drawImage(glyph, x * dpr, 0, (x1 - x) * dpr, h * dpr, x, 0, x1 - x, h); }
    else c.drawImage(glyph, x * dpr, 0, 2 * dpr, h * dpr, x, sag[x], 2, h);
    x = x1;
  }
  c.fillStyle = ink;
  for (const d of drips) {
    if (d.len < 1) continue;
    // 蜡滴：根部宽、向下收细，边缘有起伏，末段略弯，末端坠着一颗梨形水滴
    const y0 = mlt.bottom[d.x] + sag[d.x] - d.w * .4, n = 12, L = [], Rt = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, ww = d.w * (.5 + 1.1 * (1 - t) ** 3 + .08 * Math.sin(d.ph + t * 9));
      const xc = d.x + Math.sin(d.ph * 2 + t * 2.4) * d.w * .35 * t;
      L.push([xc - ww / 2, y0 + d.len * t]); Rt.push([xc + ww / 2, y0 + d.len * t]);
    }
    c.beginPath(); L.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    for (let i = n; i >= 0; i--) c.lineTo(...Rt[i]);
    c.closePath(); c.fill();
    const ex = (L[n][0] + Rt[n][0]) / 2, br = d.w * (.45 + .35 * Math.min(1, d.len / d.max));
    c.beginPath(); c.ellipse(ex, y0 + d.len + br * .3, br, br * 1.25, 0, 0, 7); c.fill();
  }
}
function meltFrame() {
  const { w, h, sag, drips, bottom, fs } = mlt, hot = mlt.mx >= 0, max = fs * .09;
  let busy = hot;
  for (let x = 0; x < w; x++) {
    const heat = hot ? Math.exp(-(((x - mlt.mx) / 42) ** 2)) : 0;
    sag[x] += (heat * max - sag[x]) * (heat * max > sag[x] ? .045 : .025);
    if (sag[x] > .05) busy = true;
  }
  // 停留处慢慢垂下蜡滴
  if (hot && drips.length < 26 && Math.random() < .22) {
    const x = Math.round(mlt.mx + (Math.random() - .5) * 70);
    // 实心字垂粗蜡滴，轮廓字垂细蜡滴
    const thick = x < mlt.x2 ? .035 + Math.random() * .05 : .012 + Math.random() * .014;
    if (bottom[x] > 0) drips.push({ x, len: 0, ph: Math.random() * 6, w: fs * thick, max: Math.min(h - bottom[x] - fs * .1, fs * (.12 + Math.random() * .4)) });
  }
  for (let i = drips.length - 1; i >= 0; i--) {
    const d = drips[i], near = hot && Math.abs(d.x - mlt.mx) < 70;
    d.len += near ? (d.max - d.len) * .02 : -d.len * .03;
    if (!near && d.len < .6) drips.splice(i, 1); else busy = true;
  }
  drawMelt();
  if (busy) requestAnimationFrame(meltFrame); else meltRunning = false;
}
meltCv?.addEventListener("pointermove", (e) => {
  if (!mlt || reduce) return;
  mlt.mx = e.clientX - meltCv.getBoundingClientRect().left;
  if (!meltRunning) { meltRunning = true; requestAnimationFrame(meltFrame); }
});
meltCv?.addEventListener("pointerleave", () => { if (mlt) mlt.mx = -1; });
buildMelt();

document.getElementById("theme").addEventListener("click", () => {
  root.dataset.theme = isDark() ? "light" : "dark";
  localStorage.setItem("theme", root.dataset.theme);
  paintTile(); paintSwatches(); paintVinyls(); paintBand(); buildMelt(); build();
});
let resizeTimer, lastSize = "";
const sizeKey = () => [hero, meltCv, bandCv, document.querySelector(".record")].map((el) => el ? el.clientWidth + "x" + el.clientHeight : "").join("|");
lastSize = sizeKey();
addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const k = sizeKey();
    if (k === lastSize) return;
    lastSize = k; build(); buildMelt(); paintBand(); paintVinyls();
  }, 200);
});

// ---- 角色之间的小动作：都很慢、幅度很小，像画里的人喝多了 ----
// move：自己的动作；to：被牵动的搭档；reply：搭档的回应；spill：两人之间溅开一团酒
const ACT = {
  drift: { move: "sway", to: "bacchus", reply: "bob" },
  bacchus: { move: "lean", to: "moon", reply: "lean", spill: true },
  moon: { move: "lean", to: "bacchus", reply: "lean", spill: true },
  horned: { move: "shake", to: "jester", reply: "lean" },
  jester: { move: "lean", to: "horned", reply: "shake", spill: true },
};
const figAt = (p) => figs.find((f) => ((p.x - f.x) / f.rx) ** 2 + ((p.y - f.y) / f.ry) ** 2 < 1) || null;
// amp 跟着 GAIN（酒劲）变大；GAIN 越大，每一帧还多一点随机的抖
function moves(kind, dir, k, amp) {
  const j = () => (Math.random() - .5) * fx.gain * 6;
  const T = (x, y, r) => ({ transform: `translate(${x * amp + j()}px, ${y * amp + j()}px) rotate(${r * k * amp}deg)` }), O = { transform: "translate(0px, 0px) rotate(0deg)" };
  return {
    jolt: [O, T(-6, -8, -5), T(7, 3, 4), T(-4, -5, -3), T(3, 2, 2), O],
    sway: [O, T(-4, 2, -2.5), T(3, 0, 1.8), T(-1, 1, -.8), O],
    lean: [O, T(dir * 10, -3, dir * 4), T(dir * 12, -4, dir * 5), O],
    bob: [O, T(0, -7, 1.5), O, T(0, -5, -1.5), O, T(0, -3, 1), O],
    shake: [O, T(0, -3, -4), T(0, -2, 4), T(0, -3, -3.5), T(0, -1, 3), O],
  }[kind];
}
let lastAct = 0;
function perform(f, kind, toward, ms, easing) {
  if (f.busy) return;
  f.busy = true;
  const g = fx.gain, kf = moves(kind, toward ? Math.sign(toward.x - f.x) : 0, Math.min(1, 250 / f.s), .5 + g * 1.1);
  // GAIN 越大，动作越像被削波的信号：一顿一顿的
  const opt = { duration: ms, easing: easing || (g < .25 ? "ease-in-out" : `steps(${Math.round(36 - g * 30)})`) };
  f.el.animate(kf, opt).finished.then(() => { f.busy = false; });
  echo(f, kf, opt, toward ? Math.sign(toward.x - f.x) : 1);
}
// VERB：棱镜回声——动作后面拖着几层光谱色的残影，VERB 越大层数越多、拖得越长
function echo(f, kf, opt, dir) {
  const n = Math.round(fx.verb * 4);
  f.ghosts = f.ghosts || [];
  for (let i = 0; i < n; i++) {
    let gh = f.ghosts[i];
    if (!gh) {
      gh = f.ghosts[i] = document.createElement("canvas");
      gh.className = "fig"; gh.style.cssText = f.el.style.cssText; gh.style.opacity = 0;
      // 半分辨率：省内存，残影本来就该糊一点
      gh.width = f.el.width / 2; gh.height = f.el.height / 2;
      const c = gh.getContext("2d");
      c.drawImage(f.el, 0, 0, gh.width, gh.height); c.globalCompositeOperation = "source-in"; c.fillStyle = SPEC[[0, 2, 4, 5][i]]; c.fillRect(0, 0, gh.width, gh.height);
      hero.insertBefore(gh, f.el);
    }
    // 每层残影顺着动作的反方向错开一点，像光穿过棱镜散成光谱
    const o = .48 * (1 - i / (n + 1)), dx = -dir * (i + 1) * (6 + fx.verb * 10), dy = (i + 1) * 2;
    gh.animate(kf.map((fr, j) => {
      const mid = j && j < kf.length - 1;
      return { transform: (mid ? `translate(${dx}px, ${dy}px) ` : "translate(0px, 0px) ") + fr.transform, opacity: mid ? o : 0 };
    }), { ...opt, delay: (i + 1) * (100 + fx.verb * 200) });
  }
}
// FUZZ 踩下：画里所有人同时被电一下，溅开各自的颜料
function jolt() {
  if (reduce) return;
  lastAct = performance.now();
  for (const f of figs) { perform(f, "jolt", null, 900, "steps(6)"); splat(f.x, f.y - f.s * .1, f.col, 26, f.s * .4); }
}
// 转旋钮时画面当场回应：GAIN 让一个人按当前酒劲晃一下，VERB 让一组人动起来带出回声
let lastNudge = 0;
function nudge(key) {
  const now = performance.now();
  if (!fx.on || reduce || now - lastNudge < 900 || !figs.length) return;
  lastNudge = now;
  const f = figs[Math.random() * figs.length | 0];
  key === "gain" ? perform(f, "sway", null, 1800) : act(f);
}
function act(f) {
  const a = ACT[f.id], b = figs.find((g) => g.id === a.to);
  if (f.busy || reduce || !fx.on) return;
  lastAct = performance.now();
  perform(f, a.move, b, 3000);
  if (!b) return;
  setTimeout(() => perform(b, a.reply, f, 2800), 500);
  if (a.spill) setTimeout(() => spill(f, b), 1500);
}
// 碰杯 / 倒酒的地方溅开一团酒红，和你画的痕迹一样慢慢被色域吸收
function spill(a, b) {
  if (!bctx) return;
  const t = a.rx / (a.rx + b.rx), x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t - a.s * .05, col = isDark() ? "#c8243e" : "#7a1028";
  for (let i = 0; i < 9 && bleeds.length < 90; i++) bleeds.push({ x: x + (Math.random() - .5) * 40, y: y + (Math.random() - .5) * 26, r: 1, max: (14 + Math.random() * 26) * (1 + fx.verb) * (.6 + fx.gain * .8), col });
  splat(x, y, col, Math.round(12 + fx.gain * 20), 46);
}
function splat(x, y, col, n, rad) {
  if (!tctx) return;
  tctx.fillStyle = col;
  for (let i = 0; i < n; i++) {
    const ang = Math.random() * 6.28, r = 6 + Math.random() * rad;
    tctx.globalAlpha = .6 + Math.random() * .4; tctx.beginPath(); tctx.arc(x + Math.cos(ang) * r, y + Math.sin(ang) * r * .7, .6 + Math.random() * 2.4, 0, 7); tctx.fill();
  }
  lastMove = performance.now();
  if (!rafOn) { rafOn = true; requestAnimationFrame(loop); }
}
// 没人碰的时候，画里的人偶尔自己动一动；画不在视野里或页面隐藏时不动
let heroSeen = true;
if (hero) new IntersectionObserver(([e]) => { heroSeen = e.isIntersecting; }).observe(hero);
setInterval(() => {
  if (heroSeen && !document.hidden && performance.now() - lastAct > 9000 - fx.gain * 5000 && figs.length) act(figs[Math.random() * figs.length | 0]);
}, 4000);

// ---- 你在画上作画：鼠标滴出 Pollock 式的线；FUZZ 让线失真，VERB 决定痕迹停留多久、晕得多开 ----
function drip(a, b, now) {
  const P = abex(), d = Math.hypot(b.x - a.x, b.y - a.y);
  if (d < 1) return;
  const fig = figAt(b);
  if (fig && fig !== lastFig) {
    // 你的笔碰到一个角色：它的颜色在那里晕开一圈，你的笔也蘸上了它的颜色
    pickup = fig.col;
    for (let i = 0; i < 7 && bleeds.length < 90; i++) {
      const ang = Math.random() * 6.28, r = Math.random() * fig.rx * .6;
      bleeds.push({ x: b.x + Math.cos(ang) * r, y: b.y + Math.sin(ang) * r * .7, r: 1, max: (12 + Math.random() * 24) * (1 + fx.verb), col: fig.col });
    }
  }
  lastFig = fig;
  const sp = d / Math.max(16, now - a.t), col = pickup || P.trail[gesture % P.trail.length], g = fx.on ? fx.gain : 0;
  tctx.globalAlpha = 1; tctx.strokeStyle = tctx.fillStyle = col; tctx.lineWidth = Math.max(1.4, 4.2 - sp * 1.4) * (1 + g * .6);
  tctx.beginPath(); tctx.moveTo(a.x, a.y);
  if (g > .05) {
    // FUZZ：像被削波的吉他信号——线变成锯齿，时断时续
    const n = Math.max(2, d / 6 | 0), nx = -(b.y - a.y) / d, ny = (b.x - a.x) / d;
    for (let i = 1; i <= n; i++) {
      const t = i / n, j = (i % 2 ? 1 : -1) * g * 7 * (.5 + Math.random()), x = a.x + (b.x - a.x) * t + nx * j, y = a.y + (b.y - a.y) * t + ny * j;
      Math.random() < g * .25 ? tctx.moveTo(x, y) : tctx.lineTo(x, y);
    }
  } else {
    tctx.quadraticCurveTo((a.x + b.x) / 2 + (Math.random() - .5) * d * .35, (a.y + b.y) / 2 + (Math.random() - .5) * d * .35, b.x, b.y);
  }
  tctx.stroke();
  // 甩出的溅点：越快越多，失真越大越多
  for (let i = 0; i < sp * (4 + g * 10); i++) {
    if (Math.random() > .45) continue;
    const ang = Math.atan2(b.y - a.y, b.x - a.x) + (Math.random() - .5) * 1.4, r = 4 + Math.random() * 28 * Math.min(2, sp);
    tctx.globalAlpha = .6 + Math.random() * .4; tctx.beginPath(); tctx.arc(b.x + Math.cos(ang) * r, b.y + Math.sin(ang) * r, .5 + Math.random() * 2.2, 0, 7); tctx.fill();
  }
  // 停下来时积成一滴，往下淌
  if (sp < .12 && Math.random() < .3) {
    const L = 6 + Math.random() * 22;
    tctx.globalAlpha = 1; tctx.lineWidth = 1.6; tctx.beginPath(); tctx.moveTo(b.x, b.y); tctx.lineTo(b.x + (Math.random() - .5) * 2, b.y + L); tctx.stroke();
    tctx.beginPath(); tctx.arc(b.x, b.y + L + 1.5, 2.2, 0, 7); tctx.fill();
  }
  // 你的线穿过黑色巨笔：墨在交汇处晕开，VERB 越大晕得越开
  if (inkAt(b.x, b.y) && bleeds.length < 90 && Math.random() < .5) {
    const max = (14 + Math.random() * 22) * (1 + fx.verb);
    for (let i = 0; i < 3; i++) bleeds.push({ x: b.x + (Math.random() - .5) * max * .8, y: b.y + (Math.random() - .5) * max * .5, r: 1, max: max * (.35 + Math.random() * .5), col });
  }
}
function loop(t) {
  if (t - lastTick < 33) { requestAnimationFrame(loop); return; }
  lastTick = t;
  // 痕迹被色域慢慢吸收：VERB 越大，留得越久
  const v = fx.verb;
  for (const [c, rate] of [[tctx, .05 - v * .042], [bctx, .02 - v * .014]]) {
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = "destination-out"; c.globalAlpha = 1;
    c.fillStyle = `rgba(0,0,0,${rate})`; c.fillRect(0, 0, W * dpr, H * dpr); c.restore();
  }
  for (const b of bleeds) {
    b.r += (b.max - b.r) * .05;
    const g = bctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
    g.addColorStop(0, b.col); g.addColorStop(1, b.col + "00");
    bctx.globalAlpha = .08; bctx.fillStyle = g; bctx.beginPath(); bctx.ellipse(b.x, b.y, b.r, b.r * .75, 0, 0, 7); bctx.fill();
  }
  bleeds = bleeds.filter((b) => b.r < b.max - .6);
  // 盯鞋式光晕：痕迹缩小绘制再拉伸，自然变糊
  gctx.clearRect(0, 0, W, H); gctx.drawImage(trailCv, 0, 0, W, H); gctx.drawImage(bleedCv, 0, 0, W, H);
  if (t - lastMove < 4000 + v * 8000) requestAnimationFrame(loop);
  else { tctx.clearRect(0, 0, W, H); bctx.clearRect(0, 0, W, H); gctx.clearRect(0, 0, W, H); rafOn = false; }
}
hero?.addEventListener("pointermove", (e) => {
  const r = hero.getBoundingClientRect(), now = performance.now(), p = { x: e.clientX - r.left, y: e.clientY - r.top, t: now };
  // 你在哪里，那一片色域就微微亮起
  presence.style.transform = `translate(${p.x}px, ${p.y}px)`; hero.classList.add("here");
  const f = figAt(p);
  if (f && f !== hoverFig) act(f);
  hoverFig = f;
  if (reduce || !tctx || e.target.closest(".scrap")) { lastP = null; return; }
  if (lastP) drip(lastP, p, now);
  lastP = p; lastMove = now;
  if (!rafOn) { rafOn = true; requestAnimationFrame(loop); }
});
// 每次重新进入画面，换一种颜料
hero?.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "mouse") return;
  const r = hero.getBoundingClientRect(), f = figAt({ x: e.clientX - r.left, y: e.clientY - r.top });
  if (f) act(f);
});
hero?.addEventListener("pointerleave", () => { lastP = hoverFig = null; gesture++; pickup = lastFig = null; hero.classList.remove("here"); });
build();

// ---- 文章页：棱镜光谱色的阅读进度；目录里当前读到的那一节亮起来 ----
const progress = document.querySelector(".progress");
if (progress) {
  let ticking = false;
  const update = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    progress.style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`;
    ticking = false;
  };
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  update();
}
const tocLinks = [...document.querySelectorAll(".toc a")];
if (tocLinks.length) {
  const io = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) tocLinks.forEach((a) => a.classList.toggle("on", decodeURIComponent(a.hash.slice(1)) === e.target.id));
  }, { rootMargin: "0px 0px -75% 0px" });
  document.querySelectorAll(".prose :is(h2, h3)[id]").forEach((h) => io.observe(h));
}
