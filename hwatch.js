/* High water watch: when does high tide meet the biggest waves?
   Shared by dhiyavaru (tides) and raalhu (waves). Tides from dhiyavaru's tide_data.js, waves from raalhu.
   HWatch.render(el, {name, lat, lon, times?, hs?, ow?, base?})
     times/hs: a wave series to use (raalhu passes the picked point's own). Without them the nearest raalhu
     national forecast point is loaded from base + '/raalhu-web/'.
   Indicative screening only, not a warning. Research Development Office, The Maldives National University. */
(function () {
  const MV = 5 * 3600e3, pad = n => String(n).padStart(2, '0');
  const hm = ms => { const d = new Date(ms + MV); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()); };
  const dayOf = ms => {
    const d = new Date(ms + MV), n = new Date(Date.now() + MV);
    const dd = Math.round((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate())) / 864e5);
    return dd === 0 ? 'today' : dd === 1 ? 'tomorrow' : d.toLocaleDateString('en-GB', {weekday: 'long', timeZone: 'UTC'});
  };
  const sg = x => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(2), f1 = x => x == null || isNaN(x) ? '–' : (+x).toFixed(1);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
  const dist2 = (a, b, c, d) => (a - c) ** 2 + ((b - d) * Math.cos(a * Math.PI / 180)) ** 2;
  const here = (() => { const s = document.currentScript && document.currentScript.src; return s ? s.slice(0, s.lastIndexOf('/') + 1) : ''; })();
  const loadJS = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('load ' + src)); document.head.appendChild(s); });
  let pTides = null, pWaves = null;
  const tides = () => window.TIDES ? Promise.resolve() : pTides || (pTides = (window.TIDE_DATA ? Promise.resolve() : loadJS(here + 'tide_data.js'))
    .then(() => window.TideCore ? 0 : loadJS(here + 'tidecore.js')).then(() => loadJS(here + 'tide_lookup.js')).catch(e => { pTides = null; throw e; }));
  const waves = base => pWaves || (pWaves = (async () => {
    const B = base + '/raalhu-web/data/';
    if (!(window.RAALHU_DATA && window.RAALHU_DATA.index)) await loadJS(B + 'index.js?t=' + Date.now());
    const ds = ((window.RAALHU_DATA.index.atolls || {}).maldives || {}).dates || [], date = ds[ds.length - 1];
    if (!date) throw new Error('no national run');
    await Promise.all([loadJS(`${B}maldives/${date}/meta.js`), loadJS(`${B}maldives/${date}/islands.js`).catch(() => null)]);
    const D = window.RAALHU_DATA; return {meta: D[`maldives/${date}/meta`], isl: D[`maldives/${date}/islands`] || null};
  })().catch(e => { pWaves = null; throw e; }));

  const css = `.hwx{position:relative;margin:16px 0 0;padding:20px 20px 16px;border-radius:20px;color:#fff;background:radial-gradient(90% 120% at 100% 0%,rgba(255,178,122,.22),transparent 60%),linear-gradient(140deg,#060e1e 0%,#0b2a63 60%,#0a465c 100%);font-family:inherit}
.hwx .hb{display:inline-flex;align-items:center;gap:7px;padding:4px 11px 4px 5px;border-radius:999px;background:rgba(255,255,255,.12);font-size:12px;font-weight:700}
.hwx .hb i{font-style:normal;border-radius:999px;padding:2px 8px;font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;color:#061638;background:#ffb27a}
.hwx h3{display:block;font-weight:800;font-size:22px;line-height:1.1;letter-spacing:-.03em;margin:10px 0 6px;color:#fff}.hwx h3 em{font-style:normal;color:#ffb27a;font-size:inherit;float:none;display:inline;font-weight:inherit;letter-spacing:inherit}
.hwx .hl{color:#c9dbf2;font-size:13.5px;line-height:1.45;margin:0}
.hwx .hv{margin-top:12px;padding:11px 14px;border-radius:14px;background:rgba(4,14,36,.5);border:1px solid rgba(255,255,255,.14)}
.hwx .hv b{display:block;font-weight:800;font-size:20px;letter-spacing:-.02em}.hwx .hv span{font-size:12.5px;color:#c9dbf2}
.hwx svg{display:block;width:100%;height:170px;margin-top:12px}
.hwx .hx{display:flex;justify-content:space-between;font-size:11.5px;color:#9fbbdc;margin-top:3px}
.hwx .hk{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:#c9dbf2;margin-top:4px}.hwx .hk i{display:inline-block;width:13px;height:6px;border-radius:3px;margin-right:5px;vertical-align:middle}
.hwx .ha{margin:10px 0 0;font-size:14px;line-height:1.5;color:#fff}.hwx .ha b{color:#fff}
.hwx .hp{margin:6px 0 0;font-size:11px;color:#8fb0d6}
.hwx .tl{fill:none;stroke:#b8fff2;stroke-width:2.6}.hwx .wl{fill:none;stroke:#a6c9ff;stroke-width:2.2}.hwx .wb{fill:rgba(255,178,122,.28)}.hwx .gl{stroke:rgba(255,255,255,.12)}
.hwx .kt{background:#b8fff2}.hwx .kw{background:#a6c9ff}.hwx .kb{background:rgba(255,178,122,.5)}
/* host: blend into the page it sits in (dhiyavaru, raalhu) using that page's own colours */
.hwx.host{background:color-mix(in srgb,var(--raise,#eef3f8) 45%,transparent);border:1px solid var(--line,rgba(127,127,127,.25));color:var(--ink,inherit);padding:14px;border-radius:14px;margin-top:18px}
.hwx.host .hb{background:none;padding:0;color:var(--ink2,inherit);font-weight:700}.hwx.host .hb i{background:var(--accent,var(--sea,#0e7490));color:var(--paper,var(--surface,#fff))}
.hwx.host h3{font-size:16px;margin:8px 0 4px;color:var(--ink,inherit)}.hwx.host h3 em{font-size:12px;font-weight:500;letter-spacing:0;color:var(--ink2,inherit)}
.hwx.host .hl,.hwx.host .hv span,.hwx.host .hk,.hwx.host .hx{color:var(--ink2,inherit)}.hwx.host .hl{font-size:12.5px}
.hwx.host .hv{background:none;border:1px solid var(--line,rgba(127,127,127,.25));padding:9px 12px;border-radius:12px}.hwx.host .hv b{font-size:16px;color:var(--ink,inherit)}
.hwx.host .ha,.hwx.host .ha b{color:var(--ink,inherit);font-size:13px}.hwx.host .hp{color:var(--ink3,var(--ink2,inherit))}
.hwx.host svg{height:140px}
.hwx.host .tl{stroke:var(--accent,var(--sea,#0e7490))}.hwx.host .wl{stroke:var(--ink3,#8aa0b0);stroke-dasharray:5 3}.hwx.host .gl{stroke:var(--line,rgba(127,127,127,.2))}
.hwx.host .wb{fill:color-mix(in srgb,var(--warn,#f59e0b) 22%,transparent)}
.hwx.host .kt{background:var(--accent,var(--sea,#0e7490))}.hwx.host .kw{background:var(--ink3,#8aa0b0)}.hwx.host .kb{background:color-mix(in srgb,var(--warn,#f59e0b) 45%,transparent)}`;
  const addCss = () => { if (document.getElementById('hwxCss')) return; const s = document.createElement('style'); s.id = 'hwxCss'; s.textContent = css; document.head.appendChild(s); };

  const cache = new Map();
  function html(o) {
    const t0 = Date.now(), N = 97, ts = Array.from({length: N}, (_, i) => t0 + i * 1800e3);
    const lev = ts.map(t => window.TIDES.at(o.lat, o.lon, t).level);
    const wt = o.times, hs = o.hs, covered = wt && wt.length > 1 && wt[wt.length - 1] > t0 + 3 * 3600e3;
    const hsAt = t => { if (t <= wt[0]) return hs[0]; for (let k = 1; k < wt.length; k++) if (t <= wt[k]) { const a = hs[k - 1], b = hs[k]; if (a == null || b == null) return a ?? b; return a + (b - a) * (t - wt[k - 1]) / (wt[k] - wt[k - 1]); } return null; };
    const wav = covered ? ts.map(hsAt) : ts.map(() => null), wok = wav.filter(v => v != null);
    const lmin = Math.min(...lev), lmax = Math.max(...lev), wmax = Math.max(0.3, ...wok);
    // watch: top quarter of the tide's range, while waves are within 80% of their 48 h peak and at least 0.8 m
    const watch = lev.map((l, i) => wav[i] != null && l >= lmin + 0.75 * (lmax - lmin) && wav[i] >= Math.max(0.8, 0.8 * wmax));
    const X = i => i / (N - 1) * 900, YL = v => 200 - (v - lmin) / (lmax - lmin || 1) * 170, YW = v => 200 - v / (wmax * 1.1) * 170;
    let g = '';
    for (let i = 0; i < N - 1; i++) if (watch[i]) g += `<rect x="${X(i)}" y="10" width="${X(i + 1) - X(i) + 0.5}" height="190" class="wb"/>`;
    for (let d = 0; d <= 4; d++) { const x = d / 4 * 900; g += `<line x1="${x}" x2="${x}" y1="10" y2="200" class="gl" vector-effect="non-scaling-stroke"/>`; }
    const ax = [0, 1, 2, 3, 4].map(d => `<span>${d === 0 ? 'now' : hm(t0 + d * 12 * 3600e3) + ' ' + dayOf(t0 + d * 12 * 3600e3).slice(0, 3)}</span>`).join('');
    const lastW = wok.length ? ts[wav.map(v => v != null).lastIndexOf(true)] : 0, part = covered && lastW < ts[N - 1] - 3 * 3600e3 ? ` The wave forecast runs to ${hm(lastW)} ${dayOf(lastW)}.` : '';
    const path = (a, Y) => { let s = '', pen = false; a.forEach((v, i) => { if (v == null) { pen = false; return; } s += `${pen ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`; pen = true; }); return s; };
    if (wok.length) { const p = path(wav, YW); g += `<path d="${p}" class="wl" vector-effect="non-scaling-stroke"/>`; }
    g += `<path d="${path(lev, YL)}" class="tl" vector-effect="non-scaling-stroke"/>`;
    let best = -1, pk = 0; lev.forEach((l, i) => { if (watch[i] && (best < 0 || l > lev[best])) best = i; if (l > lev[pk]) pk = i; });
    const n = esc(o.name || 'this spot'); let v, a;
    if (!covered) { v = '<b>No wave forecast</b><span>for the next two days here yet</span>'; a = `The highest tide at ${n} in the next two days is at <b>${hm(ts[pk])}</b> ${dayOf(ts[pk])} (${sg(lev[pk])} m).`; }
    else if (best >= 0) { v = `<b>${hm(ts[best])} ${dayOf(ts[best])}</b><span>high tide with the biggest waves</span>`;
      a = `Around <b>${hm(ts[best])}</b> ${dayOf(ts[best])} at ${n}, the tide is near its high (${sg(lev[best])} m) while waves are about <b>${f1(wav[best])} m</b>. That is when water will reach furthest up the shore in the next two days${o.ow ? `; the raalhu overwash screening here is <b>${o.ow.toLowerCase()}</b>` : ''}.`; }
    else { v = `<b>Nothing stands out</b><span>big waves and high tide don't meet</span>`;
      a = `In the next two days the biggest waves near ${n} (about ${f1(wmax)} m) do not line up with high tide. The highest tide is at <b>${hm(ts[pk])}</b> ${dayOf(ts[pk])} (${sg(lev[pk])} m), with waves of about ${f1(wav[pk])} m then.`; }
    return `<div class="hwx${o.theme === 'dark' ? '' : ' host'}" role="region" aria-label="High water watch"><span class="hb"><i>New</i> waves + tides</span>
<h3>High water watch <em>at ${n}</em></h3><p class="hl">When does high tide meet the biggest waves? Those hours are when the sea reaches furthest up the beach and over the reef flat.${o.where ? ` Waves from the raalhu forecast at ${esc(o.where)}.` : ''}</p>
<div class="hv">${v}</div><svg viewBox="0 0 900 202" preserveAspectRatio="none" aria-hidden="true">${g}</svg><div class="hx">${ax}</div>
<div class="hk"><span><i class="kt"></i>Tide (m)</span><span><i class="kw"></i>Wave height (m)</span><span><i class="kb"></i>High tide with big waves</span></div>
<p class="ha">${a}${part}</p><p class="hp">An indicative screening, not a flood or swell warning. Follow the Maldives Meteorological Service and NDMA for warnings.</p></div>`;
  }
  function draw(id, o) {
    const el = document.getElementById(id); if (!el) return;
    const key = [o.lat.toFixed(4), o.lon.toFixed(4), o.times ? o.times[0] : 'n', o.hs ? o.hs.length : 0, Math.floor(Date.now() / 600e3)].join('|');
    if (!cache.has(key)) { cache.clear(); cache.set(key, html(o)); }
    el.innerHTML = cache.get(key);
  }
  function render(el, o) {
    if (!el) return; addCss(); if (!el.id) el.id = 'hwx' + Math.random().toString(36).slice(2, 8);
    const id = el.id, base = o.base || 'https://zubba02.github.io';
    if (window.TIDES && (o.hs || o._w)) return draw(id, o);
    if (!el.innerHTML) el.innerHTML = '<p class="hl" style="opacity:.7">Loading the high water watch…</p>';
    tides().then(() => {
      if (o.hs) return draw(id, o);
      return waves(base).then(R => {
        const M = R.meta, s = (M.spots || []).slice().sort((p, q) => dist2(p.lat, p.lon, o.lat, o.lon) - dist2(q.lat, q.lon, o.lat, o.lon))[0];
        const t0 = new Date(M.t0).getTime(), w = {...o, _w: 1};
        if (s) { w.times = M.hours.map(h => t0 + h * 3600e3); w.hs = s.hs; w.where = s.name.split(': ').slice(1).join(': ') || s.name; }
        if (R.isl && R.isl.islands && !w.ow) {
          let b = null, bd = 1e9; for (const i of R.isl.islands) { const d = dist2(i.lat, i.lon, o.lat, o.lon); if (d < bd) { bd = d; b = i; } }
          if (b && bd <= 0.0004) { const lv = R.isl.levels || (R.isl.counter && R.isl.counter.levels) || [0.05, 0.3], m = b.max_chance || 0; w.ow = m >= lv[1] ? 'High' : m >= lv[0] ? 'Moderate' : 'Low'; }
        }
        draw(id, w);
      }).catch(() => draw(id, {...o, _w: 1, times: null, hs: null}));
    }).catch(() => { const e = document.getElementById(id); if (e) e.innerHTML = '<p class="hl">The tide data could not be loaded.</p>'; });
  }
  /* spring tide calendar */
  const css2 = `.spx{margin:16px 0 0;padding:18px 20px;border-radius:20px;color:#fff;background:linear-gradient(140deg,#061638 0%,#0b2a63 70%,#0a465c 100%)}
.spx h3{display:block;font-weight:800;font-size:20px;line-height:1.15;letter-spacing:-.03em;margin:0 0 4px;color:#fff}.spx h3 em{font-style:normal;color:#b8fff2;font-size:inherit;float:none;display:inline}
.spx .sl{color:#c9dbf2;font-size:13.5px;line-height:1.45;margin:0}
.spx .sg{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin-top:12px}
.spx .sc{padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.12)}
.spx .sc.top{background:rgba(255,178,122,.16);border-color:rgba(255,178,122,.55)}
.spx .sc small{display:block;font-size:11.5px;color:#9fbbdc;font-weight:700;letter-spacing:.04em;text-transform:uppercase}
.spx .sc b{display:block;font-size:17px;font-weight:800;margin:2px 0;color:#fff}.spx .sc span{font-size:12.5px;color:#c9dbf2}
.spx .sc i{display:inline-block;margin-top:5px;font-style:normal;font-size:10.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#061638;background:#ffb27a;border-radius:999px;padding:2px 8px}
.spx .sy{margin:12px 0 0;font-size:13.5px;line-height:1.5;color:#fff}.spx .sy b{color:#ffb27a}
.spx .sp{margin:6px 0 0;font-size:11px;color:#8fb0d6}
.spx.host{background:color-mix(in srgb,var(--raise,#eef3f8) 45%,transparent);border:1px solid var(--line,rgba(127,127,127,.25));color:var(--ink,inherit);padding:14px;border-radius:14px;margin-top:18px}
.spx.host h3{font-size:16px;color:var(--ink,inherit)}.spx.host h3 em{font-size:12px;font-weight:500;color:var(--ink2,inherit)}
.spx.host .sl,.spx.host .sc span,.spx.host .sc small{color:var(--ink2,inherit)}.spx.host .sl{font-size:12.5px}
.spx.host .sc{background:none;border-color:var(--line,rgba(127,127,127,.25))}.spx.host .sc b,.spx.host .sy{color:var(--ink,inherit)}
.spx.host .sc.top{background:color-mix(in srgb,var(--warn,#f59e0b) 10%,transparent);border-color:color-mix(in srgb,var(--warn,#f59e0b) 60%,transparent)}
.spx.host .sc i{background:var(--warn,#f59e0b);color:#1b1206}.spx.host .sy{font-size:13px}.spx.host .sy b{color:var(--ink,inherit)}.spx.host .sp{color:var(--ink3,var(--ink2,inherit))}`;
  const fmtD = (ms, o) => new Date(ms + MV).toLocaleDateString('en-GB', {timeZone: 'UTC', ...o});
  const spCache = new Map();
  function spHtml(o) {
    const key = o.lat.toFixed(3) + '|' + o.lon.toFixed(3) + '|' + Math.floor(Date.now() / 36e5);
    let L = spCache.get(key); if (!L) { L = window.TIDES.springs(o.lat, o.lon, 365); spCache.clear(); spCache.set(key, L); }
    if (!L || !L.length) return '<div class="spx"><p class="sl">No tide data for this spot.</p></div>';
    const n = esc(o.name || 'this spot'), now = Date.now();
    const cards = L.slice(0, 4).map(s => `<div class="sc${s.top ? ' top' : ''}"><small>${fmtD(s.time, {weekday: 'short'})} ${fmtD(s.time, {day: 'numeric', month: 'short'})}</small><b>${sg(s.height)} m</b><span>high at ${hm(s.time)}${s.time - now < 48 * 3600e3 ? ' · in the watch' : ''}</span>${s.top ? '<i>Highest of the year</i>' : ''}</div>`).join('');
    const tops = L.filter(s => s.top), typ = L.reduce((a, s) => a + s.height, 0) / L.length;
    const topTxt = tops.map(s => `<b>${fmtD(s.time, {day: 'numeric', month: 'short'})}</b> (${sg(s.height)} m)`).join(', ');
    return `<div class="spx${o.theme === 'dark' ? '' : ' host'}" role="region" aria-label="Coming spring tides"><h3>Coming spring tides <em>at ${n}</em></h3>
<p class="sl">Every two weeks, around new and full moon, the tide rises higher and falls lower than usual, and channel currents run strongest. Heights are the high tide above mean sea level, including the seasonal rise.</p>
<div class="sg">${cards}</div>
<p class="sy">The highest tides in the next 12 months: ${topTxt}. A typical spring high here is about ${sg(typ)} m. On its own a spring tide rarely floods; it matters when it meets a swell, which is what the high water watch checks.</p>
<p class="sp">From the dhiyavaru tide model. Not a warning.</p></div>`;
  }
  function springsCard(el, o) {
    if (!el) return; if (!document.getElementById('spxCss')) { const s = document.createElement('style'); s.id = 'spxCss'; s.textContent = css2; document.head.appendChild(s); }
    if (!el.id) el.id = 'spx' + Math.random().toString(36).slice(2, 8); const id = el.id;
    const go = () => { const e = document.getElementById(id); if (e) e.innerHTML = spHtml(o); };
    if (window.TIDES && window.TIDES.springs) return go();
    tides().then(go).catch(() => {});
  }
  window.HWatch = {render, springs: springsCard};
})();
