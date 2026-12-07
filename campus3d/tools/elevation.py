"""Measured heights and terrain from the national LiDAR elevation models.

Source: 內政部 20 m DSM / DEM (2025 release, LiDAR flown 2021-2022), TWD97 TM2 (EPSG:3826), TWVD2001 heights,
政府資料開放授權條款第1版. Download the two Taipei zips into tools/cache/elev/ (see README).

For every building footprint we sample nDSM = DSM - DEM inside the outline and keep a robust upper value as the
roof height. The 20 m grid is coarse, so a value is only trusted when several samples sit well inside the
footprint; the script reports how well that matches buildings whose height OSM already knows.

Writes tools/cache/elev_<campus>.json: {terrain: {...}, buildings: {osm id: {h, n, ground}}}
"""
import json, math, os, sys, zipfile
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ELEV = os.path.join(HERE, 'cache', 'elev')
sys.stdout.reconfigure(encoding='utf-8')

# ---- TWD97 TM2 (GRS80, lon0 121E, k0 0.9999, FE 250 km) ---------------------------------
A_ = 6378137.0
F_ = 1 / 298.257222101
E2 = 2 * F_ - F_ * F_
EP2 = E2 / (1 - E2)
PCT = float(os.environ.get("ELEV_PCT", 90))
K0, LON0, FE = 0.9999, math.radians(121.0), 250000.0


def to_tm2(lat, lon):
    p, l = math.radians(lat), math.radians(lon)
    N = A_ / math.sqrt(1 - E2 * math.sin(p) ** 2)
    T = math.tan(p) ** 2
    C = EP2 * math.cos(p) ** 2
    A = (l - LON0) * math.cos(p)
    M = A_ * ((1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256) * p
              - (3 * E2 / 8 + 3 * E2 ** 2 / 32 + 45 * E2 ** 3 / 1024) * math.sin(2 * p)
              + (15 * E2 ** 2 / 256 + 45 * E2 ** 3 / 1024) * math.sin(4 * p)
              - (35 * E2 ** 3 / 3072) * math.sin(6 * p))
    x = K0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * EP2) * A ** 5 / 120)
    y = K0 * (M + N * math.tan(p) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24
                                      + (61 - 58 * T + T * T + 600 * C - 330 * EP2) * A ** 6 / 720))
    return FE + x, y


def metres_per_degree(lat):
    p = math.radians(lat)
    return 111132.92 - 559.82 * math.cos(2 * p) + 1.175 * math.cos(4 * p), 111412.84 * math.cos(p) - 93.5 * math.cos(3 * p)


# ---- grids -------------------------------------------------------------------------------------
class Grid:
    """All 20 m sheets of one product merged into a dict, with bilinear sampling."""

    def __init__(self, zpath, bbox):
        e0, n0, e1, n1 = bbox
        self.v = {}
        z = zipfile.ZipFile(zpath)
        for name in z.namelist():
            if not name.endswith('.grd'):
                continue
            lines = z.read(name).decode('ascii', 'replace').split()
            arr = np.array(lines, dtype=float).reshape(-1, 3)
            if arr[:, 0].max() < e0 - 40 or arr[:, 0].min() > e1 + 40 or arr[:, 1].max() < n0 - 40 or arr[:, 1].min() > n1 + 40:
                continue
            for E, N, H in arr:
                self.v[(int(round(E)), int(round(N)))] = H
        if not self.v:
            raise SystemExit(f'no sheet of {zpath} covers {bbox}')

    def at(self, E, N):
        e0 = math.floor(E / 20) * 20, math.floor(N / 20) * 20
        ex, nx = int(e0[0]), int(e0[1])
        fx, fy = (E - ex) / 20, (N - nx) / 20
        q = [self.v.get((ex + dx, nx + dy)) for dx, dy in ((0, 0), (20, 0), (0, 20), (20, 20))]
        if any(v is None for v in q):
            vals = [v for v in q if v is not None]
            return sum(vals) / len(vals) if vals else None
        return (q[0] * (1 - fx) * (1 - fy) + q[1] * fx * (1 - fy) + q[2] * (1 - fx) * fy + q[3] * fx * fy)


def point_in(p, ring):
    x, y = p
    c = False
    for i in range(len(ring)):
        x1, y1 = ring[i]; x2, y2 = ring[(i + 1) % len(ring)]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def edge_dist(p, ring):
    best = 1e9
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = dx * dx + dy * dy
        t = 0 if L == 0 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L))
        best = min(best, math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy))
    return best


def run(campus):
    data = json.load(open(os.path.join(HERE, '..', 'public', 'data', f'{campus}.json'), encoding='utf-8'))
    lat0, lon0 = data['origin']['lat'], data['origin']['lon']
    mlat, mlon = metres_per_degree(lat0)
    tm = lambda x, n: to_tm2(lat0 + n / mlat, lon0 + x / mlon)
    x0, n0, x1, n1 = data['extent']
    corners = [tm(x, n) for x in (x0 - 60, x1 + 60) for n in (n0 - 60, n1 + 60)]
    bbox = (min(c[0] for c in corners), min(c[1] for c in corners), max(c[0] for c in corners), max(c[1] for c in corners))
    dsm = Grid(os.path.join(ELEV, 'tpe_dsm.zip'), bbox)
    dem = Grid(os.path.join(ELEV, 'tpe_dem.zip'), bbox)

    # terrain: DEM resampled to 10 m in local metres, stored relative to the campus-centre ground level
    step = 10.0
    base = dem.at(*tm(0, 0))
    cols = int((x1 - x0) / step) + 1
    rows = int((n1 - n0) / step) + 1
    h = []
    for j in range(rows):
        for i in range(cols):
            v = dem.at(*tm(x0 + i * step, n0 + j * step))
            h.append(round((v if v is not None else base) - base, 2))
    terrain = {'x0': x0, 'n0': n0, 'step': step, 'cols': cols, 'rows': rows, 'h': h, 'base': round(base, 2),
               'src': '內政部 20m DEM (2025)'}
    print(f'{campus}: ground at centre {base:.2f} m TWVD2001; terrain range {min(h):+.2f} .. {max(h):+.2f} m')

    out = {}
    checks = []
    for b in data['buildings']:
        ring = b['outer']
        xs = [p[0] for p in ring]; ns = [p[1] for p in ring]
        samples = []
        for gx in np.arange(min(xs), max(xs) + 0.01, 3.0):
            for gn in np.arange(min(ns), max(ns) + 0.01, 3.0):
                p = (gx, gn)
                if not point_in(p, ring) or any(point_in(p, h) for h in b.get('holes', [])):
                    continue
                d = min([edge_dist(p, ring)] + [edge_dist(p, h) for h in b.get('holes', [])])
                E, N = tm(gx, gn)
                s, g = dsm.at(E, N), dem.at(E, N)
                if s is None or g is None:
                    continue
                samples.append((d, s - g, g))
        ground = [g for _, _, g in samples]
        g_min = min(ground) - base if ground else None
        deep = [v for d, v, _ in samples if d >= 7]
        mid = [v for d, v, _ in samples if d >= 4]
        # samples at least 4 m inside the outline; the deepest ones alone can fall into unmapped courtyards
        use = mid if len(mid) >= 6 else deep if len(deep) >= 4 else []
        rec = {'ground': round(g_min, 2) if g_min is not None else None}
        if use:
            hgt = float(np.percentile(use, PCT))  # 20 m cells blur edges downwards, so an upper percentile tracks the main roof
            rec.update({'h': round(hgt, 1), 'n': len(use), 'deep': len(use) == len(deep)})
        out[b['id']] = rec
        if use and b['hSrc'] in ('osm:height', 'osm:building:levels'):
            checks.append((b['name'] or b['id'], b['h'], rec['h'], len(use)))
    if checks:
        err = [c[2] - c[1] for c in checks]
        print(f'  check vs OSM-known heights: n={len(err)}  median diff {np.median(err):+.1f} m  '
              f'median |diff| {np.median(np.abs(err)):.1f} m')
        for c in sorted(checks, key=lambda c: -abs(c[2] - c[1]))[:6]:
            print('    ', c)
    for b in data['buildings']:
        if b['zone'] == 'campus':
            print(f"   {b['id']:<12} {b['name']:<10} model {b['h']:>5}  lidar {out[b['id']].get('h')}  n={out[b['id']].get('n')}  ground {out[b['id']]['ground']}")
    json.dump({'terrain': terrain, 'buildings': out}, open(os.path.join(HERE, 'cache', f'elev_{campus}.json'), 'w', encoding='utf-8'))


if __name__ == '__main__':
    e, n = to_tm2(25.0354, 121.5137)
    print('sanity 博愛 TM2', round(e), round(n), '(expected about 301838 2769797)')
    for c in (sys.argv[1:] or ['boai', 'tianmu']):
        run(c)
