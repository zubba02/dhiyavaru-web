// tidecore.js -- tidal prediction from harmonic constants (Greenwich phase lags), with
// astronomical arguments and nodal corrections (Schureman / Pugh approximations).
// h(t) = sum_k f_k * A_k * cos(V_k(t) + u_k(t) - g_k)
(function (root) {
  const D2R = Math.PI / 180;
  // speeds in degrees per hour
  const SPEED = { M2: 28.9841042, S2: 30.0, N2: 28.4397295, K2: 30.0821373, K1: 15.0410686,
                  O1: 13.9430356, P1: 14.9589314, Q1: 13.3986609, M4: 57.9682084 };

  function astro(tMs) {
    // mean longitudes (deg) at time t (ms since 1970 UTC): s moon, h sun, p lunar perigee, N node
    const jd = tMs / 86400000 + 2440587.5;
    const T = (jd - 2451545.0) / 36525;
    const s = 218.3164477 + 481267.88123421 * T;
    const h = 280.46646 + 36000.76983 * T;
    const p = 83.3532465 + 4069.0137287 * T;
    const N = 125.04452 - 1934.136261 * T;
    const ut = ((tMs / 3600000) % 24 + 24) % 24;          // UT hours
    const Ts = 15 * ut + 180;                             // hour angle of the mean sun
    return { s, h, p, N, Ts };
  }

  // equilibrium argument V (deg) and nodal factors f, u (deg) for each constituent at time t
  function vfu(tMs, cons) {
    const a = astro(tMs), N = a.N * D2R;
    const cN = Math.cos(N), c2N = Math.cos(2 * N), c3N = Math.cos(3 * N);
    const sN = Math.sin(N), s2N = Math.sin(2 * N), s3N = Math.sin(3 * N);
    const fM2 = 1.0004 - 0.0373 * cN + 0.0002 * c2N, uM2 = -2.14 * sN;
    const fK1 = 1.0060 + 0.1150 * cN - 0.0088 * c2N + 0.0006 * c3N;
    const uK1 = -8.86 * sN + 0.68 * s2N - 0.07 * s3N;
    const fO1 = 1.0089 + 0.1871 * cN - 0.0147 * c2N + 0.0014 * c3N;
    const uO1 = 10.80 * sN - 1.34 * s2N + 0.19 * s3N;
    const fK2 = 1.0241 + 0.2863 * cN + 0.0083 * c2N - 0.0015 * c3N;
    const uK2 = -17.74 * sN + 0.68 * s2N - 0.04 * s3N;
    const { s, h, p, Ts } = a;
    const tab = {
      M2: [2 * Ts - 2 * s + 2 * h, fM2, uM2],
      S2: [2 * Ts, 1, 0],
      N2: [2 * Ts - 3 * s + 2 * h + p, fM2, uM2],
      K2: [2 * Ts + 2 * h, fK2, uK2],
      K1: [Ts + h - 90, fK1, uK1],
      O1: [Ts - 2 * s + h + 90, fO1, uO1],
      P1: [Ts - h + 90, 1, 0],
      Q1: [Ts - 3 * s + h + p + 90, fO1, uO1],
      M4: [4 * Ts - 4 * s + 4 * h, fM2 * fM2, 2 * uM2],
    };
    return cons.map(c => { const r = tab[c]; return { arg: ((r[0] + r[2]) % 360 + 360) % 360, f: r[1] }; });
  }

  // series at one point: amps/phases arrays per constituent, times array (ms) -> values
  function series(cons, amp, pha, times) {
    const out = new Float64Array(times.length);
    for (let i = 0; i < times.length; i++) {
      const v = vfu(times[i], cons);
      let sum = 0;
      for (let k = 0; k < cons.length; k++) sum += v[k].f * amp[k] * Math.cos((v[k].arg - pha[k]) * D2R);
      out[i] = sum;
    }
    return out;
  }

  // seasonal change in mean sea level (m) at time t and latitude lat, from S = [{lat, clim_cm:[12 monthly values]}, ...]
  function seasonal(tMs, lat, S) {
    if (!S || !S.length) return 0;
    const d = new Date(tMs), y0 = Date.UTC(d.getUTCFullYear(), 0, 1), yl = Date.UTC(d.getUTCFullYear() + 1, 0, 1) - y0;
    const m = (tMs - y0) / yl * 12 - 0.5, i0 = Math.floor(m), f = m - i0;          // month centres
    const at = st => { const c = st.clim_cm, a = c[(i0 % 12 + 12) % 12], b = c[((i0 + 1) % 12 + 12) % 12]; return (a + (b - a) * (0.5 - 0.5 * Math.cos(Math.PI * f))) / 100; };
    const L = S.slice().sort((p, q) => p.lat - q.lat);
    if (lat <= L[0].lat) return at(L[0]); if (lat >= L[L.length - 1].lat) return at(L[L.length - 1]);
    for (let k = 0; k < L.length - 1; k++) if (lat <= L[k + 1].lat) { const w = (lat - L[k].lat) / (L[k + 1].lat - L[k].lat); return at(L[k]) * (1 - w) + at(L[k + 1]) * w; }
    return 0;
  }
  root.TideCore = { SPEED, astro, vfu, series, seasonal };
})(typeof window !== "undefined" ? window : globalThis);
