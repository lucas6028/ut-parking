"""Convert raw Overpass JSON (tools/osm_raw/<campus>.json) into compact local-metre scene data.

Output: public/data/<campus>.json
  coordinates are metres in a local tangent plane: x = east, y = north, origin = campus centre.
  Heights follow OSM Simple 3D Buildings: height / min_height, else levels x floor height.
  Campus buildings get floors / materials from tools/overrides.json (each value carries a source).

Usage:  python tools/build_data.py            (both campuses)
"""
import json, math, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CAMPUSES = {'boai': 4793842, 'tianmu': 4791508}
DEFAULT_FLOOR_H = 3.3
CONTEXT_RADIUS = 260.0  # metres from the campus edge that we keep

sys.stdout.reconfigure(encoding='utf-8')


def metres_per_degree(lat):
    p = math.radians(lat)
    mlat = 111132.92 - 559.82 * math.cos(2 * p) + 1.175 * math.cos(4 * p)
    mlon = 111412.84 * math.cos(p) - 93.5 * math.cos(3 * p)
    return mlat, mlon


def num(v):
    if v is None:
        return None
    m = re.match(r'\s*(-?\d+(?:\.\d+)?)', str(v))
    return float(m.group(1)) if m else None


def ring_area(r):
    return sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r))) / 2


def close_ring(pts):
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts = pts[:-1]
    return pts


def assemble_rings(segments):
    """Join open way segments (lists of points) into closed rings."""
    segs = [list(s) for s in segments if len(s) >= 2]
    rings = []
    while segs:
        cur = segs.pop(0)
        changed = True
        while cur[0] != cur[-1] and changed:
            changed = False
            for i, s in enumerate(segs):
                if s[0] == cur[-1]:
                    cur += s[1:]
                elif s[-1] == cur[-1]:
                    cur += s[::-1][1:]
                elif s[-1] == cur[0]:
                    cur = s[:-1] + cur
                elif s[0] == cur[0]:
                    cur = s[::-1][:-1] + cur
                else:
                    continue
                segs.pop(i)
                changed = True
                break
        if cur[0] == cur[-1] and len(cur) >= 4:
            rings.append(cur)
    return rings


def point_in(pt, ring):
    x, y = pt
    c = False
    n = len(ring)
    for i in range(n):
        x1, y1 = ring[i]
        x2, y2 = ring[(i + 1) % n]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def seg_dist(p, a, b):
    ax, ay = a; bx, by = b; px, py = p
    dx, dy = bx - ax, by - ay
    L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def dist_to_rings(p, rings):
    if any(point_in(p, r) for r in rings):
        return 0.0
    return min(seg_dist(p, r[i], r[(i + 1) % len(r)]) for r in rings for i in range(len(r)))


def r2(v):
    return round(v, 2)


def clip_polyline(pts, box):
    """Liang-Barsky clip of a polyline to box (x0, y0, x1, y1); returns a list of pieces."""
    x0, y0, x1, y1 = box
    pieces, cur = [], []
    for a, b in zip(pts, pts[1:]):
        dx, dy = b[0] - a[0], b[1] - a[1]
        t0, t1, ok = 0.0, 1.0, True
        for p_, q_ in ((-dx, a[0] - x0), (dx, x1 - a[0]), (-dy, a[1] - y0), (dy, y1 - a[1])):
            if p_ == 0:
                if q_ < 0:
                    ok = False
                continue
            r = q_ / p_
            if p_ < 0:
                t0 = max(t0, r)
            else:
                t1 = min(t1, r)
        if not ok or t0 > t1:
            if cur:
                pieces.append(cur); cur = []
            continue
        A = [r2(a[0] + t0 * dx), r2(a[1] + t0 * dy)]
        B = [r2(a[0] + t1 * dx), r2(a[1] + t1 * dy)]
        if not cur:
            cur = [A]
        elif cur[-1] != A:
            pieces.append(cur); cur = [A]
        cur.append(B)
        if t1 < 1.0:
            pieces.append(cur); cur = []
    if cur:
        pieces.append(cur)
    return [pc for pc in pieces if len(pc) >= 2]


def build(campus):
    raw = json.load(open(os.path.join(HERE, 'osm_raw', f'{campus}.json'), encoding='utf-8'))
    els = raw['elements']
    overrides = json.load(open(os.path.join(HERE, 'overrides.json'), encoding='utf-8')).get(campus, {})

    camp = next(e for e in els if e['type'] == 'relation' and e['id'] == CAMPUSES[campus])
    b = camp['bounds']
    lat0 = (b['minlat'] + b['maxlat']) / 2
    lon0 = (b['minlon'] + b['maxlon']) / 2
    mlat, mlon = metres_per_degree(lat0)

    def P(g):
        return [r2((g['lon'] - lon0) * mlon), r2((g['lat'] - lat0) * mlat)]

    def geom_of(e):
        """Return (outer_rings, inner_rings) for a way or multipolygon relation, or (None, None) if not areal."""
        if e['type'] == 'way':
            pts = [tuple(P(g)) for g in e.get('geometry', [])]
            if len(pts) >= 4 and pts[0] == pts[-1]:
                return [pts], []
            return None, None
        if e['type'] == 'relation':
            outs = [[tuple(P(g)) for g in m['geometry']] for m in e.get('members', []) if m.get('role') in ('outer', '') and m.get('geometry')]
            ins = [[tuple(P(g)) for g in m['geometry']] for m in e.get('members', []) if m.get('role') == 'inner' and m.get('geometry')]
            return assemble_rings(outs), assemble_rings(ins)
        return None, None

    def norm(r, ccw=True):
        r = [list(p) for p in close_ring(r)]
        a = ring_area(r)
        if (a < 0) == ccw:
            r = r[::-1]
        return r

    campus_outer, _ = geom_of(camp)
    campus_rings = [norm(r) for r in campus_outer]
    cx_ = [p[0] for r in campus_rings for p in r]; cy_ = [p[1] for r in campus_rings for p in r]
    BOX = (min(cx_) - CONTEXT_RADIUS, min(cy_) - CONTEXT_RADIUS, max(cx_) + CONTEXT_RADIUS, max(cy_) + CONTEXT_RADIUS)

    def where(rings):
        c = rings[0]
        cx = sum(p[0] for p in c) / len(c)
        cy = sum(p[1] for p in c) / len(c)
        d = dist_to_rings((cx, cy), campus_rings)
        return d, [cx, cy]

    out = {
        'campus': campus, 'origin': {'lat': lat0, 'lon': lon0},
        'campusRings': campus_rings, 'buildings': [], 'roads': [], 'areas': [], 'trees': [], 'treeRows': [],
        'barriers': [], 'points': [],
        'attribution': '© OpenStreetMap contributors (ODbL)',
    }

    # --- buildings ---------------------------------------------------------
    blds, parts = [], []
    for e in els:
        t = e.get('tags', {})
        if 'building' not in t and 'building:part' not in t:
            continue
        if t.get('location') == 'underground' or t.get('layer', '0').startswith('-'):
            continue
        outer, inner = geom_of(e)
        if not outer:
            continue
        rec = {'e': e, 't': t, 'outer': outer, 'inner': inner}
        (parts if 'building:part' in t and 'building' not in t else blds).append(rec)

    def centroid(r):
        return (sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r))

    for bl in blds:
        bl['hasParts'] = any(point_in(centroid(p['outer'][0]), bl['outer'][0]) for p in parts)

    for rec in blds + parts:
        e, t = rec['e'], rec['t']
        if rec.get('hasParts'):
            continue  # Simple 3D Buildings: an outline with parts is represented by its parts only
        key = e['type'][0] + str(e['id'])
        d, c = where(rec['outer'])
        if d > CONTEXT_RADIUS:
            continue
        ov = overrides.get(key, {})
        if isinstance(ov.get('outline'), dict):  # a surveyed footprint replaces the OSM one (and its centre)
            rec['outer'] = [[tuple(p) for p in ov['outline']['v']]] + rec['outer'][1:]
            d, c = where(rec['outer'])
        floors = ov.get('floors', {}).get('v') if isinstance(ov.get('floors'), dict) else None
        levels = num(t.get('building:levels'))
        floor_h = ov.get('floorH', {}).get('v', DEFAULT_FLOOR_H) if isinstance(ov.get('floorH'), dict) else DEFAULT_FLOOR_H
        height = num(t.get('height'))
        h_src = 'osm:height' if height else None
        if floors is not None:
            levels = floors
            h_src = ov['floors'].get('src', 'override')
        elif levels is not None:
            h_src = 'osm:building:levels'
        if height is None or floors is not None:
            if levels is None:
                ty = t.get('building', 'yes')
                levels = {'house': 3, 'residential': 5, 'apartments': 7, 'garage': 1, 'roof': 1, 'kiosk': 1, 'shed': 1,
                          'commercial': 6, 'office': 8, 'civic': 4, 'government': 5, 'school': 4, 'university': 5}.get(ty, 4)
                h_src = 'estimate:type-default'
            roof_levels = num(t.get('roof:levels')) or 0
            height = levels * floor_h + roof_levels * floor_h * 0.6 + (ov.get('parapet', {}).get('v', 1.1) if isinstance(ov.get('parapet'), dict) else 1.1)
        if isinstance(ov.get('height'), dict):
            height = ov['height']['v']; h_src = ov['height'].get('src', 'override')
            levels = max(1, round((height - 1.1) / floor_h))
        min_h = num(t.get('min_height'))
        if min_h is None and t.get('building:min_level'):
            min_h = num(t.get('building:min_level')) * floor_h
        out['buildings'].append({
            'id': key, 'name': ov.get('rename') or t.get('name', ''), 'type': t.get('building') or 'part',
            'outer': norm(rec['outer'][0]), 'holes': [norm(r, ccw=False) for r in rec['inner']] + [norm(r, ccw=False) for r in rec['outer'][1:] if False],
            'extraOuter': [norm(r) for r in rec['outer'][1:]],
            'h': r2(height), 'minH': r2(min_h or 0), 'levels': levels, 'floorH': floor_h, 'hSrc': h_src,
            'roof': {'shape': t.get('roof:shape', ''), 'h': num(t.get('roof:height')), 'colour': t.get('roof:colour', '')},
            'colour': t.get('building:colour', ''), 'material': t.get('building:material', ''),
            'zone': 'campus' if d == 0 else ('near' if d < 70 else 'far'), 'dist': r2(d), 'c': [r2(c[0]), r2(c[1])],
            'style': ov.get('style', {}).get('v') if isinstance(ov.get('style'), dict) else None,
            'ov': {k: v for k, v in ov.items() if k not in ('floors', 'floorH', 'height', 'style', 'outline')},
            'historic': t.get('historic', '') or t.get('heritage', ''),
        })

    # --- linear and areal features ----------------------------------------
    AREA_KEYS = ('leisure', 'landuse', 'amenity', 'natural', 'man_made', 'area:highway', 'surface')
    for e in els:
        t = e.get('tags', {})
        if e['type'] == 'node':
            p = P(e)
            if dist_to_rings(tuple(p), campus_rings) > CONTEXT_RADIUS:
                continue
            if t.get('natural') == 'tree':
                out['trees'].append({'p': p, 'genus': t.get('genus', ''), 'species': t.get('species', ''), 'h': num(t.get('height'))})
            elif any(k in t for k in ('highway', 'amenity', 'barrier')):
                kind = t.get('highway') or t.get('amenity') or t.get('barrier')
                if kind in ('crossing', 'traffic_signals', 'bus_stop', 'street_lamp', 'stop', 'give_way', 'bench',
                            'bicycle_parking', 'fire_hydrant', 'waste_basket', 'vending_machine', 'post_box', 'gate',
                            'parking_entrance', 'fountain', 'drinking_water', 'toilets', 'atm', 'motorcycle_parking', 'parking'):
                    out['points'].append({'kind': kind, 'p': p, 'crossing': t.get('crossing', ''), 'name': t.get('name', '')})
            continue
        if 'building' in t or 'building:part' in t:
            continue
        if e['type'] == 'way' and 'highway' in t and t.get('area') != 'yes':
            if t.get('tunnel') in ('yes', 'building_passage') or t.get('layer', '0').startswith('-'):
                continue
            pts = [P(g) for g in e.get('geometry', [])]
            if len(pts) < 2:
                continue
            for k_, piece in enumerate(clip_polyline(pts, BOX)):
              out['roads'].append({
                'id': 'w' + str(e['id']) + ('' if k_ == 0 else f'_{k_}'), 'cls': t['highway'], 'pts': piece, 'name': t.get('name', ''),
                'lanes': num(t.get('lanes')), 'width': num(t.get('width')), 'oneway': t.get('oneway', 'no'),
                'service': t.get('service', ''), 'bridge': t.get('bridge', ''), 'layer': num(t.get('layer')) or 0,
                'footway': t.get('footway', ''), 'sidewalk': t.get('sidewalk', ''), 'surface': t.get('surface', ''),
              })
            continue
        if e['type'] == 'way' and t.get('natural') == 'tree_row':
            for piece in clip_polyline([P(g) for g in e.get('geometry', [])], BOX):
                out['treeRows'].append({'pts': piece})
            continue
        if e['type'] == 'way' and 'barrier' in t and not (e.get('geometry') and e['geometry'][0] == e['geometry'][-1] and t['barrier'] not in ('wall', 'fence', 'hedge', 'retaining_wall')):
            for piece in clip_polyline([P(g) for g in e.get('geometry', [])], BOX):
                out['barriers'].append({'kind': t['barrier'], 'pts': piece, 'h': num(t.get('height')), 'material': t.get('material', '')})
            continue
        if e['type'] == 'way' and t.get('railway'):
            continue
        if any(k in t for k in AREA_KEYS) and t.get('amenity') != 'university':
            outer, inner = geom_of(e)
            if not outer:
                continue
            d, c = where(outer)
            if d > CONTEXT_RADIUS:
                continue
            kind = t.get('leisure') or t.get('landuse') or t.get('amenity') or t.get('natural') or t.get('man_made') or t.get('area:highway') or 'surface'
            out['areas'].append({
                'id': e['type'][0] + str(e['id']), 'kind': kind, 'sport': t.get('sport', ''), 'surface': t.get('surface', ''),
                'name': t.get('name', ''), 'outer': [norm(r) for r in outer], 'holes': [norm(r, ccw=False) for r in inner],
                'layer': num(t.get('layer')) or 0,
            })

    # measured heights + terrain (tools/elevation.py) and surveyed street furniture (tools/sidewalk.py)
    ep = os.path.join(HERE, 'cache', f'elev_{campus}.json')
    if os.path.exists(ep):
        elev = json.load(open(ep, encoding='utf-8'))
        out['terrain'] = elev['terrain']
        # calibrate the storey height on buildings that have both OSM levels and a reliable LiDAR height,
        # then use it for OSM-levels buildings the 20 m grid cannot resolve
        pairs = []
        for bl in out['buildings']:
            rec = elev['buildings'].get(bl['id']) or {}
            if str(bl['hSrc']).startswith('osm:building:levels') and bl['levels'] and rec.get('h') and rec.get('n', 0) >= 6:
                pairs.append((rec['h'] - 1.1) / bl['levels'])
        floor_cal = sorted(pairs)[len(pairs) // 2] if len(pairs) >= 5 else None
        out['calibration'] = {'storeyH': round(floor_cal, 2) if floor_cal else None, 'n': len(pairs)}
        print(f"  {campus}: calibrated storey height {out['calibration']['storeyH']} m from {len(pairs)} buildings")
        for bl in out['buildings']:
            rec = elev['buildings'].get(bl['id'])
            if not rec:
                continue
            bl['ground'] = rec.get('ground') or 0
            underground = bl['style'] in ('green_roof',)
            if rec.get('h') and rec.get('n', 0) >= 6 and not underground and rec['h'] > 2.5:
                known_levels = bl['hSrc'] in ('osm:building:levels', 'osm:height') or str(bl['hSrc']).startswith(('osm', 'ut:intl'))
                bl['h'] = rec['h']
                bl['hSrc'] = 'lidar:nDSM'
                if not known_levels:
                    bl['levels'] = max(1, round((rec['h'] - 1.2) / 3.5))
        if floor_cal:
            for bl in out['buildings']:
                if str(bl['hSrc']).startswith('osm:building:levels') and bl['levels']:
                    bl['h'] = r2(bl['levels'] * floor_cal + 1.1)
                    bl['floorH'] = r2(floor_cal)
                    bl['hSrc'] = 'osm:levels x lidar-calibrated storey'
    # trees seen on the aerial photo where OSM maps none (tools/canopy.py)
    cp = os.path.join(HERE, f'canopy_{campus}.json')
    if os.path.exists(cp):
        out['trees'] += [{'p': p_, 'genus': '', 'species': '', 'h': None, 'src': 'canopy'} for p_ in json.load(open(cp, encoding='utf-8'))['trees']]
    fp = os.path.join(HERE, 'cache', f'furniture_{campus}.json')
    if os.path.exists(fp):
        out['furniture'] = json.load(open(fp, encoding='utf-8'))

    # extent of everything kept, for ground plane sizing
    out['extent'] = [r2(v) for v in BOX]  # (also written before the elevation step reads it)

    os.makedirs(os.path.join(ROOT, 'public', 'data'), exist_ok=True)
    path = os.path.join(ROOT, 'public', 'data', f'{campus}.json')
    json.dump(out, open(path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    zones = {}
    for bl in out['buildings']:
        zones[bl['zone']] = zones.get(bl['zone'], 0) + 1
    print(f"{campus}: buildings {len(out['buildings'])} {zones}, roads {len(out['roads'])}, areas {len(out['areas'])}, "
          f"trees {len(out['trees'])}, treeRows {len(out['treeRows'])}, barriers {len(out['barriers'])}, points {len(out['points'])}, "
          f"extent {out['extent']}, {os.path.getsize(path)//1024} KB")
    for bl in out['buildings']:
        if bl['zone'] == 'campus':
            print(f"   {bl['id']:<12} {bl['name']:<10} h={bl['h']:<6} levels={bl['levels']} src={bl['hSrc']} style={bl['style']}")


if __name__ == '__main__':
    for c in (sys.argv[1:] or CAMPUSES):
        build(c)
