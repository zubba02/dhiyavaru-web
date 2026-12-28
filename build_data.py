#!/usr/bin/env python3
"""
build_data.py -- make dhiyavaru's data files from the Thetis harmonic analysis.

    python3 build_data.py tide_constants.npz maldives_tides_600m.msh maldives_tides_600m_bathy.npz coast.js atholhu_islands.json

coast.js is raalhu-web/data/coast.js (GADM 4.1 island outlines, including reclaimed islands such as Hulhumalé).

Reads tide_constants.npz (from harmonics.py: amplitude + Greenwich phase of level, u and v on the
mesh nodes), interpolates the complex constants linearly inside the model's triangles onto
  * a national grid (0.025 deg, ~2.8 km), in tide_data.js together with islands, reefs, names, gauges
  * one detail tile per atoll (0.005 deg, ~550 m, the mesh's own resolution), tiles/<atoll>.js,
    loaded by the page only when someone zooms into or picks a place in that atoll.
P1 and K2 were not in the model forcing; they are added by the usual inference from K1 and S2
(equilibrium ratios 0.331 and 0.272, same phase), which is what tide tables do for short records.
Points outside the mesh (islands, land) are dry.
"""
import base64, json, os, sys
import numpy as np
import meshio
from matplotlib.tri import Triangulation, LinearTriInterpolator
from pyproj import Transformer
from scipy.ndimage import gaussian_filter, map_coordinates
from shapely.geometry import Polygon, LineString
from shapely.ops import unary_union

sys.path.insert(0, "/home/claude/natmesh")
from loops import loops_from_mesh  # noqa: E402

NPZ, MESH, BATHY, COAST, ATH = sys.argv[1:6]
OUT = os.path.dirname(os.path.abspath(__file__))
to_ll = Transformer.from_crs("EPSG:32643", "EPSG:4326", always_xy=True).transform

# ------------------------------------------------------------------ model constants -> complex, + inferred P1/K2
Z = np.load(NPZ)
names = [str(n) for n in Z["names"]]
def cplx(a, p): return a * np.exp(-1j * np.radians(p))      # A e^{-ig}
fields = {"e": cplx(Z["amp"], Z["phase"]), "u": cplx(Z["u_amp"], Z["u_phase"]), "v": cplx(Z["v_amp"], Z["v_phase"])}
CONS = ["M2", "S2", "N2", "K2", "K1", "O1", "P1", "Q1", "M4"]
INFER = {"K2": ("S2", 0.272), "P1": ("K1", 0.331)}
C = {}
for f, arr in fields.items():
    rows = []
    for c in CONS:
        if c in names: rows.append(arr[names.index(c)])
        else: src, r = INFER[c]; rows.append(arr[names.index(src)] * r)
    C[f] = np.array(rows)                                  # [ncons, nnodes] complex

# ------------------------------------------------------------------ mesh triangulation (lon/lat), node order = npz order
m = meshio.read(MESH)
tri = next(c.data for c in m.cells if c.type == "triangle")
from scipy.spatial import cKDTree
d, perm = cKDTree(np.c_[Z["x"], Z["y"]]).query(m.points[:, :2])   # mesh node -> npz index
assert d.max() < 1e-6, "mesh and tide_constants nodes do not match"
lon, lat = Z["lon"][perm], Z["lat"][perm]
T = Triangulation(lon, lat, tri)
finder = T.get_trifinder()
print(f"mesh: {len(lon):,} nodes, {len(tri):,} triangles")

def interp(lo, la):
    """complex constants at points; NaN outside the mesh"""
    out = {}
    inside = finder(lo, la) >= 0
    for f, arr in C.items():
        res = np.full((len(CONS), len(lo)), np.nan + 0j)
        for k in range(len(CONS)):
            re = LinearTriInterpolator(T, arr[k][perm].real)(lo, la)
            im = LinearTriInterpolator(T, arr[k][perm].imag)(lo, la)
            res[k] = np.where(inside, re.filled(np.nan) + 1j * im.filled(np.nan), np.nan)
        out[f] = res
    return out, inside

# ------------------------------------------------------------------ bathymetry for depth labels
b = np.load(BATHY)
bx, by, bz = b["x"], b["y"], b["z"].astype(float)
bz = np.where(np.isnan(bz), -4000.0, bz)
Dep = np.clip(-bz, 0.5, 6000)
def depth_at(lo, la):
    return map_coordinates(Dep, [(la - by[0]) / (by[1] - by[0]), (lo - bx[0]) / (bx[1] - bx[0])], order=1, mode="nearest")

# ------------------------------------------------------------------ encoding (1 byte per amplitude and phase)
SC = {"ea": 500.0, "ua": 200.0, "va": 200.0}            # level 2 mm steps; current 0.5 cm/s steps (max 1.27 m/s)
def b64(a, dtype): return base64.b64encode(np.ascontiguousarray(a, dtype=dtype).tobytes()).decode()

def make_grid(name, lo0, lo1, la0, la1, dd):
    lons = np.round(np.arange(lo0, lo1 + 1e-9, dd), 6); lats = np.round(np.arange(la0, la1 + 1e-9, dd), 6)
    LO, LA = np.meshgrid(lons, lats); lo, la = LO.ravel(), LA.ravel()
    k, inside = interp(lo, la)
    wet = inside & np.isfinite(k["e"][0]) & ~on_land(lo, la)
    idx = np.where(wet)[0]
    g = {"name": name, "lon0": float(lons[0]), "lat0": float(lats[0]), "d": dd, "nx": len(lons), "ny": len(lats), "cons": CONS,
         "wet": b64(np.packbits(wet.astype(np.uint8)), np.uint8),
         "depth": b64(np.clip(depth_at(lo[idx], la[idx]), 0, 6000), np.int16)}
    for f, key in (("e", "e"), ("u", "u"), ("v", "v")):
        z = k[f][:, idx]
        A = np.abs(z) * SC[key + "a"]; P = (-np.degrees(np.angle(z))) % 360 * 256 / 360
        g[key + "a"] = b64(np.clip(np.round(A), 0, 255), np.uint8)
        g[key + "p"] = b64(np.mod(np.round(P), 256), np.uint8)
    g["scale"] = {"ea": 1 / SC["ea"], "ua": 1 / SC["ua"], "va": 1 / SC["va"], "ph": 360 / 256}
    return g, len(idx)

# ------------------------------------------------------------------ islands (GADM outlines from raalhu's coast.js), reefs
_c = open(COAST).read(); _c = json.JSONDecoder().raw_decode(_c[_c.find('["coast"]=') + len('["coast"]='):])[0]
islands = []
for r in _c["rings"]:
    if len(r) < 4: continue
    p = Polygon(r).buffer(0)
    if p.is_empty: continue
    for q in getattr(p, "geoms", [p]):
        q = q.simplify(0.00012)
        if q.area > 2e-8: islands.append(q)
import shapely

from shapely import contains_xy
LANDU = unary_union(islands)
def on_land(lo, la): return contains_xy(LANDU, lo, la)
import contourpy
cg = contourpy.contour_generator(bx, by, gaussian_filter(bz, 0.8), line_type="Separate")
reefs = []
for c in cg.lines(-10.0):
    if len(c) < 6: continue
    gL = LineString(c).simplify(0.0008)
    if gL.length > 0.01: reefs.append(np.round(np.asarray(gL.coords), 4).tolist())

# ------------------------------------------------------------------ names: atholhu's inhabited islands and atoll boxes
A = json.load(open(ATH))
ANAME = {"HA": "Haa Alif", "HDh": "Haa Dhaalu", "Sh": "Shaviyani", "N": "Noonu", "R": "Raa", "B": "Baa", "Lh": "Lhaviyani",
         "K": "Kaafu (Malé)", "AA": "Alif Alif", "ADh": "Alif Dhaal", "V": "Vaavu", "M": "Meemu", "F": "Faafu", "Dh": "Dhaalu",
         "Th": "Thaa", "L": "Laamu", "GA": "Gaafu Alif", "GDh": "Gaafu Dhaalu", "Gn": "Fuvahmulah", "S": "Addu"}
from collections import Counter
cnt = Counter(r[0] for r in A["isl"])
places = [[r[0] if cnt[r[0]] == 1 else f"{r[0]} ({ANAME[r[3]]})", round(r[2], 4), round(r[1], 4), 1] for r in A["isl"]]   # rank 1: inhabited
# rank 2: the other named islands (resorts, industrial, uninhabited) from raalhu's national overwash list (860 islands)
STORM = os.environ.get("STORM_ISLANDS", "/home/claude/raalhu-web/data/maldives/20261226/islands.js")
if os.path.exists(STORM):
    _s = open(STORM).read(); SI = json.JSONDecoder().raw_decode(_s[_s.find("={") + 1:])[0]["islands"]
    SI = [x for x in SI if x.get("name") and not x["name"].lower().startswith("unnamed")]
    have = [(p[1], p[2], p[0].split(" (")[0].lower()) for p in places]
    extra = []
    for x in SI:
        if any(abs(x["lon"] - lo) < 0.01 and abs(x["lat"] - la) < 0.01 for lo, la, _ in have): continue      # already there (inhabited list)
        extra.append(x)
    ec = Counter(x["name"] for x in extra); used = {p[0] for p in places}
    for x in extra:
        nm = x["name"].replace("`", "'")
        if ec[x["name"]] > 1 or nm in used: nm = f"{nm} ({x['atoll'].split(' (')[0]})"
        if nm in used: continue
        used.add(nm); places.append([nm, round(x["lon"], 4), round(x["lat"], 4), 2])
    print(f"named places: {len(places)} ({sum(p[3] == 1 for p in places)} inhabited + {sum(p[3] == 2 for p in places)} others)")
atolls = [[ANAME[k], round(o0, 3), round(o1, 3), round(a0, 3), round(a1, 3)] for k, (a0, a1, o0, o1) in A["box"].items()]

# ------------------------------------------------------------------ gauges + validation (validate_gauges.py output)
gauges = [["Malé (Hulhulé)", 73.527, 4.190], ["Gan (Addu)", 73.153, -0.690], ["Hanimaadhoo", 73.167, 6.767]]
VAL = json.load(open(os.path.join(OUT, "gauge_validation.json"))) if os.path.exists(os.path.join(OUT, "gauge_validation.json")) else None
# seasonal mean sea level (monthly climatology 2005-2024, detrended) and a month of real readings, from the UHSLC gauge files
EXTRA = json.load(open(os.path.join(OUT, "gauge_extra.json"))) if os.path.exists(os.path.join(OUT, "gauge_extra.json")) else {}

# ------------------------------------------------------------------ write
os.makedirs(os.path.join(OUT, "tiles"), exist_ok=True)
nat, nw = make_grid("Maldives", 72.20, 74.20, -1.20, 7.50, 0.025)
print(f"national grid: {nat['nx']}x{nat['ny']}, {nw:,} wet")
tiles = []
for code, (a0, a1, o0, o1) in A["box"].items():
    g, n = make_grid(ANAME[code], o0 - 0.02, o1 + 0.02, a0 - 0.02, a1 + 0.02, 0.005)
    fn = f"tiles/{code}.js"
    txt = "window.TIDE_TILE&&window.TIDE_TILE(" + json.dumps(g, separators=(",", ":")) + ");\n"
    open(os.path.join(OUT, fn), "w").write(txt)
    tiles.append({"id": code, "name": ANAME[code], "file": fn, "lon0": g["lon0"], "lat0": g["lat0"],
                  "lon1": round(g["lon0"] + (g["nx"] - 1) * g["d"], 6), "lat1": round(g["lat0"] + (g["ny"] - 1) * g["d"], 6)})
    print(f"  tile {code:4} {ANAME[code]:16} {g['nx']}x{g['ny']}, {n:,} wet, {len(txt)/1e6:.2f} MB")

data = {"placeholder": False, "created": "2026-12-28",
        "model": {"name": "Thetis 2D, 600 m mesh, TPXO7 boundary", "analysed": "30 days from 2027-01-06", "constituents": CONS, "inferred": ["K2", "P1"]},
        "grids": [nat], "tiles": tiles, "islands": [np.round(np.asarray(p.exterior.coords), 5).tolist() for p in islands],
        "reefs": reefs, "places": places, "atolls": atolls, "gauges": gauges, "validation": VAL, "seasonal": EXTRA.get("seasonal"), "obs": EXTRA.get("obs")}
txt = "window.TIDE_DATA=" + json.dumps(data, separators=(",", ":")) + ";\n"
open(os.path.join(OUT, "tide_data.js"), "w").write(txt)
print(f"tide_data.js: {len(txt)/1e6:.2f} MB, {len(places)} places, {len(islands)} island outlines, {len(reefs)} reef lines")
