import json, sys, urllib.request, urllib.parse, time, math
camp = {
  'boai':   {'rel': 4793842, 'bb': (25.0353848, 121.512644, 25.0372612, 121.5149414), 'm': 160},
  'tianmu': {'rel': 4791508, 'bb': (25.1134063, 121.5339931, 25.1163749, 121.5375068), 'm': 140},
}
def pad(bb, m):
    dlat = m / 111320.0; dlon = m / (111320.0 * math.cos(math.radians((bb[0]+bb[2])/2)))
    return (bb[0]-dlat, bb[1]-dlon, bb[2]+dlat, bb[3]+dlon)
for k, c in camp.items():
    s, w, n, e = pad(c['bb'], c['m'])
    b = f'{s:.7f},{w:.7f},{n:.7f},{e:.7f}'
    q = f'''[out:json][timeout:120];
(
  relation({c['rel']});
  way["building"]({b}); relation["building"]({b});
  way["building:part"]({b});
  way["highway"]({b});
  way["leisure"]({b}); relation["leisure"]({b});
  way["landuse"]({b}); way["amenity"]({b}); way["natural"]({b}); node["natural"="tree"]({b});
  way["barrier"]({b}); way["man_made"]({b}); way["area:highway"]({b});
  node["highway"]({b}); node["amenity"]({b});
  way["railway"]({b});
);
out geom;'''
    d = None
    for attempt in range(6):
        ep = ['https://overpass.kumi.systems/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'][attempt % 3]
        try:
            req = urllib.request.Request(ep, data=urllib.parse.urlencode({'data': q}).encode(), headers={'User-Agent': 'ut-parking-course-project/0.1'})
            d = json.load(urllib.request.urlopen(req, timeout=180)); print('  via', ep); break
        except Exception as ex:
            print('  fail', ep, ex); time.sleep(5)
    if d is None: sys.exit('overpass unavailable')
    d['_bbox'] = [s, w, n, e]
    json.dump(d, open(f'osm_raw/{k}.json', 'w', encoding='utf-8'), ensure_ascii=False)
    els = d['elements']
    from collections import Counter
    cnt = Counter()
    for el in els:
        t = el.get('tags', {})
        key = next((kk for kk in ('building','building:part','highway','leisure','landuse','amenity','natural','barrier','man_made','railway') if kk in t), 'other')
        cnt[(el['type'], key)] += 1
    print(k, 'bbox', d['_bbox'], 'elements', len(els))
    print('  ', dict(cnt))
    time.sleep(2)
