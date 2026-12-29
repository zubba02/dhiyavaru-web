/* tides. lookup for other atholhu. tools: tide now, next high and low, today's range at any point.
   Load tide_data.js and tidecore.js first, then this file. Then:
     TIDES.at(lat, lon [, timeMs])  ->  {level, rising, current, towards, nextHigh:{time,height}, nextLow:{...}, range, nextSlack:{time,speed}, nextPeak:{time,speed,towards}, peakToday, depth} or null
   Times are epoch milliseconds; heights in metres relative to mean sea level; current in m/s. */
(() => {
const DATA = window.TIDE_DATA, TC = window.TideCore;
const D2R = Math.PI / 180, MVT = 5 * 3600e3, HOUR = 3600e3;
const pad = n => String(n).padStart(2, "0");
const fmtT = ms => { const d = new Date(ms + MVT); return pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()); };
const fmtD = ms => { const d = new Date(ms + MVT); return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }); };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const compass = d => ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(((d % 360) + 360) % 360 / 45) % 8];

// ------------------------------------------------------------------ decode grids
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const grids = DATA.grids.map(g => {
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
});
const fine = grids.slice(1), coarse = grids[0];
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
function isWet(lo, la) { const g = bestGrid(lo, la); return cellOf(g, lo, la) >= 0; }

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
  function at(lat, lon, t) {
    t = t == null ? Date.now() : t;
    const pc = pointCons(lon, lat); if (!pc) return null;
    const times = Array.from({ length: 2 * 144 + 1 }, (_, i) => t + (i - 1) * 600e3);   // 10-min steps over 48 h
    const h = TC.series(pc.cons, pc.ea, pc.ep, times).map((x, i) => x + (TC.seasonal ? TC.seasonal(times[i], lat, DATA.seasonal) : 0)), U = TC.series(pc.cons, pc.ua, pc.up, times), V = TC.series(pc.cons, pc.va, pc.vp, times), u = U[1], v = V[1];
    const sp = U.map((x, i) => Math.hypot(x, V[i])), slack = [], peak = [];
    for (let i = 2; i < sp.length - 1; i++) { if (sp[i] < sp[i - 1] && sp[i] <= sp[i + 1]) slack.push({ time: times[i], speed: sp[i] }); if (sp[i] > sp[i - 1] && sp[i] >= sp[i + 1] && sp[i] > 0.05) peak.push({ time: times[i], speed: sp[i], towards: (Math.atan2(U[i], V[i]) / D2R + 360) % 360 }); }
    const ev = []; for (let i = 1; i < h.length - 1; i++) { if (h[i] > h[i - 1] && h[i] >= h[i + 1]) ev.push([times[i], 1, h[i]]); if (h[i] < h[i - 1] && h[i] <= h[i + 1]) ev.push([times[i], 0, h[i]]); }
    const fut = ev.filter(e => e[0] > t), H = fut.find(e => e[1]), L = fut.find(e => !e[1]);
    const day = ev.filter(e => e[0] < t + 86400e3), rng = day.slice(1).reduce((m, e, i) => Math.max(m, Math.abs(e[2] - day[i][2])), 0);
    return { level: h[1], rising: h[2] > h[0], current: Math.hypot(u, v), towards: (Math.atan2(u, v) / D2R + 360) % 360,
      nextHigh: H && { time: H[0], height: H[2] }, nextLow: L && { time: L[0], height: L[2] }, range: rng, depth: pc.depth, nextSlack: slack[0] || null, nextPeak: peak[0] || null, peakToday: Math.max(0, ...sp.slice(0, 145)),
      series: { times: times.filter((_, i) => i % 3 === 1), level: Array.from(h).filter((_, i) => i % 3 === 1) }, placeholder: !!DATA.placeholder };
  }
  // spring tides: the peak of each fortnight's highest daily tide over the next `days`, refined to 10 min.
  // top = among the highest few of the year (worth knowing about; not a warning).
  function springs(lat, lon, days = 365, t0 = Date.now()) {
    const pc = pointCons(lon, lat); if (!pc) return null;
    const lev = ts => TC.series(pc.cons, pc.ea, pc.ep, ts).map((x, i) => x + (TC.seasonal ? TC.seasonal(ts[i], lat, DATA.seasonal) : 0));
    const ts = Array.from({ length: days * 24 + 1 }, (_, i) => t0 + i * HOUR), h = lev(ts), day = [];
    for (let i = 0; i < ts.length; i++) { const d = Math.floor((ts[i] + MVT) / 864e5); const L = day[day.length - 1];
      if (!L || L.d !== d) day.push({ d, t: ts[i], h: h[i] }); else if (h[i] > L.h) { L.t = ts[i]; L.h = h[i]; } }
    const out = [];
    for (let i = 0; i < day.length; i++) { let pk = true; for (let j = Math.max(0, i - 4); j <= Math.min(day.length - 1, i + 4); j++) if (day[j].h > day[i].h || (day[j].h === day[i].h && j < i)) pk = false;
      if (pk && i > 0 && i < day.length - 1) { const fs = Array.from({ length: 13 }, (_, k) => day[i].t + (k - 6) * 600e3), fh = lev(fs); let b = 0; fh.forEach((v, k) => { if (v > fh[b]) b = k; }); out.push({ time: fs[b], height: fh[b] }); } }
    const cut = out.map(o => o.height).sort((a, b) => b - a)[Math.min(4, out.length - 1)] ?? Infinity;
    out.forEach(o => { o.top = o.height >= cut; });
    return out;
  }
  window.TIDES = { at, fmtT, springs };
})();
