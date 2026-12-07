"""Surveyed street furniture from 臺北市政府工務局新建工程處「臺北市人行道固定設施物」(data.taipei, TWD97 / EPSG:3826,
政府資料開放授權條款第1版): tree pits, planters, lamp posts, signal poles, traffic signs, bus-stop signs and shelters,
hydrants, utility poles, bollards, post boxes, parking meters, benches, scooter / bicycle parking areas.

Reads the five JSON downloads in tools/cache/sidewalk/ and writes tools/cache/furniture_<campus>.json in the same
local metre frame as public/data/<campus>.json (x = east, y = north from the campus centre).
"""
import json, math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from elevation import to_tm2, metres_per_degree  # noqa: E402

sys.stdout.reconfigure(encoding='utf-8')
SRC = os.path.join(HERE, 'cache', 'sidewalk')
FILES = ['treepit', 'poles', 'parking', 'otherpt', 'otherpoly']
KIND = {
    '樹穴': 'treepit', '花圃': 'planter', '燈桿': 'lamp', '號誌': 'signal', '標誌': 'sign', '標示牌': 'signboard',
    '站牌': 'busstop', '候車亭': 'shelter', '電力桿': 'utility', '電信桿': 'utility', '立式消防栓': 'hydrant', '消防栓': 'hydrant_flush',
    '停車阻': 'bollard', '墩柱': 'bollard', '車阻': 'bollard', '郵筒': 'postbox', '停車計時器': 'meter', '座椅': 'bench', '候車座椅': 'bench',
    '電話亭': 'phonebooth', '機車停車區': 'scooterpark', '機車停車彎': 'scooterpark', '自行車架': 'bikerack', '汽車停車彎': 'carbay',
    '汽車停車區': 'carbay', '垃圾桶': 'bin', '資源回收箱': 'recycle', '反光鏡': 'mirror', '監測系統': 'camera',
}


class Local:
    """TWD97 TM2 -> local metres around the campus origin (Newton inversion of the forward projection)."""

    def __init__(self, lat0, lon0):
        self.lat0, self.lon0 = lat0, lon0
        self.mlat, self.mlon = metres_per_degree(lat0)
        self.E0, self.N0 = to_tm2(lat0, lon0)
        d = 1e-4
        e1, n1 = to_tm2(lat0 + d, lon0); e2, n2 = to_tm2(lat0, lon0 + d)
        self.J = ((e1 - self.E0) / d, (e2 - self.E0) / d, (n1 - self.N0) / d, (n2 - self.N0) / d)  # dE/dlat, dE/dlon, dN/dlat, dN/dlon

    def __call__(self, E, N):
        lat, lon = self.lat0, self.lon0
        a, b, c, d = self.J
        det = a * d - b * c
        for _ in range(3):
            e, n = to_tm2(lat, lon)
            de, dn = E - e, N - n
            lat += (d * de - b * dn) / det
            lon += (-c * de + a * dn) / det
        return [round((lon - self.lon0) * self.mlon, 2), round((lat - self.lat0) * self.mlat, 2)]


def run(campus):
    data = json.load(open(os.path.join(HERE, '..', 'public', 'data', f'{campus}.json'), encoding='utf-8'))
    loc = Local(data['origin']['lat'], data['origin']['lon'])
    x0, n0, x1, n1 = data['extent']
    inside = lambda p: x0 <= p[0] <= x1 and n0 <= p[1] <= n1
    out = []
    for f in FILES:
        feats = json.loads(open(os.path.join(SRC, f + '.json'), 'rb').read().decode('utf-8-sig'))['features']
        for ft in feats:
            pr = ft.get('properties', {})
            name = pr.get('Name') or pr.get('NAME')
            kind = KIND.get(name)
            if not kind:
                continue
            g = ft.get('geometry') or {}
            if pr.get('X_3826') is None:
                continue
            c = loc(pr['X_3826'], pr['Y_3826'])
            if not inside(c):
                continue
            rec = {'k': kind, 'p': c}
            if g.get('type') in ('Polygon', 'MultiPolygon'):
                polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
                ring = polys[0][0]
                rec['ring'] = [loc(E, N) for E, N in ring[:-1] if True]
            out.append(rec)
    from collections import Counter
    print(campus, len(out), dict(Counter(r['k'] for r in out)))
    json.dump(out, open(os.path.join(HERE, 'cache', f'furniture_{campus}.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))


if __name__ == '__main__':
    for c in (sys.argv[1:] or ['boai', 'tianmu']):
        run(c)
