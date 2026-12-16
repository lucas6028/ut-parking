"""Find tree canopy inside a campus on the NLSC aerial photo and write one tree position per crown-sized patch.

OSM maps almost no trees inside the campuses, so lawns that are really groves came out bare. This reads the public
NLSC orthophoto tiles (PHOTO2 layer, zoom 20, about 0.14 m per pixel), marks dark textured green as canopy, and places
points about one crown apart. Only positions are kept; no imagery is stored in the project.

Usage:  python tools/canopy.py boai        -> tools/canopy_boai.json   (then run tools/build_data.py)
Needs numpy, Pillow and opencv-python. Tiles are cached in tools/cache/photo.
"""
import io, json, math, os, sys, urllib.request
import numpy as np, cv2
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
Z, SPACING, LEAN = 20, 6.0, 0.2          # tile zoom; metres between trees; roof displacement on the photo per metre of height
# Boxes (x0, y0, x1, y1 in local metres) planted at a wider spacing than the canopy really has. The grove north of the
# 博愛 library is solid canopy, but at one tree per 6 m it read as too crowded on the map, so it is drawn at about half.
SPARSE = {'boai': [((-116, -36, -62, 0), 8.5)]}


def main(campus):
    d = json.load(open(os.path.join(HERE, '..', 'public', 'data', f'{campus}.json'), encoding='utf-8'))
    lat0, lon0 = d['origin']['lat'], d['origin']['lon']
    p = math.radians(lat0)
    mlat = 111132.92 - 559.82 * math.cos(2 * p) + 1.175 * math.cos(4 * p)
    mlon = 111412.84 * math.cos(p) - 93.5 * math.cos(3 * p)

    def tile(x, y):
        n = 2 ** Z
        return (lon0 + x / mlon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat0 + y / mlat))) / math.pi) / 2 * n

    ring = d['campusRings'][0]
    x0, x1 = min(q[0] for q in ring), max(q[0] for q in ring)
    y0, y1 = min(q[1] for q in ring), max(q[1] for q in ring)
    (X0, Y0), (X1, Y1) = tile(x0, y1), tile(x1, y0)
    tx0, ty0 = int(X0), int(Y0)
    cache = os.path.join(HERE, 'cache', 'photo')
    os.makedirs(cache, exist_ok=True)
    img = Image.new('RGB', (256 * (int(X1) - tx0 + 1), 256 * (int(Y1) - ty0 + 1)))
    for tx in range(tx0, int(X1) + 1):
        for ty in range(ty0, int(Y1) + 1):
            f = os.path.join(cache, f'{Z}_{tx}_{ty}.jpg')
            if not os.path.exists(f):
                u = f'https://wmts.nlsc.gov.tw/wmts/PHOTO2/default/GoogleMapsCompatible/{Z}/{ty}/{tx}'
                open(f, 'wb').write(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=30).read())
            img.paste(Image.open(f).convert('RGB'), ((tx - tx0) * 256, (ty - ty0) * 256))
    a = np.array(img).astype(np.float32)
    H, W = a.shape[:2]
    ppm = 256 * 2 ** Z / (40075016.686 * math.cos(p))                         # pixels per metre

    def px(q):
        X, Y = tile(*q)
        return [(X - tx0) * 256, (Y - ty0) * 256]

    def fill(mask, pts, v=1):
        cv2.fillPoly(mask, [np.array([px(q) for q in pts], np.int32)], v)

    R, G, B = a[..., 0], a[..., 1], a[..., 2]
    lum = 0.3 * R + 0.59 * G + 0.11 * B
    k = int(round(1.5 * ppm)) | 1
    rough = np.sqrt(np.maximum(cv2.blur(lum * lum, (k, k)) - cv2.blur(lum, (k, k)) ** 2, 0))
    # On this photo canopy is dark and textured, greener than red but often bluish in shade; lawn is bright and smooth,
    # and a building's shadow on the ground is dark but smooth.
    canopy = ((G > R * 1.05) & (G > B * 0.72) & (lum > 28) & (lum < 108) & (rough > 2.6)).astype(np.uint8)
    canopy = cv2.morphologyEx(canopy, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))

    allowed = np.zeros((H, W), np.uint8)
    fill(allowed, ring)
    allowed = cv2.erode(allowed, np.ones((int(2 * ppm) | 1,) * 2, np.uint8))    # stay 1 m inside the boundary wall
    block = np.zeros((H, W), np.uint8)
    for b in d['buildings']:                                                     # the footprint and where its roof lands on the photo
        for t in (0, 0.5, 1):
            fill(block, [[q[0] - LEAN * b['h'] * t, q[1] - LEAN * b['h'] * t] for q in b['outer']])
    for ar in d['areas']:
        if ar['kind'] in ('pitch', 'track', 'swimming_pool', 'parking', 'motorcycle_parking'):
            for r in ar['outer']:
                fill(block, r)
    for r in d['roads']:
        if r['cls'] not in ('footway', 'path', 'steps', 'pedestrian', 'cycleway'):
            cv2.polylines(block, [np.array([px(q) for q in r['pts']], np.int32)], False, 1, int(7.5 * ppm))
    block = cv2.dilate(block, np.ones((int(3 * ppm) | 1,) * 2, np.uint8))
    ok = canopy * allowed * (1 - block)

    r = int(2.2 * ppm)
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1)).astype(np.float32)
    frac = cv2.filter2D(ok.astype(np.float32), -1, disc / disc.sum())
    have = [t['p'] for t in d['trees'] if t.get('src') != 'canopy'] + [f['p'] for f in d.get('furniture', []) if f['k'] == 'treepit']
    for row in d['treeRows']:
        for q0, q1 in zip(row['pts'], row['pts'][1:]):
            n = max(1, round(math.hypot(q1[0] - q0[0], q1[1] - q0[1]) / 7))
            have += [[q0[0] + (q1[0] - q0[0]) * i / n, q0[1] + (q1[1] - q0[1]) * i / n] for i in range(n)]
    taken = np.zeros((H, W), np.uint8)
    for q in have:
        X, Y = px(q)
        cv2.circle(taken, (int(X), int(Y)), int(4.5 * ppm), 1, -1)
    frac[taken > 0] = 0
    out = []
    while True:
        _, v, _, (X, Y) = cv2.minMaxLoc(frac)
        if v < 0.6:
            break
        n = 2 ** Z
        lon = (tx0 + X / 256) / n * 360 - 180
        lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (ty0 + Y / 256) / n))))
        q = [round((lon - lon0) * mlon, 1), round((lat - lat0) * mlat, 1)]
        out.append(q)
        gap = next((sp for (bx0, by0, bx1, by1), sp in SPARSE.get(campus, []) if bx0 <= q[0] <= bx1 and by0 <= q[1] <= by1), SPACING)
        cv2.circle(frac, (X, Y), int(gap * ppm), 0, -1)
    out.sort()
    dst = os.path.join(HERE, f'canopy_{campus}.json')
    with open(dst, 'w', encoding='utf-8') as f:
        json.dump({'src': 'tree canopy seen on the NLSC aerial photo (PHOTO2, 2024), one point per crown-sized patch; positions are good to a few metres, the count is approximate', 'trees': out}, f, separators=(',', ':'))
    print(campus, len(out), 'trees ->', dst)
    if len(sys.argv) > 2:                                                       # debug picture
        vis = np.array(img)
        vis[ok > 0] = (vis[ok > 0] * 0.5 + np.array([255, 0, 255]) * 0.5).astype(np.uint8)
        for q in out:
            X, Y = px(q)
            cv2.circle(vis, (int(X), int(Y)), 6, (255, 255, 0), 2)
        Image.fromarray(vis).save(sys.argv[2])


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'boai')
