
{
const DATA = window.TIDE_DATA, TC = window.TideCore;
const seas = (t, lat) => TC.seasonal ? TC.seasonal(t, lat, DATA.seasonal) : 0;
const levelAt = (pc, times, lat) => { const h = TC.series(pc.cons, pc.ea, pc.ep, times); for (let i = 0; i < h.length; i++) h[i] += seas(times[i], lat); return h; };
const $ = id => document.getElementById(id);
const D2R = Math.PI / 180, MVT = 5 * 3600e3, HOUR = 3600e3;
const css = getComputedStyle(document.documentElement);
const pad = n => String(n).padStart(2, "0");
const fmtT = ms => { const d = new Date(ms + MVT); return pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()); };
const fmtD = ms => { const d = new Date(ms + MVT); return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }); };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const compass = d => ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(((d % 360) + 360) % 360 / 45) % 8];

// ------------------------------------------------------------------ decode grids
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const decodeGrid = g => {
  const bits = b64(g.wet), n = g.nx * g.ny, idx = new Int32Array(n).fill(-1);
  let w = 0;
  const lin = [];
  for (let i = 0; i < n; i++) if (bits[i >> 3] & (128 >> (i & 7))) { idx[i] = w++; lin.push(i); }
  const nk = g.cons.length, dep = new Int16Array(b64(g.depth).buffer);
  const rd = (key, sc) => { const b = b64(g[key]), f = new Float32Array(b.length); for (let i = 0; i < b.length; i++) f[i] = b[i] * sc; return f; };
  const ph = g.scale.ph * D2R;
  return { ...g, idx, lin: Int32Array.from(lin), nw: w, nk, depthArr: dep,
    ea: rd("ea", g.scale.ea), ua: rd("ua", g.scale.ua), va: rd("va", g.scale.va),
    ep: rd("ep", ph), up: rd("up", ph), vp: rd("vp", ph),
    lon1: g.lon0 + (g.nx - 1) * g.d, lat1: g.lat0 + (g.ny - 1) * g.d,
    lev: new Float32Array(w), u: new Float32Array(w), v: new Float32Array(w), img: null };
};
const grids = DATA.grids.map(decodeGrid), fine = grids.slice(1), coarse = grids[0];
// detail tiles (about 550 m, one per atoll), loaded only when needed; works from file:// too
const TILES = DATA.tiles || [], tileReq = {};
const inT = (t, lo, la, pad = 0) => lo >= t.lon0 - pad && lo <= t.lon1 + pad && la >= t.lat0 - pad && la <= t.lat1 + pad;
function loadTile(t) {
  if (tileReq[t.id]) return tileReq[t.id];
  return tileReq[t.id] = new Promise((res, rej) => {
    const s = document.createElement("script"); s.src = t.file; s.async = true;
    s.onload = () => res(t); s.onerror = () => { delete tileReq[t.id]; rej(new Error("tile " + t.id)); };
    document.head.appendChild(s);
  });
}
window.TIDE_TILE = g => {
  if (grids.some(x => x.name === g.name)) return;
  const G = decodeGrid(g); grids.push(G); fine.push(G); fieldT = null;
  if (typeof draw === "function") draw();
  const s = state && state.sel;
  if (s && inG(G, s.lon, s.lat)) select(s.lon, s.lat, s.name, true);
};
const tilesFor = (lo, la) => Promise.all(TILES.filter(t => inT(t, lo, la)).map(loadTile)).catch(() => null);
const inG = (g, lo, la) => lo >= g.lon0 && lo <= g.lon1 && la >= g.lat0 && la <= g.lat1;
function cellOf(g, lo, la) {
  const i = Math.round((lo - g.lon0) / g.d), j = Math.round((la - g.lat0) / g.d);
  if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return -1;
  return g.idx[j * g.nx + i];
}
function bestGrid(lo, la) { for (const g of fine) if (inG(g, lo, la) && cellOf(g, lo, la) >= 0) return g; return coarse; }

// ------------------------------------------------------------------ fields at a time
let fieldT = null;
function computeFields(t) {
  if (t === fieldT) return;
  fieldT = t;
  for (const g of grids) {
    const v = TC.vfu(t, g.cons), nk = g.nk, nw = g.nw;
    const fc = v.map(x => x.f), ar = v.map(x => x.arg * D2R);
    g.lev.fill(0); g.u.fill(0); g.v.fill(0);
    for (let k = 0; k < nk; k++) {
      const f = fc[k], a = ar[k], o = k * nw;
      for (let i = 0; i < nw; i++) {
        g.lev[i] += f * g.ea[o + i] * Math.cos(a - g.ep[o + i]);
        g.u[i] += f * g.ua[o + i] * Math.cos(a - g.up[o + i]);
        g.v[i] += f * g.va[o + i] * Math.cos(a - g.vp[o + i]);
      }
    }
  }
}
function uvAt(lo, la) {           // bilinear in the finest grid with water here
  const g = bestGrid(lo, la);
  const x = (lo - g.lon0) / g.d, y = (la - g.lat0) / g.d, i = Math.floor(x), j = Math.floor(y);
  let su = 0, sv = 0, sw = 0;
  for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const ii = i + di, jj = j + dj;
    if (ii < 0 || jj < 0 || ii >= g.nx || jj >= g.ny) continue;
    const c = g.idx[jj * g.nx + ii]; if (c < 0) continue;
    const w = (1 - Math.abs(x - ii)) * (1 - Math.abs(y - jj));
    su += w * g.u[c]; sv += w * g.v[c]; sw += w;
  }
  return sw > 0 ? [su / sw, sv / sw] : null;
}
// island outlines (GADM): a coarse bucket index so particles can be tested against the real shorelines
const ISL = DATA.islands.map(r => { let a = 180, b = -180, c = 90, d = -90; for (const [x, y] of r) { if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y; } return { r, a, b, c, d }; });
const IB = new Map(), IBK = (i, j) => i * 100000 + j, IBS = 0.05;
for (const p of ISL) for (let i = Math.floor(p.a / IBS); i <= Math.floor(p.b / IBS); i++) for (let j = Math.floor(p.c / IBS); j <= Math.floor(p.d / IBS); j++) { const k = IBK(i, j); if (!IB.has(k)) IB.set(k, []); IB.get(k).push(p); }
function onLand(lo, la) {
  const L = IB.get(IBK(Math.floor(lo / IBS), Math.floor(la / IBS))); if (!L) return false;
  for (const p of L) {
    if (lo < p.a || lo > p.b || la < p.c || la > p.d) continue;
    let ins = false; const r = p.r;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1]; if ((yi > la) !== (yj > la) && lo < (xj - xi) * (la - yi) / (yj - yi) + xi) ins = !ins; }
    if (ins) return true;
  }
  return false;
}
function isWet(lo, la) { const g = bestGrid(lo, la); return cellOf(g, lo, la) >= 0 && !onLand(lo, la); }

// point constituents (nearest wet cell of the finest grid)
function pointCons(lo, la) {
  for (const g of [...fine, coarse]) {
    if (!inG(g, lo, la)) continue;
    let best = -1, bd = 1e9;
    const i0 = Math.round((lo - g.lon0) / g.d), j0 = Math.round((la - g.lat0) / g.d);
    for (let r = 0; r <= 6 && best < 0; r++)
      for (let j = j0 - r; j <= j0 + r; j++) for (let i = i0 - r; i <= i0 + r; i++) {
        if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) continue;
        const c = g.idx[j * g.nx + i]; if (c < 0) continue;
        const d = (i - i0) ** 2 + (j - j0) ** 2; if (d < bd) { bd = d; best = c; }
      }
    if (best < 0) continue;
    const pick = (A, k) => A[k * g.nw + best];
    const ks = [...Array(g.nk).keys()];
    return { g, cell: best, cons: g.cons, depth: g.depthArr[best],
      ea: ks.map(k => pick(g.ea, k)), ep: ks.map(k => pick(g.ep, k) / D2R),
      ua: ks.map(k => pick(g.ua, k)), up: ks.map(k => pick(g.up, k) / D2R),
      va: ks.map(k => pick(g.va, k)), vp: ks.map(k => pick(g.vp, k) / D2R) };
  }
  return null;
}

// ------------------------------------------------------------------ theme (follows Raalhu's light/dark switch)
let T = {};
function readTheme() {
  const cs = getComputedStyle(document.documentElement), v = n => cs.getPropertyValue(n).trim();
  const light = document.documentElement.dataset.theme === "light";
  T = light ? {
    light, bg: v("--mapbg") || "#cbdff4", ink: v("--ink") || "#092447", halo: v("--page") || "#f4f8fd", accent: v("--sea") || "#154f9f",
    reef: "rgba(9,36,71,.42)", arrow: "rgba(9,36,71,.62)", arrowSpeed: "rgba(255,255,255,.85)", land: "#eadcb4", landEdge: "#8a7a52",
    level: [[29, 78, 137], [94, 160, 200], [234, 242, 243], [247, 160, 114], [217, 72, 15]],
    speed: [[214, 232, 247], [120, 178, 222], [40, 120, 190], [255, 196, 92], [214, 64, 69]] }
  : {
    light, bg: v("--mapbg") || "#12253e", ink: v("--ink") || "#f7faff", halo: v("--page") || "#060e1e", accent: v("--sea") || "#a6c9ff",
    reef: "rgba(166,201,255,.42)", arrow: "rgba(236,244,255,.62)", arrowSpeed: "rgba(6,14,30,.75)", land: "#e2d5ad", landEdge: "#9c8b5e",
    level: [[58, 118, 214], [42, 86, 150], [20, 40, 70], [150, 96, 70], [246, 164, 102]],
    speed: [[16, 34, 60], [22, 76, 134], [48, 146, 204], [166, 201, 255], [255, 214, 150]] };
  CM.level = ramp(T.level); CM.speed = ramp(T.speed);
}
new MutationObserver(() => { readTheme(); drawScale(); draw(); if (state.sel) updateLocation(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

// ------------------------------------------------------------------ colour maps
const ramp = stops => t => { t = Math.max(0, Math.min(1, t)); const n = stops.length - 1, k = Math.min(n - 1, Math.floor(t * n)), f = t * n - k; return stops[k].map((c, i) => Math.round(c + (stops[k + 1][i] - c) * f)); };
const CM = {};
const RANGE = { level: [-0.6, 0.6], speed: [0, 0.6] };
readTheme();

// ------------------------------------------------------------------ map view
const cv = $("map"), cx = cv.getContext("2d");
const COS = Math.cos(3 * D2R);
const view = { lon: 73.2, lat: 3.2, k: 120 };
let W = 0, H = 0, DPR = 1;
const px = lo => (lo - view.lon) * view.k * COS + W / 2;
const py = la => H / 2 - (la - view.lat) * view.k;
const lonOf = x => (x - W / 2) / (view.k * COS) + view.lon;
const latOf = y => view.lat - (y - H / 2) / view.k;
function fitBox(lo0, lo1, la0, la1) {
  view.lon = (lo0 + lo1) / 2; view.lat = (la0 + la1) / 2;
  view.k = Math.min(W / ((lo1 - lo0) * COS), H / (la1 - la0)) * 0.9;
  draw();
}
function resize() {
  DPR = window.devicePixelRatio || 1;
  const r = cv.getBoundingClientRect(); W = r.width; H = r.height;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  draw();
}
const roMap = new ResizeObserver(resize); roMap.observe(cv);

function gridImage(g, layer) {
  if (!g.img) { g.img = document.createElement("canvas"); g.img.width = g.nx; g.img.height = g.ny; g.ictx = g.img.getContext("2d"); g.idata = g.ictx.createImageData(g.nx, g.ny); }
  const d = g.idata.data, [lo, hi] = RANGE[layer], cm = CM[layer];
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
    const c = g.idx[j * g.nx + i], o = ((g.ny - 1 - j) * g.nx + i) * 4;
    if (c < 0) { d[o + 3] = 0; continue; }
    const val = layer === "level" ? g.lev[c] : Math.hypot(g.u[c], g.v[c]);
    const rgb = cm((val - lo) / (hi - lo));
    d[o] = rgb[0]; d[o + 1] = rgb[1]; d[o + 2] = rgb[2]; d[o + 3] = 255;
  }
  g.ictx.putImageData(g.idata, 0, 0);
  return g.img;
}

let state = { t: 0, layer: "level", sel: null, pick: null };
const sim = { parts: [], plume: null, running: false };

function draw() {
  if (!W) return;
  computeFields(state.t);
  cx.setTransform(DPR, 0, 0, DPR, 0, 0);
  cx.fillStyle = T.bg;
  cx.fillRect(0, 0, W, H);
  cx.imageSmoothingEnabled = true;
  for (const g of grids) {
    const x0 = px(g.lon0 - g.d / 2), x1 = px(g.lon1 + g.d / 2), y0 = py(g.lat1 + g.d / 2), y1 = py(g.lat0 - g.d / 2);
    if (x1 < 0 || x0 > W || y1 < 0 || y0 > H) continue;
    if (g !== coarse && view.k < 250) continue;     // fine tiles only when zoomed in
    cx.drawImage(gridImage(g, state.layer), x0, y0, x1 - x0, y1 - y0);
  }
  if (view.k >= 250) for (const t of TILES) if (!tileReq[t.id]) {
    const x0 = px(t.lon0), x1 = px(t.lon1), y0 = py(t.lat1), y1 = py(t.lat0);
    if (x1 > 0 && x0 < W && y1 > 0 && y0 < H) loadTile(t).catch(() => { });
  }
  // reefs and islands
  cx.lineWidth = 0.7; cx.strokeStyle = T.reef;
  cx.beginPath();
  for (const l of DATA.reefs) { cx.moveTo(px(l[0][0]), py(l[0][1])); for (let i = 1; i < l.length; i++) cx.lineTo(px(l[i][0]), py(l[i][1])); }
  cx.stroke();
  // current arrows when zoomed in
  if (view.k > 300) {
    cx.strokeStyle = state.layer === "speed" ? T.arrowSpeed : T.arrow; cx.lineWidth = 1.2;
    const step = 34, sc = 26 / 0.8;
    for (let y = step / 2; y < H; y += step) for (let x = step / 2; x < W; x += step) {
      const uv = uvAt(lonOf(x), latOf(y)); if (!uv) continue;
      const s = Math.hypot(uv[0], uv[1]); if (s < 0.03) continue;
      const L = Math.min(1, s / 0.8) * sc, dx = uv[0] / s * L, dy = -uv[1] / s * L;
      cx.beginPath(); cx.moveTo(x - dx / 2, y - dy / 2); cx.lineTo(x + dx / 2, y + dy / 2);
      const a = Math.atan2(dy, dx), hx = x + dx / 2, hy = y + dy / 2;
      cx.lineTo(hx - 5 * Math.cos(a - 0.5), hy - 5 * Math.sin(a - 0.5)); cx.moveTo(hx, hy); cx.lineTo(hx - 5 * Math.cos(a + 0.5), hy - 5 * Math.sin(a + 0.5));
      cx.stroke();
    }
  }
  // plume density
  if (sim.plume && sim.plume.parts.length) drawPlume();
  // particles
  // particles: white with a dark edge so they stand out on any water colour (orange high tide too)
  if (sim.parts.length && sim.cpath && sim.cpath.length > 1) {   // where the cloud as a whole has gone
    cx.beginPath(); cx.moveTo(px(sim.cpath[0][0]), py(sim.cpath[0][1])); for (const q of sim.cpath) cx.lineTo(px(q[0]), py(q[1]));
    cx.lineWidth = 5; cx.strokeStyle = "rgba(10,25,28,.55)"; cx.stroke(); cx.lineWidth = 2.5; cx.strokeStyle = "#ffd23f"; cx.stroke();
    const a = sim.cpath[0]; cx.beginPath(); cx.arc(px(a[0]), py(a[1]), 6, 0, 6.283); cx.fillStyle = "#ffd23f"; cx.fill(); cx.lineWidth = 2; cx.strokeStyle = "#0f2326"; cx.stroke();
  }
  if (sim.parts.length) {
    const path = () => { cx.beginPath(); for (const p of sim.parts) { const tr = p.trail; if (tr.length < 2) continue; cx.moveTo(px(tr[0][0]), py(tr[0][1])); for (const q of tr) cx.lineTo(px(q[0]), py(q[1])); } };
    path(); cx.lineWidth = 3; cx.strokeStyle = "rgba(10,25,28,.45)"; cx.stroke();
    path(); cx.lineWidth = 1.2; cx.strokeStyle = "rgba(255,255,255,.85)"; cx.stroke();
    for (const p of sim.parts) {
      cx.beginPath(); cx.arc(px(p.lo), py(p.la), 3, 0, 6.283);
      cx.fillStyle = p.stuck ? "#9aa5a6" : "#ffffff"; cx.fill();
      cx.lineWidth = 1.2; cx.strokeStyle = "#0f2326"; cx.stroke();
    }
  }
  // islands on top of everything in the water
  cx.fillStyle = T.land; cx.strokeStyle = T.landEdge; cx.lineWidth = 0.6;
  for (const p of DATA.islands) { cx.beginPath(); cx.moveTo(px(p[0][0]), py(p[0][1])); for (let i = 1; i < p.length; i++) cx.lineTo(px(p[i][0]), py(p[i][1])); cx.closePath(); cx.fill(); if (view.k > 250) cx.stroke(); }
  // gauges, places, selection
  cx.font = "600 12px Manrope, Arial, sans-serif";
  for (const [n, lo, la] of DATA.gauges) { const x = px(lo), y = py(la); cx.fillStyle = T.accent; cx.strokeStyle = T.halo; cx.lineWidth = 1.5; cx.beginPath(); cx.moveTo(x, y - 7); cx.lineTo(x + 6, y + 5); cx.lineTo(x - 6, y + 5); cx.closePath(); cx.stroke(); cx.fill(); }
  if (view.k > 350) { cx.lineJoin = "round"; cx.lineWidth = 3; cx.strokeStyle = T.halo; cx.fillStyle = T.ink; for (const [n, lo, la, rk] of DATA.places) { if (rk === 2 && view.k < 1500) continue; const x = px(lo), y = py(la); if (x > -50 && x < W && y > 0 && y < H) { cx.strokeText(n, x + 6, y - 4); cx.fillText(n, x + 6, y - 4); } } }
  for (const [pt, col] of [[state.sel, T.accent], [state.relTrk, "#ffd23f"], [state.relPlm, "#c792ea"]]) {
    if (!pt) continue; const x = px(pt.lon), y = py(pt.lat);
    cx.lineWidth = 4; cx.strokeStyle = T.halo; cx.beginPath(); cx.arc(x, y, 8, 0, 7); cx.stroke();
    cx.lineWidth = 2; cx.strokeStyle = col; cx.beginPath(); cx.arc(x, y, 8, 0, 7); cx.stroke();
  }
  $("clock").textContent = fmtT(state.t); $("clockD").textContent = fmtD(state.t) + ", Maldives time";
  drawTL();
  if ($("ixPlace") && state.sel) $("ixPlace").textContent = state.sel.name; if ($("ixTime")) $("ixTime").textContent = fmtT(state.t);
  updateNow();
}
function tlWindow() { const d = new Date(state.t + MVT); d.setUTCHours(0, 0, 0, 0); return d.getTime() - MVT; }   // local midnight
function drawTL() {               // two days of tide at the selected place, with the map time marked
  const svg = $("tlSvg"), s = state.sel; if (!svg || !s) return;
  const w = svg.clientWidth || 600, h = svg.clientHeight || 64, t0 = tlWindow(), n = 97;
  if (drawTL.key !== s.name + t0 + w) {
    const ts = Array.from({ length: n }, (_, i) => t0 + i * 1800e3), z = levelAt(s.pc, ts, s.lat);
    const lo = Math.min(...z), hi = Math.max(...z), Y = v => h - 16 - (v - lo) / (hi - lo || 1) * (h - 26);
    let p = ""; z.forEach((v, i) => p += (i ? "L" : "M") + (i / (n - 1) * w).toFixed(1) + "," + Y(v).toFixed(1));
    let g = `<path d="${p}L${w},${h - 14}L0,${h - 14}Z" fill="var(--sea-soft)"/><path d="${p}" fill="none" stroke="var(--sea)" stroke-width="2"/>`;
    for (let k = 0; k <= 8; k++) { const x = k / 8 * w; g += `<line x1="${x}" x2="${x}" y1="${h - 14}" y2="${h - 10}" stroke="var(--ink3)"/>`; if (k % 2 === 0 && k < 8) g += `<text x="${x + 3}" y="${h - 1}" font-size="10" fill="var(--ink2)">${k % 4 === 0 ? fmtD(t0 + k * 6 * HOUR) : pad((k % 4) * 6) + ":00"}</text>`; }
    drawTL.key = s.name + t0 + w; drawTL.base = g;
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  }
  const x = (state.t - t0) / (2 * 86400e3) * w, nowX = (Date.now() - t0) / (2 * 86400e3) * w;
  let m = "";
  if (nowX >= 0 && nowX <= w) m += `<line x1="${nowX}" x2="${nowX}" y1="2" y2="${h - 14}" stroke="var(--ink3)" stroke-dasharray="3 3"/><text x="${nowX + 3}" y="10" font-size="10" fill="var(--ink2)">now</text>`;
  m += `<line x1="${x}" x2="${x}" y1="0" y2="${h - 14}" stroke="var(--ink)" stroke-width="1.5"/><circle cx="${x}" cy="${h - 14}" r="5" fill="var(--sea)"/>`;
  svg.innerHTML = drawTL.base + m;
}
state.datum = "msl";
function lowestTide(s) {             // lowest predicted tide over the next 365 days (hourly), a stand-in for chart datum
  if (s.low == null) { const t0 = Math.floor(Date.now() / HOUR) * HOUR, ts = Array.from({ length: 366 * 24 }, (_, i) => t0 + i * HOUR); const h = levelAt(s.pc, ts, s.lat); let m = Infinity; for (const v of h) if (v < m) m = v; s.low = m; }
  return s.low;
}
const datumOff = s => state.datum === "low" ? -lowestTide(s) : 0;
const datumWord = () => state.datum === "low" ? "above the lowest tide" : "relative to mean sea level";
const fmtH = z => state.datum === "low" ? z.toFixed(2) : (z >= 0 ? "+" : "−") + Math.abs(z).toFixed(2);
function updateNow() {           // the big "right now" number for the selected place, at the map time
  const s = state.sel; if (!s || !$("nowLev")) return;
  const pc = s.pc, t0 = state.t, ts = [t0 - 600e3, t0, t0 + 600e3];
  const off = datumOff(s), h = levelAt(pc, ts, s.lat).map(x => x + off), u = TC.series(pc.cons, pc.ua, pc.up, [t0])[0], v = TC.series(pc.cons, pc.va, pc.vp, [t0])[0];
  const sp = Math.hypot(u, v), dir = (Math.atan2(u, v) / D2R + 360) % 360, rising = h[2] > h[0];
  $("nowLev").textContent = fmtH(h[1]);
  $("nowWhen").textContent = "Tide at " + fmtT(t0) + ", " + fmtD(t0);
  $("nowTrend").textContent = rising ? "Rising, flood tide" : "Falling, ebb tide";
  $("nowCur").textContent = sp.toFixed(2); $("nowDir").textContent = sp < 0.03 ? "slack" : "towards " + compass(dir) + " " + Math.round(dir) + "°";
  $("nowArrow").style.transform = `rotate(${dir}deg)`; $("nowArrow").style.transformOrigin = "50px 50px"; $("nowArrow").style.opacity = sp < 0.03 ? .25 : 1;
}
function drawPlume() {
  const cell = 5, nxp = Math.ceil(W / cell), nyp = Math.ceil(H / cell), cnt = new Float32Array(nxp * nyp);
  let mx = 0;
  for (const p of sim.plume.parts) { const i = Math.floor(px(p.lo) / cell), j = Math.floor(py(p.la) / cell); if (i < 0 || j < 0 || i >= nxp || j >= nyp) continue; const c = ++cnt[j * nxp + i]; if (c > mx) mx = c; }
  if (!mx) return;
  for (let j = 0; j < nyp; j++) for (let i = 0; i < nxp; i++) {
    const c = cnt[j * nxp + i]; if (!c) continue;
    const t = Math.sqrt(c / mx);
    cx.fillStyle = `rgba(${Math.round(122 + 133 * t)},${Math.round(46 + 60 * t)},${Math.round(143 - 80 * t)},${0.25 + 0.6 * t})`;
    cx.fillRect(i * cell, j * cell, cell, cell);
  }
}
function drawScale() {
  const c = $("scaleC").getContext("2d"), cm = CM[state.layer];
  for (let i = 0; i < 180; i++) { const r = cm(i / 179); c.fillStyle = `rgb(${r})`; c.fillRect(i, 0, 1, 10); }
  const [lo, hi] = RANGE[state.layer];
  $("s0").textContent = lo.toFixed(1); $("s1").textContent = hi.toFixed(1) + (state.layer === "level" ? " m" : " m/s");
  $("scaleT").textContent = state.layer === "level" ? "Water level (m)" : "Current speed (m/s)";
  if ($("scaleU")) $("scaleU").textContent = state.layer === "level" ? "relative to mean sea level" : "depth-averaged tidal current";
  if ($("sMid")) $("sMid").textContent = ((lo + hi) / 2).toFixed(1);
}

// ------------------------------------------------------------------ map interaction
const ptrs = new Map(); let downAt = null, pinch0 = null, mid0 = null, tipT = 0;
// phones: one finger scrolls the page (and taps pick a place); two fingers move and zoom the map
const isTouch = e => e.pointerType === "touch";
function twoFingerTip() { const h = $("hint2"); if (!h || Date.now() - tipT < 2500) return; tipT = Date.now(); h.style.opacity = 1; clearTimeout(twoFingerTip.t); twoFingerTip.t = setTimeout(() => h.style.opacity = 0, 1600); }
cv.addEventListener("pointerdown", e => {
  if (!isTouch(e)) cv.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, [e.offsetX, e.offsetY, e.pointerType]); downAt = ptrs.size === 1 ? [e.offsetX, e.offsetY, Date.now()] : null;
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k: view.k }; mid0 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
});
cv.addEventListener("pointermove", e => {
  if (!ptrs.has(e.pointerId)) return;
  const prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, [e.offsetX, e.offsetY, e.pointerType]);
  if (ptrs.size === 2 && pinch0) {
    const [a, b] = [...ptrs.values()], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    view.k = Math.max(60, Math.min(6000, pinch0.k * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch0.d));
    view.lon -= (m[0] - mid0[0]) / (view.k * COS); view.lat += (m[1] - mid0[1]) / view.k; mid0 = m; draw(); return;
  }
  if (isTouch(e)) { if (downAt && Math.hypot(e.offsetX - downAt[0], e.offsetY - downAt[1]) > 12) twoFingerTip(); return; }
  view.lon -= (e.offsetX - prev[0]) / (view.k * COS); view.lat += (e.offsetY - prev[1]) / view.k; draw();
});
const endPtr = e => { ptrs.delete(e.pointerId); if (ptrs.size < 2) { pinch0 = null; mid0 = null; } };
cv.addEventListener("pointerup", e => {
  const tap = downAt && ptrs.size === 1 && Math.hypot(e.offsetX - downAt[0], e.offsetY - downAt[1]) < 8 && Date.now() - downAt[2] < 500;
  endPtr(e); if (tap) mapClick(lonOf(e.offsetX), latOf(e.offsetY));
  downAt = null;
});
cv.addEventListener("pointercancel", e => { endPtr(e); downAt = null; });     // the page took over the gesture to scroll
cv.addEventListener("touchmove", e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
cv.addEventListener("wheel", e => { e.preventDefault(); const lo = lonOf(e.offsetX), la = latOf(e.offsetY); view.k = Math.max(60, Math.min(6000, view.k * Math.exp(-e.deltaY * 0.0015))); view.lon = lo - (e.offsetX - W / 2) / (view.k * COS); view.lat = la + (e.offsetY - H / 2) / view.k; draw(); }, { passive: false });
const zoomBy = f => { view.k = Math.max(60, Math.min(6000, view.k * f)); draw(); };
$("zin").onclick = () => zoomBy(1.6); $("zout").onclick = () => zoomBy(1 / 1.6);
$("zall").onclick = () => { $("atoll").value = ""; fitBox(72.4, 74.0, -0.9, 7.2); };

function mapClick(lo, la) {
  if (state.pick) {
    const which = state.pick; state.pick = null; $("hint").style.display = "none";
    if (!isWet(lo, la)) { $(which === "trk" ? "trkAt" : "plmAt").textContent = "That point is on land; pick a water point"; return; }
    state[which === "trk" ? "relTrk" : "relPlm"] = { lon: lo, lat: la };
    $(which === "trk" ? "trkAt" : "plmAt").textContent = la.toFixed(4) + "° N, " + lo.toFixed(4) + "° E";
    draw(); return;
  }
  select(lo, la, null);
}

// ------------------------------------------------------------------ atolls, places
$("atoll").insertAdjacentHTML("beforeend", DATA.atolls.map((a, i) => `<option value="${i}">${esc(a[0])}</option>`).join(""));
$("atoll").onchange = e => { const a = DATA.atolls[e.target.value]; if (a) fitBox(a[1], a[2], a[3], a[4]); else fitBox(72.4, 74.0, -0.9, 7.2); };
$("places").innerHTML = DATA.places.map(p => `<option value="${esc(p[0])}">`).join("");
$("search").addEventListener("change", e => { const p = DATA.places.find(q => q[0].toLowerCase() === e.target.value.trim().toLowerCase()); if (p) { select(p[1], p[2], p[0]); view.lon = p[1]; view.lat = p[2]; view.k = Math.max(view.k, 900); draw(); } });

// ------------------------------------------------------------------ location panel
let lastTable = "", last = null;
function select(lo, la, name, refresh) {
  if (!refresh) tilesFor(lo, la);
  const pc = pointCons(lo, la);
  if (!pc) { $("locMeta").textContent = "No water data here. Pick a point in the sea or a lagoon."; return; }
  if (!name) { const near = DATA.places.map(p => [p, Math.hypot((p[1] - lo) * COS, p[2] - la) * 111]).sort((a, b) => a[1] - b[1])[0]; name = near && near[1] < 3 ? "Near " + near[0][0] : "Selected point"; }
  state.sel = { lon: lo, lat: la, name, pc };
  $("locName").textContent = name;
  $("locMeta").textContent = `${la.toFixed(4)}° N, ${lo.toFixed(4)}° E · depth about ${Math.round(pc.depth)} m · ${pc.g === coarse ? "national grid (2.8 km)" : pc.g.name + " detail (550 m)"}`;
  for (const id of ["trkAt", "plmAt"]) if (!state[id === "trkAt" ? "relTrk" : "relPlm"]) $(id).textContent = "At " + name;
  updateLocation(); draw();
}
function updateLocation() {
  const s = state.sel; if (!s) return;
  if (window.HWatch) HWatch.render($("hwDhv"), { name: (s.name || "this spot").replace(/^Near /, ""), lat: s.lat, lon: s.lon, base: "https://zubba02.github.io" });
  const sd = $("start").value ? Date.parse($("start").value + "T00:00:00Z") - MVT : state.t;
  const days = Math.max(1, Math.min(62, +$("days").value || 3));
  const n = Math.round(days * 144) + 1, times = Array.from({ length: n }, (_, i) => sd + i * 600e3);
  const pc = s.pc;
  const off = datumOff(s), h = levelAt(pc, times, s.lat).map(x => x + off), u = TC.series(pc.cons, pc.ua, pc.up, times), v = TC.series(pc.cons, pc.va, pc.vp, times);
  const sp = h.map((_, i) => Math.hypot(u[i], v[i]));
  // highs and lows
  const hl = [];
  for (let i = 1; i < n - 1; i++) { if (h[i] > h[i - 1] && h[i] >= h[i + 1]) hl.push([times[i], "High", h[i]]); if (h[i] < h[i - 1] && h[i] <= h[i + 1]) hl.push([times[i], "Low", h[i]]); }
  const fl = [];
  for (let i = 1; i < n - 1; i++) {
    if (sp[i] < sp[i - 1] && sp[i] <= sp[i + 1]) fl.push([times[i], "Slack", sp[i], null]);
    if (sp[i] > sp[i - 1] && sp[i] >= sp[i + 1] && sp[i] > 0.05) fl.push([times[i], h[i + 1] > h[i - 1] ? "Peak flood" : "Peak ebb", sp[i], Math.atan2(u[i], v[i]) / D2R]);
  }
  const ranges = hl.slice(1).map((e, i) => Math.abs(e[2] - hl[i][2]));
  const maxR = ranges.length ? Math.max(...ranges) : 0, avgR = ranges.length ? ranges.reduce((a, b) => a + b) / ranges.length : 0;
  const next = hl.find(e => e[0] > state.t);
  const nH = hl.find(e => e[0] > state.t && e[1] === "High"), nL = hl.find(e => e[0] > state.t && e[1] === "Low");
  const card = (lab, val, unit, sub) => `<div><span>${esc(lab)}</span><b>${esc(val)}<small>${esc(unit)}</small></b><em>${esc(sub)}</em></div>`;
  $("kpis").innerHTML = card("Next high", nH ? fmtT(nH[0]) : "–", "", nH ? `${fmtD(nH[0])} · ${fmtH(nH[2])} m` : "")
    + card("Next low", nL ? fmtT(nL[0]) : "–", "", nL ? `${fmtD(nL[0])} · ${fmtH(nL[2])} m` : "")
    + card("Largest range", maxR.toFixed(2), "m", `average ${avgR.toFixed(2)} m over ${days} day${days > 1 ? "s" : ""}`)
    + card("Strongest current", Math.max(...sp).toFixed(2), "m/s", "in this period");
  let prevDay = "";
  $("tHL").innerHTML = hl.map(([t, k, z]) => { const d = fmtD(t), sh = d !== prevDay ? d : ""; prevDay = d; return `<tr><td>${esc(sh)}</td><td>${fmtT(t)}</td><td class="${k === "High" ? "hi" : ""}">${k}</td><td>${fmtH(z)} m</td></tr>`; }).join("");
  prevDay = "";
  $("tFlow").innerHTML = fl.map(([t, k, s, d]) => { const dd = fmtD(t), sh = dd !== prevDay ? dd : ""; prevDay = dd; return `<tr><td>${esc(sh)}</td><td>${fmtT(t)}</td><td class="${k === "Slack" ? "" : "hi"}">${k}</td><td>${s.toFixed(2)} m/s</td><td>${d === null ? "" : compass(d) + " " + Math.round((d + 360) % 360) + "°"}</td></tr>`; }).join("");
  last = { s, times, h, sp, u, v, hl, fl, days, sd };
  lastTable = `time_mvt,level_m_${state.datum === "low" ? "above_lowest_tide" : "msl"},speed_ms,towards_deg\n` + times.map((t, i) => { const d = new Date(t + MVT).toISOString().slice(0, 16).replace("T", " "); return `${d},${h[i].toFixed(3)},${sp[i].toFixed(3)},${Math.round((Math.atan2(u[i], v[i]) / D2R + 360) % 360)}`; }).join("\n");
  chart($("chLevel"), times, [[h, "var(--sea2)"]], hl.map(e => [e[0], e[2], e[1] === "High"]), "Water level (m, " + datumWord() + ")");
  $("datumNote").textContent = state.datum === "low" ? `Zero is the lowest tide expected in the next 12 months here (${Math.abs(lowestTide(s)).toFixed(2)} m below mean sea level), close to what tide tables call chart datum.` : "Zero is mean sea level. Negative heights are below it.";
  chart($("chFlow"), times, [[sp, "var(--coral)"]], fl.filter(e => e[1] === "Slack").map(e => [e[0], e[2], false]), "Current speed (m/s)");
  sendSummary(hl, maxR);
}
function chart(svg, times, series, marks, label) {
  const w = svg.clientWidth || 300, h = svg.clientHeight || 170, l = 40, r = 8, t = 18, b = 22;
  let lo = Infinity, hi = -Infinity; for (const [s] of series) for (const v of s) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (hi - lo < 1e-6) hi = lo + 1; const padv = (hi - lo) * 0.08; lo -= padv; hi += padv;
  const X = tt => l + (tt - times[0]) / (times[times.length - 1] - times[0]) * (w - l - r), Y = v => t + (hi - v) / (hi - lo) * (h - t - b);
  let g = `<text x="${l}" y="13" font-size="12" fill="currentColor" opacity=".7">${esc(label)}</text>`;
  for (let k = 0; k <= 4; k++) { const v = lo + (hi - lo) * k / 4; g += `<line x1="${l}" x2="${w - r}" y1="${Y(v)}" y2="${Y(v)}" stroke="currentColor" opacity=".12"/><text x="${l - 4}" y="${Y(v) + 4}" font-size="11" text-anchor="end" fill="currentColor" opacity=".6">${v.toFixed(2)}</text>`; }
  const d0 = new Date(times[0] + MVT); d0.setUTCHours(24, 0, 0, 0);
  const every = Math.max(1, Math.ceil(64 / ((w - l - r) / ((times[times.length - 1] - times[0]) / 86400e3))));   // day labels at least 64 px apart
  for (let d = d0.getTime() - MVT, k = 0; d < times[times.length - 1]; d += 86400e3, k++) if (k % every === 0) g += `<line x1="${X(d)}" x2="${X(d)}" y1="${t}" y2="${h - b}" stroke="currentColor" opacity=".18"/><text x="${X(d) + 3}" y="${h - 6}" font-size="11" fill="currentColor" opacity=".6">${esc(fmtD(d))}</text>`;
  for (const [s, col] of series) { const step = Math.max(1, Math.floor(s.length / (w * 1.5))); let p = ""; for (let i = 0; i < s.length; i += step) p += (p ? "L" : "M") + X(times[i]).toFixed(1) + "," + Y(s[i]).toFixed(1); g += `<path d="${p}" fill="none" stroke="${col}" stroke-width="2"/>`; }
  for (const [tt, v, up] of marks) g += `<circle cx="${X(tt)}" cy="${Y(v)}" r="3" fill="${up ? "var(--coral)" : "var(--sea2)"}"/>`;
  if (state.t >= times[0] && state.t <= times[times.length - 1]) g += `<line x1="${X(state.t)}" x2="${X(state.t)}" y1="${t}" y2="${h - b}" stroke="var(--coral)" stroke-dasharray="3 3"/>`;
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`); svg.innerHTML = g;
}
for (const id of ["start", "days"]) $(id).addEventListener("change", updateLocation);
function save(name, blob) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
const slug = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
const fileBase = () => `dhiyavaru_${slug(last.s.name)}_${new Date(last.sd + MVT).toISOString().slice(0, 10)}_${last.days}d`;
$("csv").onclick = () => { if (!last) return; save(fileBase() + "_10min.csv", new Blob([`# dhiyavaru tide prediction, ${last.s.name} (${last.s.lat.toFixed(4)} N, ${last.s.lon.toFixed(4)} E), Maldives time, heights ${datumWord()}\n` + lastTable + "\n"], { type: "text/csv" })); };
$("csvHL").onclick = () => {
  if (!last) return;
  const rows = last.hl.map(([t, k, z]) => `${new Date(t + MVT).toISOString().slice(0, 16).replace("T", " ")},${k},${z.toFixed(2)}`).join("\n");
  save(fileBase() + "_tide_table.csv", new Blob([`# dhiyavaru tide table, ${last.s.name} (${last.s.lat.toFixed(4)} N, ${last.s.lon.toFixed(4)} E), Maldives time (UTC+5), heights in m ${datumWord()}\ntime_mvt,tide,height_m\n${rows}\n`], { type: "text/csv" }));
};
$("png").onclick = () => { if (last) tidePNG(last).toBlob(b => save(fileBase() + ".png", b), "image/png"); };
function tidePNG(L) {               // a self-contained, shareable tide graph
  const Wd = 1600, Hd = 900, c = document.createElement("canvas"); c.width = Wd; c.height = Hd; const g = c.getContext("2d");
  const ink = "#092447", sub = "#506786", sea = "#154f9f", hot = "#c2560f", grid = "#dce6f3";
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, Wd, Hd);
  g.fillStyle = ink; g.font = "800 44px Manrope, Arial, sans-serif"; g.fillText(`Tide at ${L.s.name}`, 70, 92);
  g.fillStyle = sub; g.font = "500 24px Manrope, Arial, sans-serif";
  g.fillText(`${fmtD(L.sd)} to ${fmtD(L.sd + L.days * 86400e3 - 1)} · Maldives time (UTC+5) · heights in metres ${datumWord()} · ${L.s.lat.toFixed(3)}° N, ${L.s.lon.toFixed(3)}° E`, 70, 134);
  const l = 120, r = Wd - 60, t = 190, b = Hd - 150;
  let lo = Math.min(...L.h), hi = Math.max(...L.h); const pv = (hi - lo) * 0.12; lo -= pv; hi += pv;
  const X = tt => l + (tt - L.times[0]) / (L.times[L.times.length - 1] - L.times[0]) * (r - l), Y = v => t + (hi - v) / (hi - lo) * (b - t);
  g.strokeStyle = grid; g.lineWidth = 1.5; g.fillStyle = sub; g.font = "500 22px Manrope, Arial, sans-serif"; g.textAlign = "right";
  for (let k = 0; k <= 5; k++) { const v = lo + (hi - lo) * k / 5; g.beginPath(); g.moveTo(l, Y(v)); g.lineTo(r, Y(v)); g.stroke(); g.fillText(v.toFixed(2), l - 14, Y(v) + 8); }
  g.textAlign = "left"; const d0 = new Date(L.times[0] + MVT); d0.setUTCHours(24, 0, 0, 0);
  for (let d = d0.getTime() - MVT; d < L.times[L.times.length - 1]; d += 86400e3) { g.beginPath(); g.moveTo(X(d), t); g.lineTo(X(d), b); g.stroke(); g.fillText(fmtD(d), X(d) + 8, b + 34); }
  g.beginPath(); L.h.forEach((v, i) => i ? g.lineTo(X(L.times[i]), Y(v)) : g.moveTo(X(L.times[i]), Y(v)));
  g.lineTo(X(L.times[L.times.length - 1]), b); g.lineTo(X(L.times[0]), b); g.closePath(); g.fillStyle = "rgba(21,79,159,.10)"; g.fill();
  g.beginPath(); L.h.forEach((v, i) => i ? g.lineTo(X(L.times[i]), Y(v)) : g.moveTo(X(L.times[i]), Y(v))); g.strokeStyle = sea; g.lineWidth = 4; g.stroke();
  g.font = "700 20px Manrope, Arial, sans-serif"; g.textAlign = "center";
  const lab = L.days <= 7;
  for (const [tt, k, z] of L.hl) { const x = X(tt), y = Y(z), up = k === "High"; g.fillStyle = up ? hot : sea; g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill();
    if (lab) { g.fillStyle = ink; g.fillText(`${fmtT(tt)}  ${fmtH(z)}`, x, up ? y - 18 : y + 34); } }
  g.textAlign = "left"; g.fillStyle = sub; g.font = "500 20px Manrope, Arial, sans-serif";
  g.fillText("dhiyavaru. tides from a whole-Maldives Thetis model, checked against the Malé, Gan and Hanimaadhoo tide gauges. Not for navigation.", 70, Hd - 64);
  g.fillText("Shuaib Rasheed · zubba02.github.io/dhiyavaru-web", 70, Hd - 32);
  return c;
}
for (const b of document.querySelectorAll("[data-datum]")) b.onclick = () => { state.datum = b.dataset.datum; document.querySelectorAll("[data-datum]").forEach(x => x.setAttribute("aria-pressed", x === b)); updateLocation(); updateNow(); };

// ------------------------------------------------------------------ particles (drift + plume share the stepper)
const randn = () => { let a = 0, b = 0; while (!a) a = Math.random(); while (!b) b = Math.random(); return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b); };
function stepParts(parts, dt, cfg) {
  const wu = -cfg.wind * Math.sin(cfg.windFrom * D2R) * cfg.windage, wv = -cfg.wind * Math.cos(cfg.windFrom * D2R) * cfg.windage;
  const bu = cfg.bg * Math.sin(cfg.bgTo * D2R), bv = cfg.bg * Math.cos(cfg.bgTo * D2R), sig = Math.sqrt(2 * cfg.K * dt);
  for (const p of parts) {
    if (p.stuck) continue;
    const uv = uvAt(p.lo, p.la); if (!uv) { p.stuck = true; continue; }
    // midpoint step
    const mx = 111320 * Math.cos(p.la * D2R), my = 110540;
    const u1 = uv[0] + wu + bu, v1 = uv[1] + wv + bv;
    const ml = p.lo + u1 * dt / 2 / mx, mla = p.la + v1 * dt / 2 / my;
    const uv2 = uvAt(ml, mla) || uv;
    const nlo = p.lo + ((uv2[0] + wu + bu) * dt + sig * randn()) / mx, nla = p.la + ((uv2[1] + wv + bv) * dt + sig * randn()) / my;
    if (!isWet(nlo, nla)) { p.stuck = true; continue; }     // reached a reef flat, shore or island: it stays there
    p.lo = nlo; p.la = nla;
    if (p.trail) { p.trail.push([nlo, nla]); if (p.trail.length > 120) p.trail.shift(); }
  }
}
function trkCfg() { return { wind: +$("trkW").value || 0, windFrom: +$("trkWd").value || 0, windage: (+$("trkObj").value || 0) / 100, bg: +$("trkB").value || 0, bgTo: +$("trkBd").value || 0, K: +$("trkK").value || 0 }; }
function plmCfg() { return { wind: +$("plmW").value || 0, windFrom: +$("plmWd").value || 0, windage: 0.02, bg: 0, bgTo: 0, K: +$("plmK").value || 0 }; }
const jobs = { trk: null, plm: null };   // drift and plume run independently
function waterNear(at) {           // the point itself if wet, else the nearest wet cell centre
  if (isWet(at.lon, at.lat)) return at;
  const pc = pointCons(at.lon, at.lat); if (!pc) return null;
  const k = pc.g.lin[pc.cell];
  return { lon: pc.g.lon0 + (k % pc.g.nx) * pc.g.d, lat: pc.g.lat0 + Math.floor(k / pc.g.nx) * pc.g.d };
}
function mapIntoView() {
  const r = $("mapwrap").getBoundingClientRect();
  const bar = $("flowNav") ? $("flowNav").getBoundingClientRect().bottom : 0;
  if (r.top < bar - 40 || r.top > innerHeight * 0.3) $("mapwrap").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}
function showPoint(at) {           // bring a release point into view, zoomed in enough to see the spread
  const x = px(at.lon), y = py(at.lat);
  if (view.k < 700 || x < 40 || x > W - 40 || y < 40 || y > H - 120) { view.lon = at.lon; view.lat = at.lat; view.k = Math.max(view.k, 900); }
}
function startTrk() {
  const at = waterNear(state.relTrk || state.sel); if (!at) { $("trkAt").textContent = "No water near this point: pick one in the sea or a lagoon"; return; }
  showPoint(at); mapIntoView();
  const N = Math.max(1, Math.min(3000, +$("trkN").value || 100)), R = +$("trkR").value || 0;
  sim.parts = []; sim.trkAt = at; sim.cpath = [[at.lon, at.lat]];
  state.pick = null; $("hint").style.display = "none";
  view.lon = at.lon; view.lat = at.lat; view.k = Math.max(view.k, 2200);
  for (let i = 0; i < N; i++) { const r = R * Math.sqrt(Math.random()), a = Math.random() * 6.283; const lo = at.lon + r * Math.cos(a) / (111320 * Math.cos(at.lat * D2R)), la = at.lat + r * Math.sin(a) / 110540; if (isWet(lo, la)) sim.parts.push({ lo, la, lo0: lo, la0: la, trail: [[lo, la]], stuck: false }); }
  jobs.trk = { t0: state.t, end: state.t + (+$("trkH").value || 24) * HOUR, at }; stats("trk");
  setPlaying(true);
}
function startPlm() {
  const at = waterNear(state.relPlm || state.sel); if (!at) { $("plmAt").textContent = "No water near this point: pick one in the sea or a lagoon"; return; }
  showPoint(at); mapIntoView();
  sim.plume = { parts: [], at, rate: +$("plmRate").value || 200, relEnd: state.t + (+$("plmRel").value || 12) * HOUR, decay: (+$("plmDecay").value || 0) / 100, released: 0 };
  jobs.plm = { t0: state.t, end: state.t + (+$("plmH").value || 36) * HOUR, at }; stats("plm");
  setPlaying(true);
}
function stats(kind) {
  const job = jobs[kind], last = kind === "trk" ? sim.trkLast : sim.plmLast;
  const left = job ? Math.max(0, (job.end - state.t) / HOUR) : 0, el = job ? (state.t - job.t0) / HOUR : 0;
  if (kind === "trk") $("trkLive").textContent = job ? `Running: ${sim.parts.length} particles, ${el.toFixed(0)} h done, ${left.toFixed(0)} h to go (watch the map)` : sim.parts.length ? `Finished: ${sim.parts.length} particles still shown on the map. Press Release to run again, or Clear.` : "";
  if (kind === "plm") $("plmLive").textContent = job ? `Running: ${el.toFixed(0)} h done, ${left.toFixed(0)} h to go (watch the map)` : sim.plume ? "Finished: the plume is still shown on the map." : "";
  if (kind === "trk") {
    const ps = sim.parts; if (!ps.length) { $("trkLive").textContent = "No particles could be placed in water here; pick another point"; return; }
    const live = ps.filter(p => !p.stuck); const cl = live.reduce((a, p) => [a[0] + p.lo, a[1] + p.la], [0, 0]).map(v => v / Math.max(1, live.length));
    const at = sim.trkAt || state.relTrk || state.sel; const dkm = live.length ? Math.hypot((cl[0] - at.lon) * COS, cl[1] - at.lat) * 111 : 0;
    const spread = live.length ? Math.sqrt(live.reduce((a, p) => a + ((p.lo - cl[0]) * COS * 111) ** 2 + ((p.la - cl[1]) * 111) ** 2, 0) / live.length) : 0;
    $("trkStats").innerHTML = [[dkm.toFixed(1) + " km", "centre moved"], [spread.toFixed(1) + " km", "spread (rms)"], [Math.round(100 * (ps.length - live.length) / ps.length) + " %", "on reefs or shore"]].map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join("");
  } else if (sim.plume) {
    const ps = sim.plume.parts, at = sim.plume.at; let far = 0; for (const p of ps) far = Math.max(far, Math.hypot((p.lo - at.lon) * COS, p.la - at.lat) * 111);
    $("plmStats").innerHTML = [[ps.length.toLocaleString(), "parcels in water"], [far.toFixed(1) + " km", "furthest reach"], [Math.max(0, (jobs.plm ? jobs.plm.end - state.t : 0) / HOUR).toFixed(0) + " h", "still to run"]].map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join("");
  }
}

// ------------------------------------------------------------------ clock & animation
let playing = false, lastF = 0;
function setPlaying(on) { const was = playing; playing = on; $("play").setAttribute("aria-label", on ? "Pause" : "Play"); $("play").innerHTML = on ? '<svg viewBox="0 0 16 16"><path d="M4 2.5h3v11H4zM9 2.5h3v11H9z"/></svg>' : '<svg viewBox="0 0 16 16"><path d="M4 2.5v11l9-5.5z"/></svg>'; if (on && !was) { lastF = performance.now(); requestAnimationFrame(tick); } }
function tick(now) {
  if (!playing) return;
  const dtReal = Math.min(0.1, (now - lastF) / 1000); lastF = now;
  const adv = dtReal * (+$("speed").value) * HOUR;                  // model ms to advance
  const sub = Math.max(1, Math.ceil(adv / (300e3)));               // <= 5-min particle steps
  const dt = adv / sub / 1000;
  for (let s = 0; s < sub; s++) {
    state.t += adv / sub; fieldT = null; computeFields(state.t);
    if (jobs.trk && state.t <= jobs.trk.end) stepParts(sim.parts, dt, trkCfg());
    if (jobs.plm && state.t <= jobs.plm.end && sim.plume) {
      const P = sim.plume;
      if (state.t <= P.relEnd) { P.released += P.rate * dt / 3600; while (P.released >= 1) { P.released--; P.parts.push({ lo: P.at.lon, la: P.at.lat, stuck: false }); } }
      stepParts(P.parts, dt, plmCfg());
      const keep = Math.exp(-P.decay * dt / 3600);
      P.parts = P.parts.filter(p => !p.stuck && Math.random() < keep);
    }
  }
  if (jobs.trk && sim.parts.length) {
    const live = sim.parts.filter(p => !p.stuck);
    if (live.length) {
      const c = [live.reduce((a, p) => a + p.lo, 0) / live.length, live.reduce((a, p) => a + p.la, 0) / live.length];
      const l = sim.cpath[sim.cpath.length - 1]; if (Math.hypot((c[0] - l[0]) * COS, c[1] - l[1]) * 111e3 > 50) sim.cpath.push(c);
      const x = px(c[0]), y = py(c[1]); if (x < W * 0.15 || x > W * 0.85 || y < H * 0.15 || y > H * 0.7) { view.lon = c[0]; view.lat = c[1]; }   // follow the cloud
    }
  }
  for (const k of ["trk", "plm"]) if (jobs[k]) { if (state.t >= jobs[k].end) { jobs[k] = null; if (!jobs.trk && !jobs.plm) setPlaying(false); } stats(k); }
  syncWhen(); draw();
  if (playing) requestAnimationFrame(tick);
}
function syncWhen() { const d = new Date(state.t + MVT); $("when").value = d.toISOString().slice(0, 16); }
$("play").onclick = () => setPlaying(!playing);
$("when").addEventListener("change", e => { const t = Date.parse(e.target.value + ":00Z"); if (!isNaN(t)) { state.t = t - MVT; draw(); updateLocation(); } });
$("now").onclick = () => { state.t = Math.round(Date.now() / 600e3) * 600e3; syncWhen(); draw(); updateLocation(); };
$("layer").onchange = e => setLayer(e.target.value);
$("trkRun").onclick = () => startTrk();
$("trkClear").onclick = () => { sim.parts = []; sim.cpath = null; jobs.trk = null; $("trkStats").innerHTML = ""; $("trkLive").textContent = ""; draw(); };
$("plmRun").onclick = () => startPlm();
$("plmClear").onclick = () => { sim.plume = null; jobs.plm = null; $("plmStats").innerHTML = ""; $("plmLive").textContent = ""; draw(); };
for (const [b, w, lab] of [["trkPick", "trk", "trkAt"], ["plmPick", "plm", "plmAt"]]) $(b).onclick = () => { mapIntoView(); state.pick = w; $("hint").style.display = "block"; $("hint").textContent = w === "trk" ? "Click the map to set the release point" : "Click the map to set the plume source"; };

// ------------------------------------------------------------------ tabs
for (const b of document.querySelectorAll(".tabs button")) b.onclick = () => {
  for (const x of document.querySelectorAll(".tabs button")) x.setAttribute("aria-selected", x === b);
  for (const p of document.querySelectorAll(".pane")) p.hidden = p.id !== "p-" + b.dataset.t;
  if (b.dataset.t === "loc") updateLocation();
  if (b.dataset.t === "trk") stats("trk");
  if (b.dataset.t === "plm") stats("plm");
  if (b.dataset.t === "val") gaugeCharts();
};

// ------------------------------------------------------------------ validation
let gSel = 0, obs = null;
const V = i => DATA.validation && DATA.validation.find(v => v.name === DATA.gauges[i][0]);
function vtable(i) {            // gauge vs model harmonic constants (validate_gauges.py, UHSLC)
  const v = V(i); if (!v) return "";
  const r = v.rows.map(x => `<tr><td>${x.c}</td><td>${(x.Ag * 100).toFixed(1)}</td><td>${(x.Am * 100).toFixed(1)}</td><td>${x.dg > 0 ? "+" : ""}${x.dg.toFixed(1)}°</td></tr>`).join("");
  return `<div class="tblw" style="margin-top:10px"><table class="tbl"><thead><tr><th>Tide</th><th>Gauge cm</th><th>Model cm</th><th>Phase diff</th></tr></thead><tbody>${r}</tbody></table></div>
    <p class="note" style="margin-top:8px">UHSLC ${v.uhslc}, year ${v.year}. Combined difference ${v.rss_cm.toFixed(1)} cm. Over 30 days the model is within ${v.rms_model_cm.toFixed(1)} cm RMS of the gauge, against ${v.rms_gaugefit_cm.toFixed(1)} cm for the gauge's own tidal fit (the rest is weather and surges).</p>`;
}
function gaugeTide(i, times) {     // the gauge's own tide, from its UHSLC harmonic constants (+ the same P1/K2 inference as the model)
  const v = V(i); if (!v) return null;
  const R = v.rows.slice(), add = (c, src, r) => { const s = R.find(x => x.c === src); if (s && !R.some(x => x.c === c)) R.push({ c, Ag: s.Ag * r, gg: s.gg }); };
  add("K2", "S2", 0.272); add("P1", "K1", 0.331);
  return TC.series(R.map(x => x.c), R.map(x => x.Ag), R.map(x => x.gg), times);
}
function gaugeCharts() {             // model and gauge, a whole spring-neap cycle and a 3-day close-up, at all three gauges
  const box = $("gcharts"); if (!box || !DATA.validation) return;
  if (!gaugeCharts.tiles) { gaugeCharts.tiles = true; Promise.all(DATA.gauges.map(([, lo, la]) => tilesFor(lo, la))).then(() => { if (!$("p-val").hidden) gaugeCharts(); }); }
  const d = new Date(state.t + MVT); d.setUTCHours(0, 0, 0, 0); const t0 = d.getTime() - MVT - 7 * 86400e3;
  const T30 = Array.from({ length: 30 * 24 + 1 }, (_, i) => t0 + i * HOUR), T3 = Array.from({ length: 3 * 72 + 1 }, (_, i) => d.getTime() - MVT + i * 1200e3);
  if (!box.children.length) box.innerHTML = DATA.gauges.map(([n], i) => { const v = V(i); if (!v) return ""; const m2 = v.rows.find(x => x.c === "M2");
    const mins = Math.round(m2.dg / 28.984 * 60);
    return `<div class="gc"><div class="gh"><b>${esc(n)}</b><span>UHSLC ${v.uhslc} · ${v.year}</span></div>
      <div class="badges"><div><b>${Math.round(Math.abs(m2.Am / m2.Ag - 1) * 100)}%</b><span>main tide height difference</span></div><div><b>${Math.abs(mins)} min</b><span>${mins > 0 ? "later" : mins < 0 ? "earlier" : "difference"} in timing</span></div><div><b>${v.rss_cm.toFixed(1)} cm</b><span>all tides combined</span></div></div>
      <div class="chart"><svg id="gc30_${i}" role="img" aria-label="Model and gauge over 30 days at ${esc(n)}"></svg></div>
      <div class="chart" style="margin-top:8px"><svg id="gc3_${i}" class="short3" role="img" aria-label="Model and gauge over 3 days at ${esc(n)}"></svg></div>
      <p class="note" id="gcr_${i}"></p>
      <details><summary>Tide by tide</summary>${vtable(i)}</details></div>`; }).join("");
  DATA.gauges.forEach(([n, lo, la], i) => {
    const pc = pointCons(lo, la); if (!pc || !$("gc30_" + i)) return;
    const O = DATA.obs && DATA.obs.find(o => o.name === n);
    const dm = a => { let s = 0, k = 0; for (const v of a) if (v != null && isFinite(v)) { s += v; k++; } const m = k ? s / k : 0; return Array.from(a, v => v == null ? NaN : v - m); };
    if (O) {          // real hourly readings from the gauge, with the model for the same hours (both relative to their monthly mean)
      const t0 = Date.parse(O.t0), TO = O.z.map((_, k) => t0 + k * O.dt_h * HOUR), T3o = TO.slice(9 * 24, 12 * 24 + 1);
      const mo = dm(levelAt(pc, TO, la)), ob = dm(O.z);
      chart($("gc30_" + i), TO, [[ob, "var(--ink3)"], [mo, "var(--coral)"]], [], "Gauge readings Nov 2024 (grey), model (orange)");
      chart($("gc3_" + i), T3o, [[ob.slice(9 * 24, 12 * 24 + 1), "var(--ink3)"], [mo.slice(9 * 24, 12 * 24 + 1), "var(--coral)"]], [], "Close up: 10 to 12 November 2024");
      let se = 0, k = 0; for (let q = 0; q < ob.length; q++) if (isFinite(ob[q])) { se += (ob[q] - mo[q]) ** 2; k++; }
      const rm = $("gcr_" + i); if (rm) rm.textContent = `Over November 2024 the model is within ${(Math.sqrt(se / k) * 100).toFixed(1)} cm (RMS) of the readings, which include weather and surges the tide model leaves out.`;
    } else {
      const g30 = gaugeTide(i, T30), m30 = TC.series(pc.cons, pc.ea, pc.ep, T30), g3 = gaugeTide(i, T3), m3 = TC.series(pc.cons, pc.ea, pc.ep, T3);
      chart($("gc30_" + i), T30, [[g30, "var(--ink3)"], [m30, "var(--coral)"]], [], "30 days: gauge grey, model orange (m)");
      chart($("gc3_" + i), T3, [[g3, "var(--ink3)"], [m3, "var(--coral)"]], [], "The next 3 days, close up");
    }
  });
}
function gaugeCons(i) { const [, lo, la] = DATA.gauges[i]; return pointCons(lo, la); }
function renderGauges() {
  $("gauges").innerHTML = DATA.gauges.map(([n, lo, la], i) => {
    const pc = gaugeCons(i), m2 = pc ? pc.ea[pc.cons.indexOf("M2")] : 0;
    return `<div class="gcard${i === gSel ? " on" : ""}"><div class="gh"><b>${esc(n)}</b><span>model M2 ${(m2 * 100).toFixed(0)} cm</span></div>
      <div class="acts"><button class="btn${i === gSel ? " primary" : ""}" data-g="${i}" data-a="pick">${i === gSel ? "Selected" : "Select"}</button>
      <label class="btn file">Load gauge CSV<input type="file" accept=".csv,.txt" data-g="${i}" data-a="file" class="vh"></label>
      </div></div>`;
  }).join("");
}
$("gauges").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; gSel = +b.dataset.g; if (b.dataset.a === "sample") sampleObs(); renderGauges(); compare(); });
$("gauges").addEventListener("change", async e => {
  const f = e.target.files && e.target.files[0]; if (!f) return; gSel = +e.target.dataset.g;
  const txt = await f.text(), rows = [];
  if (/^\s*\d{4},\s*\d{1,2},\s*\d{1,2},\s*\d{1,2},\s*-?\d+/.test(txt)) {          // UHSLC hourly CSV: year, month, day, hour, mm
    for (const line of txt.split(/\r?\n/)) { const c = line.split(",").map(Number); if (c.length < 5 || c[4] < -30000) continue; rows.push([Date.UTC(c[0], c[1] - 1, c[2], c[3]), c[4] / 1000]); }
    const last = rows.length ? rows[rows.length - 1][0] : 0; const keep = rows.filter(r => r[0] > last - 30 * 86400e3);
    obs = { name: f.name + " (last 30 days)", rows: keep, sample: false }; renderGauges(); compare(); return;
  }
  for (const line of txt.split(/\r?\n/)) { const c = line.split(/[,;\t]/); if (c.length < 2) continue; const t = Date.parse(c[0].trim().replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(c[0].trim()) ? "" : "Z")), z = parseFloat(c[1]); if (!isNaN(t) && isFinite(z) && Math.abs(z) < 20) rows.push([t, z]); }
  obs = { name: f.name, rows, sample: false }; renderGauges(); compare();
});
function sampleObs() {
  const v = V(gSel);
  if (v) {            // the gauge's own tide, rebuilt from its UHSLC harmonic constants
    const t0 = Math.floor(state.t / HOUR) * HOUR - 15 * 86400e3, times = Array.from({ length: 30 * 24 }, (_, i) => t0 + i * HOUR);
    const R = v.rows.slice(), add = (c, src, r) => { const s = R.find(x => x.c === src); if (s && !R.some(x => x.c === c)) R.push({ c, Ag: s.Ag * r, gg: s.gg }); };
    add("K2", "S2", 0.272); add("P1", "K1", 0.331);       // same inference as the model, so the two are compared like for like
    const h = TC.series(R.map(x => x.c), R.map(x => x.Ag), R.map(x => x.gg), times);
    obs = { name: `tide from gauge constants (UHSLC ${v.uhslc}, ${v.year})`, rows: times.map((t, i) => [t, h[i]]), sample: false }; return;
  }
  const pc = gaugeCons(gSel), t0 = Math.floor(state.t / HOUR) * HOUR - 15 * 86400e3, times = Array.from({ length: 30 * 24 }, (_, i) => t0 + i * HOUR);
  const amp = pc.ea.map(a => a * 1.04), pha = pc.ep.map(g => g + 3);
  const h = TC.series(pc.cons, amp, pha, times);
  obs = { name: "sample", rows: times.map((t, i) => [t, h[i] + 0.03 * randn() + 1.2]), sample: true };
}
function compare() {
  if (!obs || !obs.rows.length) { chart($("chVal"), [state.t, state.t + 1], [[[0, 0], "var(--sea2)"]], [], "Model vs gauge"); return; }
  const pc = gaugeCons(gSel), times = obs.rows.map(r => r[0]);
  const m = TC.series(pc.cons, pc.ea, pc.ep, times);
  const o = obs.rows.map(r => r[1]), om = o.reduce((a, b) => a + b) / o.length, oo = o.map(v => v - om);
  const n = o.length, mm = m.reduce((a, b) => a + b) / n, md = Array.from(m, v => v - mm);
  const rmse = Math.sqrt(oo.reduce((a, v, i) => a + (v - md[i]) ** 2, 0) / n);
  const sd = a => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / n), r = oo.reduce((a, v, i) => a + v * md[i], 0) / n / (sd(oo) * sd(md));
  // timing: best lag of the model within +-3 h (10-minute steps)
  let best = 0, bv = -Infinity;
  for (let L = -18; L <= 18; L++) { const ml = TC.series(pc.cons, pc.ea, pc.ep, times.map(t => t + L * 600e3)); let s = 0; for (let i = 0; i < n; i++) s += oo[i] * (ml[i] - mm); if (s > bv) { bv = s; best = L; } }
  const show = Math.min(n, 7 * 24), tt = times.slice(0, show);
  chart($("chVal"), tt, [[oo.slice(0, show), "var(--mute)"], [md.slice(0, show), "var(--coral)"]], [], "Gauge (grey) and model (coral), first 7 days");
  $("valNote").innerHTML = `${esc(DATA.gauges[gSel][0])}${obs.sample ? " · <b>sample observations</b>, not real gauge data" : " · " + esc(obs.name)}: ${n} values. RMS error <b>${(rmse * 100).toFixed(1)} cm</b>, correlation <b>${r.toFixed(3)}</b>, model timing ${best === 0 ? "matches" : (best > 0 ? "late" : "early") + " by " + Math.abs(best * 10) + " min"}, amplitude ratio <b>${(sd(md) / sd(oo)).toFixed(2)}</b>.`;
}

// ------------------------------------------------------------------ embedding / links (atholhu)
function sendSummary(hl, maxR) {
  if (window.parent === window || !state.sel) return;
  const nh = hl.find(e => e[0] > state.t && e[1] === "High"), nl = hl.find(e => e[0] > state.t && e[1] === "Low");
  try { window.parent.postMessage({ type: "tide-summary", name: state.sel.name, lat: state.sel.lat, lon: state.sel.lon, nextHigh: nh && { time: nh[0], height: +nh[2].toFixed(2) }, nextLow: nl && { time: nl[0], height: +nl[2].toFixed(2) }, rangeToday: +maxR.toFixed(2) }, "*"); } catch (e) { }
}
window.addEventListener("message", e => { const d = e.data; if (d && d.type === "tide-select" && isFinite(d.lat) && isFinite(d.lon)) { select(+d.lon, +d.lat, d.name ? String(d.name) : null); view.lon = +d.lon; view.lat = +d.lat; view.k = Math.max(view.k, 900); draw(); } });
window.TideExplorer = { select: (lat, lon, name) => select(lon, lat, name) };
window.DHV = { view, sim, state, onLand, draw };   // handy for debugging in the console
$("copyApi").onclick = async () => { try { await navigator.clipboard.writeText($("api").textContent); $("copyApi").textContent = "Copied"; } catch { $("copyApi").textContent = "Copy failed"; } };

// ------------------------------------------------------------------ theme switch (same key as Raalhu, so both sites match)
$("themeBtn").addEventListener("click", () => { const r = document.documentElement; r.dataset.theme = r.dataset.theme === "light" ? "dark" : "light"; try { localStorage.setItem("raalhu-theme", r.dataset.theme); } catch (e) { } const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = r.dataset.theme === "light" ? "#f4f8fd" : "#060e1e"; });
// header menu (phones), nav and footer links that open a panel tab
$("flmenu").onclick = () => { const o = $("flowLinks").classList.toggle("open"); $("flmenu").setAttribute("aria-expanded", o); };
function openTab(t) {
  const b = document.querySelector(`.tabs button[data-t="${t}"]`); if (b) b.click();
  for (const a of document.querySelectorAll("#flowLinks [data-go]")) a.toggleAttribute("aria-current", a.dataset.go === t);
  $("flowLinks").classList.remove("open");
  document.querySelector(".ws").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}
for (const a of document.querySelectorAll("[data-go]")) a.addEventListener("click", e => { e.preventDefault(); openTab(a.dataset.go); });
for (const a of document.querySelectorAll("[data-about]")) a.addEventListener("click", e => { e.preventDefault(); $("aboutBtn").click(); });
// map layer: the toolbar switch and the map pill stay in step
function setLayer(v) { state.layer = v; $("layer").value = v; for (const b of document.querySelectorAll(".seg [data-layer]")) b.setAttribute("aria-pressed", b.dataset.layer === v); drawScale(); draw(); }
for (const b of document.querySelectorAll(".seg [data-layer]")) b.onclick = () => setLayer(b.dataset.layer);
// time steps
function setTime(t) { state.t = t; syncWhen(); draw(); updateLocation(); }
$("stepB").onclick = () => setTime(state.t - HOUR); $("stepF").onclick = () => setTime(state.t + HOUR);
$("tlB").onclick = () => setTime(state.t - 3 * HOUR); $("tlF").onclick = () => setTime(state.t + 3 * HOUR);
$("tlSvg").addEventListener("click", e => { const r = $("tlSvg").getBoundingClientRect(), w0 = tlWindow(); setTime(Math.round((w0 + (e.clientX - r.left) / r.width * 2 * 86400e3) / 600e3) * 600e3); });
$("copyLink").onclick = async () => { const s = state.sel; if (!s) return; const u = location.href.split("?")[0] + `?lat=${s.lat.toFixed(4)}&lon=${s.lon.toFixed(4)}&island=${encodeURIComponent(s.name)}`; try { await navigator.clipboard.writeText(u); $("copyLink").textContent = "Link copied"; } catch { $("copyLink").textContent = "Copy failed"; } setTimeout(() => $("copyLink").textContent = "Copy link to this point", 1500); };
// about box
$("aboutBtn").onclick = () => { $("about").hidden = false; $("about").querySelector(".x").focus(); };
$("about").addEventListener("click", e => { if (e.target === $("about") || e.target.closest(".x")) $("about").hidden = true; });
addEventListener("keydown", e => { if (e.key === "Escape") $("about").hidden = true; });
window.ATHOLHU_onDeepLink = () => { };      // this page reads ?lat=&lon=&island= itself

// ------------------------------------------------------------------ start
if (!DATA.placeholder) {
  const worst = Math.max(...(DATA.validation || []).map(v => v.rss_cm));   // largest combined difference of the three gauges, cm
  const n = $("note");
  n.innerHTML = 'Thetis model of the whole Maldives. <a href="#gauges" data-go="val">Checked against all three Maldives tide gauges: within ' + (isFinite(worst) ? worst.toFixed(1) : '2.5') + '&nbsp;cm.</a>';
  n.querySelector("a").addEventListener("click", e => { e.preventDefault(); openTab("val"); });
}
state.t = Math.round(Date.now() / 600e3) * 600e3;
const today = new Date(state.t + MVT).toISOString().slice(0, 10);
$("start").value = today;
syncWhen(); drawScale(); renderGauges(); resize();
const q = new URLSearchParams(location.search);
if (q.has("lat") && q.has("lon")) {
  if (q.has("days")) $("days").value = q.get("days");
  select(+q.get("lon"), +q.get("lat"), q.get("island") || q.get("name"));
  view.lon = +q.get("lon"); view.lat = +q.get("lat"); view.k = 900; draw();
} else {
  fitBox(72.4, 74.0, -0.9, 7.2);
  const m = DATA.places[0]; select(m[1], m[2], m[0]);
}
compare();
if (["trk", "plm", "val"].includes(q.get("tab"))) { const b = document.querySelector(`.tabs button[data-t="${q.get("tab")}"]`); if (b) b.click(); for (const a of document.querySelectorAll("#flowLinks [data-go]")) a.toggleAttribute("aria-current", a.dataset.go === q.get("tab")); }
}
