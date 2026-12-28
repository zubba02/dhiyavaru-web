"""Small, high-quality tide GIFs for dhiyavaru from tide_constants.npz (tide rebuilt from the harmonic constants)."""
import json, sys, numpy as np, cv2, meshio
from matplotlib.tri import Triangulation, LinearTriInterpolator
from scipy.spatial import cKDTree
from PIL import Image, ImageDraw, ImageFont
from datetime import datetime, timedelta, timezone

NPZ = "/mnt/user-data/uploads/6e19a168-tide_constants.npz"; MESH = "/home/claude/natmesh/maldives_tides_600m.msh"
F = json.load(open("/home/claude/gifs/frames.json")); CONS = F["cons"]
Z = np.load(NPZ); names = [str(n) for n in Z["names"]]
INFER = {"K2": ("S2", 0.272), "P1": ("K1", 0.331)}
def cpx(a, p): return a * np.exp(-1j * np.radians(p))
C = {}
for f, (A, P) in {"e": ("amp", "phase"), "u": ("u_amp", "u_phase"), "v": ("v_amp", "v_phase")}.items():
    arr = cpx(Z[A], Z[P]); C[f] = np.array([arr[names.index(c)] if c in names else arr[names.index(INFER[c][0])] * INFER[c][1] for c in CONS])
m = meshio.read(MESH); tri = next(c.data for c in m.cells if c.type == "triangle")
_, perm = cKDTree(np.c_[Z["x"], Z["y"]]).query(m.points[:, :2])
T = Triangulation(Z["lon"][perm], Z["lat"][perm], tri)
s = open("/home/claude/raalhu-web/data/coast.js").read(); RINGS = json.JSONDecoder().raw_decode(s[s.find('["coast"]=') + 10:])[0]["rings"]
FONT = "/tmp/manrope.ttf"

def raster(box, W, H):
    lo0, lo1, la0, la1 = box
    lon = np.linspace(lo0, lo1, W); lat = np.linspace(la1, la0, H); LO, LA = np.meshgrid(lon, lat)
    out = {}
    for f in "euv":
        out[f] = np.empty((len(CONS), H, W), complex)
        for k in range(len(CONS)):
            re = LinearTriInterpolator(T, C[f][k][perm].real)(LO, LA).filled(np.nan); im = LinearTriInterpolator(T, C[f][k][perm].imag)(LO, LA).filled(np.nan)
            out[f][k] = re + 1j * im
    return out

def field(R, f, fr):        # sum f A cos(arg - g) = Re( f * Ae^{-ig} * e^{i arg} )
    rot = np.array([v["f"] * np.exp(1j * np.radians(v["arg"])) for v in fr["v"]])
    return np.real(np.tensordot(rot, R[f], 1))

def lut(stops):
    x = np.linspace(0, 1, 256); s = np.array(stops, float); p = np.linspace(0, 1, len(s))
    return np.stack([np.interp(x, p, s[:, i]) for i in range(3)], 1).astype(np.uint8)
LEVEL = lut([[38, 92, 186], [62, 140, 214], [150, 196, 236], [236, 214, 170], [242, 150, 86], [214, 76, 44]])
SPEED = lut([[10, 24, 46], [18, 58, 110], [28, 112, 170], [70, 176, 210], [166, 222, 236], [255, 236, 170]])
BG = (14, 27, 48); LAND = (226, 213, 173); EDGE = (156, 139, 94)

def islands(img, box, W, H, edge=True):
    lo0, lo1, la0, la1 = box
    for r in RINGS:
        a = np.asarray(r); 
        if a[:, 0].max() < lo0 or a[:, 0].min() > lo1 or a[:, 1].max() < la0 or a[:, 1].min() > la1: continue
        pts = np.c_[(a[:, 0] - lo0) / (lo1 - lo0) * W, (la1 - a[:, 1]) / (la1 - la0) * H] * 4
        pts = pts.astype(np.int32).reshape(-1, 1, 2)
        cv2.fillPoly(img, [pts], LAND, cv2.LINE_AA, shift=2)
        if edge: cv2.polylines(img, [pts], True, EDGE, 1, cv2.LINE_AA, shift=2)

def caption(img, title, sub, t, legend, rng, unit):
    im = Image.fromarray(img); d = ImageDraw.Draw(im); W, H = im.size
    f1 = ImageFont.truetype(FONT, 18 if W > 400 else 15); f2 = ImageFont.truetype(FONT, 12); f3 = ImageFont.truetype(FONT, 24)
    d.rectangle([0, 0, W, 84], fill=(6, 14, 30)); d.text((14, 10), title, font=f1, fill=(247, 250, 255)); d.text((14, 34), sub, font=f2, fill=(158, 178, 208))
    loc = datetime.fromtimestamp(t / 1000, timezone.utc) + timedelta(hours=5)
    d.text((14, 54), loc.strftime("%H:%M"), font=f3, fill=(166, 201, 255)); d.text((88, 62), loc.strftime("%a %d %b %Y") + " · Maldives time", font=f2, fill=(158, 178, 208))
    # legend bar
    y = H - 34; x0, x1 = 14, min(W - 120, 250)
    bar = np.repeat(legend[np.linspace(0, 255, x1 - x0).astype(int)][None], 9, 0)
    d.rectangle([0, H - 48, W, H], fill=(6, 14, 30)); im.paste(Image.fromarray(bar), (x0, y))
    d.text((x0, y + 12), f"{rng[0]:g}", font=f2, fill=(194, 208, 231)); d.text((x1, y + 12), f"{rng[1]:g} {unit}", font=f2, fill=(194, 208, 231), anchor="ra")
    d.text((W - 14, H - 30), "dhiyavaru.", font=ImageFont.truetype(FONT, 16), fill=(247, 250, 255), anchor="ra")
    return np.asarray(im)

def save_gif(frames, path, ms, dither=True):
    ims = [Image.fromarray(f) for f in frames]
    pick = ims[::max(1, len(ims) // 8)]; strip = Image.new("RGB", (pick[0].width, pick[0].height * len(pick)))
    for k, im in enumerate(pick): strip.paste(im, (0, k * im.height))
    pal = strip.quantize(colors=255, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    q = [im.quantize(palette=pal, dither=Image.Dither.FLOYDSTEINBERG if dither else Image.Dither.NONE) for im in ims]
    q[0].save(path, save_all=True, append_images=q[1:], duration=ms, loop=0, optimize=False, disposal=1)

REEFS = None
def reef_layer(box, W, H):
    import re as _re
    t = open("/home/claude/dhiyavaru-web/tide_data.js").read(); D = json.loads(t[t.find("=") + 1:t.rfind(";")])
    lo0, lo1, la0, la1 = box; m = np.zeros((H, W), np.float32)
    for l in D["reefs"]:
        a = np.asarray(l); pts = (np.c_[(a[:, 0] - lo0) / (lo1 - lo0) * W, (la1 - a[:, 1]) / (la1 - la0) * H] * 4).astype(np.int32).reshape(-1, 1, 2)
        cv2.polylines(m, [pts], False, 1.0, 1, cv2.LINE_AA, shift=2)
    return m
def level_gif(box, W, H, path, title, sub, rng=0.5):
    lo0, lo1, la0, la1 = box; mh = H - 132; box = (lo0, lo1, la0 - (la1 - la0) * 48 / mh, la1 + (la1 - la0) * 84 / mh)   # room for the captions
    R = raster(box, W, H); frames = []; reef = reef_layer(box, W, H)[..., None] * 0.55
    base = np.full((H, W, 3), BG, np.uint8); isl = base.copy(); islands(isl, box, W, H, edge=False); landmask = (isl != base).any(2)
    k = np.ones((2, 2), np.uint8); landmask = cv2.dilate(landmask.astype(np.uint8), k).astype(bool); isl[landmask] = LAND
    for fr in F["frames"][:-1][::2]:
        z = field(R, "e", fr); ok = np.isfinite(z)
        idx = np.clip(((np.nan_to_num(z) + rng) / (2 * rng) * 255), 0, 255).astype(np.uint8)
        img = np.where(ok[..., None], LEVEL[idx], base).astype(np.uint8)
        img = (img * (1 - reef) + np.array([10, 30, 60]) * reef).astype(np.uint8); img[landmask] = isl[landmask]
        frames.append(caption(img, title, sub, fr["t"], LEVEL, (-rng, rng), "m"))
    save_gif(frames, path, 170)

def current_gif(box, W, H, path, title, sub, vmax=0.5, N=2200, seed=1):
    lo0, lo1, la0, la1 = box; mh = H - 132; box = (lo0, lo1, la0 - (la1 - la0) * 48 / mh, la1 + (la1 - la0) * 84 / mh)
    R = raster(box, W, H); lo0, lo1, la0, la1 = box
    base = np.full((H, W, 3), BG, np.uint8); isl = base.copy(); islands(isl, box, W, H); landmask = (isl != base).any(2)
    rng_ = np.random.default_rng(seed); P = np.c_[rng_.uniform(0, W, N), rng_.uniform(0, H, N)]; age = rng_.integers(0, 60, N)
    trail = np.zeros((H, W), np.float32); frames = []
    mpp = (lo1 - lo0) * 111320 * np.cos(np.radians((la0 + la1) / 2)) / W     # metres per pixel
    fr_all = F["frames"][:-1]; steps = 5; dt = 15 * 60 / steps * 1.0; boost = 0.9  # tracer step (visual speed-up)
    for n, fr in enumerate(fr_all):
        u, v = field(R, "u", fr), field(R, "v", fr); sp = np.hypot(u, v)
        idx = np.clip(np.nan_to_num(sp) / vmax * 255, 0, 255).astype(np.uint8)
        img = np.where(np.isfinite(sp)[..., None], SPEED[idx], base).astype(np.uint8)
        for _ in range(steps):
            ix, iy = np.clip(P[:, 0].astype(int), 0, W - 1), np.clip(P[:, 1].astype(int), 0, H - 1)
            uu, vv = np.nan_to_num(u[iy, ix]), np.nan_to_num(v[iy, ix])
            Q = P + np.c_[uu, -vv] * dt * boost / mpp
            trail *= 0.86
            good = np.isfinite(u[iy, ix]) & ~landmask[iy, ix]
            mv = np.hypot(*(Q - P).T) > 0.35          # only streaks that actually move: no speckle in slack water
            for (x0, y0), (x1, y1), g in zip(P, Q, good & mv):
                if g: cv2.line(trail, (int(x0 * 4), int(y0 * 4)), (int(x1 * 4), int(y1 * 4)), 1.0, 1, cv2.LINE_AA, shift=2)
            P = Q; age += 1
            dead = (age > 60) | (P[:, 0] < 0) | (P[:, 0] >= W) | (P[:, 1] < 0) | (P[:, 1] >= H)
            jx, jy = np.clip(P[:, 0].astype(int), 0, W - 1), np.clip(P[:, 1].astype(int), 0, H - 1)
            dead |= ~np.isfinite(u[jy, jx]) | landmask[jy, jx] | (np.hypot(uu, vv) < vmax * 0.04)
            k = dead.sum(); P[dead] = np.c_[rng_.uniform(0, W, k), rng_.uniform(0, H, k)]; age[dead] = 0
        a = np.clip(trail, 0, 1)[..., None] * 0.85
        img = (img * (1 - a) + np.array([255, 255, 255]) * a).astype(np.uint8); img[landmask] = isl[landmask]
        frames.append(caption(img, title, sub, fr["t"], SPEED, (0, vmax), "m/s"))
    save_gif(frames, path, 110, dither=False)

job = sys.argv[1]
if job == "nat": level_gif((72.5, 73.9, -0.8, 7.2), 250, int(250 * 8.0 / 1.4) + 132, "/home/claude/gifs/tide_maldives.gif", "The tide across the Maldives", "Spring tide, water level from the Thetis model", 0.5)
if job == "male": current_gif((73.33, 73.63, 4.03, 4.31), 420, 420 * 28 // 30 + 132, "/home/claude/gifs/currents_male.gif", "Tidal currents around Malé", "Spring tide · streaks follow the flow", 0.45)
if job == "laamu": current_gif((73.17, 73.66, 1.77, 2.27), 420, int(420 * 0.50 / 0.49) + 132, "/home/claude/gifs/currents_laamu.gif", "Tidal currents in Laamu", "Spring tide · streaks follow the flow", 0.25)
if job == "huvadhoo": current_gif((72.86, 73.56, 0.12, 0.96), 420, int(420 * 0.84 / 0.70) + 132, "/home/claude/gifs/currents_huvadhoo.gif", "Tidal currents in Huvadhoo", "Spring tide · streaks follow the flow", 0.35)
