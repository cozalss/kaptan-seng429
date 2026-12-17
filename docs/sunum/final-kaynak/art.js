// Draws the artwork of the final deck's "sea chart" look: the contour chart that sits behind
// every slide, the cover's route and compass, the little paper boat, the light-theme icons and
// the cropped page thumbnails. Usage: node art.js
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const sharp = require("sharp");
const path = require("path");
const fa = require("react-icons/fa6");
const ROUTE = require("./route.js");

const OUT = path.join(__dirname, "media");
const INK = "#0F1B33", RED = "#D8432A", BRASS = "#B9772A";
const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`);
const save = (buf, name, opt = {}) => sharp(buf, { unlimited: true }).png({ compressionLevel: 9, ...opt }).toFile(path.join(OUT, name));

// ---- contour chart: a smooth height field traced with marching squares ----------------
function chart(W, H, cell) {
  const nx = Math.ceil(W / cell) + 1, ny = Math.ceil(H / cell) + 1;
  let seed = 20261216;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const bumps = Array.from({ length: 16 }, () => ({ x: rnd() * W, y: rnd() * H, r: 260 + rnd() * 620, a: (rnd() - 0.42) * 2 }));
  const waves = Array.from({ length: 4 }, () => ({ fx: (0.6 + rnd() * 1.6) / 900, fy: (0.6 + rnd() * 1.6) / 900, px: rnd() * 6, py: rnd() * 6, a: 0.25 + rnd() * 0.3 }));
  const f = (x, y) => bumps.reduce((s, b) => s + b.a * Math.exp(-((x - b.x) ** 2 + (y - b.y) ** 2) / (2 * b.r * b.r)), 0)
    + waves.reduce((s, w) => s + w.a * Math.sin(x * w.fx + w.px) * Math.cos(y * w.fy + w.py), 0);
  const v = [];
  let lo = Infinity, hi = -Infinity;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const z = f(i * cell, j * cell); v.push(z); lo = Math.min(lo, z); hi = Math.max(hi, z); }
  const at = (i, j) => v[j * nx + i];
  const LEVELS = 22, paths = [];
  for (let l = 1; l < LEVELS; l++) {
    const t = lo + (hi - lo) * l / LEVELS;
    let d = "";
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), e = at(i, j + 1);
      const pts = [];
      const cross = (p, q, x1, y1, x2, y2) => { if ((p < t) !== (q < t)) { const k = (t - p) / (q - p); pts.push([(x1 + (x2 - x1) * k) * cell, (y1 + (y2 - y1) * k) * cell]); } };
      cross(a, b, i, j, i + 1, j); cross(b, c, i + 1, j, i + 1, j + 1); cross(e, c, i, j + 1, i + 1, j + 1); cross(a, e, i, j, i, j + 1);
      for (let k = 0; k + 1 < pts.length; k += 2) d += `M${pts[k][0].toFixed(1)} ${pts[k][1].toFixed(1)}L${pts[k + 1][0].toFixed(1)} ${pts[k + 1][1].toFixed(1)}`;
    }
    const major = l % 4 === 0;
    paths.push(`<path d="${d}" fill="none" stroke="${INK}" stroke-opacity="${major ? 0.2 : 0.1}" stroke-width="${major ? 2.4 : 1.6}" stroke-linecap="round"/>`);
  }
  // graticule with small crosses where the lines meet, and a scatter of sounding dots
  let grid = "";
  const step = 400;
  for (let x = step; x < W; x += step) grid += `<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="${INK}" stroke-opacity="0.07" stroke-width="1.5"/>`;
  for (let y = step; y < H; y += step) grid += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="${INK}" stroke-opacity="0.07" stroke-width="1.5"/>`;
  for (let x = step; x < W; x += step) for (let y = step; y < H; y += step)
    grid += `<path d="M${x - 12} ${y}H${x + 12}M${x} ${y - 12}V${y + 12}" stroke="${INK}" stroke-opacity="0.28" stroke-width="2"/>`;
  for (let k = 0; k < 420; k++) grid += `<circle cx="${(rnd() * W).toFixed(0)}" cy="${(rnd() * H).toFixed(0)}" r="2.6" fill="${INK}" fill-opacity="0.16"/>`;
  return svg(W, H, grid + paths.join(""));
}

// ---- compass rose ------------------------------------------------------------------------
function compass(S) {
  const c = S / 2, R = S / 2 - 20;
  let b = `<circle cx="${c}" cy="${c}" r="${R}" fill="none" stroke="${INK}" stroke-width="4"/>`
    + `<circle cx="${c}" cy="${c}" r="${R - 26}" fill="none" stroke="${INK}" stroke-width="1.6"/>`
    + `<circle cx="${c}" cy="${c}" r="${R * 0.46}" fill="none" stroke="${INK}" stroke-width="1.6"/>`;
  for (let a = 0; a < 360; a += 5) {
    const len = a % 45 === 0 ? 26 : a % 15 === 0 ? 18 : 10, r = (a * Math.PI) / 180;
    b += `<line x1="${c + Math.sin(r) * R}" y1="${c - Math.cos(r) * R}" x2="${c + Math.sin(r) * (R - len)}" y2="${c - Math.cos(r) * (R - len)}" stroke="${INK}" stroke-width="${a % 45 === 0 ? 3 : 1.6}"/>`;
  }
  const point = (deg, len, wid, fill) => {
    const r = (deg * Math.PI) / 180, tip = [c + Math.sin(r) * len, c - Math.cos(r) * len];
    const side = (s) => [c + Math.sin(r + s * Math.PI / 2) * wid, c - Math.cos(r + s * Math.PI / 2) * wid];
    const [l, rr] = [side(-1), side(1)];
    return `<polygon points="${tip} ${l} ${c},${c}" fill="${fill}" stroke="${INK}" stroke-width="2"/>`
      + `<polygon points="${tip} ${rr} ${c},${c}" fill="#F5F0E6" stroke="${INK}" stroke-width="2"/>`;
  };
  for (const d of [45, 135, 225, 315]) b += point(d, R * 0.56, R * 0.09, INK);
  for (const d of [90, 180, 270]) b += point(d, R * 0.86, R * 0.12, INK);
  b += point(0, R * 0.92, R * 0.12, RED);
  b += `<circle cx="${c}" cy="${c}" r="10" fill="#F5F0E6" stroke="${INK}" stroke-width="3"/>`;
  return svg(S, S, b);
}

// ---- the paper boat that marks the place on the route -------------------------------------------
const boat = (fill, W = 400) => svg(W, W * 0.66,
  `<g transform="scale(${W / 100})"><polygon points="2,38 30,38 50,8 70,38 98,38 77,62 23,62" fill="${fill}"/>`
  + `<polygon points="50,8 70,38 50,38" fill="#000" fill-opacity="0.16"/><polygon points="2,38 98,38 77,62 23,62" fill="#000" fill-opacity="0.08"/></g>`);

// ---- cover route: a smooth dashed course through the dated waypoints ----------------------------
function route(PX) {
  const p = ROUTE.points.map(([x, y]) => [x * PX, y * PX]);
  let d = `M${p[0]}`;
  for (let i = 0; i < p.length - 1; i++) {      // Catmull-Rom to cubic Bezier
    const p0 = p[Math.max(0, i - 1)], p1 = p[i], p2 = p[i + 1], p3 = p[Math.min(p.length - 1, i + 2)];
    d += `C${p1[0] + (p2[0] - p0[0]) / 6} ${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6} ${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]} ${p2[1]}`;
  }
  let b = `<path d="${d}" fill="none" stroke="${RED}" stroke-width="7" stroke-dasharray="26 18" stroke-linecap="round"/>`;
  p.forEach(([x, y], i) => {
    const last = i === p.length - 1;
    b += `<circle cx="${x}" cy="${y}" r="${last ? 30 : 17}" fill="#F5F0E6" stroke="${last ? RED : INK}" stroke-width="${last ? 8 : 6}"/>`;
    if (last) b += `<circle cx="${x}" cy="${y}" r="12" fill="${RED}"/>`;
  });
  return svg(13.333 * PX, 7.5 * PX, b);
}

const ICONS = [
  ["ic_agent", fa.FaRobot, "B9772A", "FFFFFF", null],
  ["ic_code", fa.FaCode, "0F1B33", "FFFFFF", null],
  ["ic_source", fa.FaFileLines, "0F1B33", "FFFFFF", null],
  ["ic_human", fa.FaUser, "D8432A", "FFFFFF", null],
  ["ic_read", fa.FaBookOpen, "FBF3E4", "B9772A", "B9772A"],
  ["ic_rules", fa.FaScaleBalanced, "EEF1F7", "0F1B33", "0F1B33"],
  ["ic_approve", fa.FaUserCheck, "D8432A", "FFFFFF", null],
  ["ic_archive", fa.FaBoxArchive, "FBF3E4", "B9772A", "B9772A"],
  ["ic_memory", fa.FaClockRotateLeft, "FBF3E4", "B9772A", "B9772A"],
  ["ic_law", fa.FaLandmark, "FBF3E4", "B9772A", "B9772A"],
];
const GLYPHS = [["ic_tick", fa.FaCircleCheck, "B9772A"], ["ic_done", fa.FaCircleCheck, "0F1B33"], ["ic_open", fa.FaRegCircle, "8E98AE"]];

(async () => {
  await save(chart(4000, 2250, 12), "chart.png", { palette: true, quality: 90 });
  await save(compass(1000), "compass.png");
  await save(boat(RED), "boat.png");
  await save(route(240), "route.png");
  const S = 256;
  for (const [name, Icon, bg, fg, ring] of ICONS) {
    const stroke = ring ? ` stroke="#${ring}" stroke-width="8"` : "";
    const glyph = await sharp(Buffer.from(renderToStaticMarkup(React.createElement(Icon, { size: 132, color: "#" + fg })))).png().toBuffer();
    await sharp(svg(S, S, `<circle cx="${S / 2}" cy="${S / 2}" r="${S / 2 - 6}" fill="#${bg}"${stroke}/>`))
      .composite([{ input: glyph, gravity: "centre" }]).png().toFile(path.join(OUT, name + ".png"));
  }
  for (const [name, Icon, fg] of GLYPHS)
    await sharp(Buffer.from(renderToStaticMarkup(React.createElement(Icon, { size: 256, color: "#" + fg })))).png().toFile(path.join(OUT, name + ".png"));
  // page thumbnails: the top of each page, 1400 px wide, same shape (1.815 : 1)
  for (const [src, w] of [["t_neden", 2600], ["t_param", 2880], ["t_piyasalar", 2880], ["t_gecmis", 2880]])
    await sharp(path.join(OUT, src + ".png")).extract({ left: 0, top: 0, width: w, height: Math.round(w / 1.815) })
      .resize(1400).png({ compressionLevel: 9 }).toFile(path.join(OUT, src.replace("t_", "th_") + ".png"));
  for (const n of ["chart", "compass", "boat", "route", "th_neden"]) {
    const m = await sharp(path.join(OUT, n + ".png")).metadata();
    console.log(n, m.width, m.height, Math.round(require("fs").statSync(path.join(OUT, n + ".png")).size / 1024) + " KB");
  }
})();
