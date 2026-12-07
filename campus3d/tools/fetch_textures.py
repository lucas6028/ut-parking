"""Download CC0 PBR textures + one HDRI from Poly Haven into public/tex (re-encoded smaller).

Poly Haven assets are CC0 (public domain); we still credit them in the page.
Maps kept per material: diff (sRGB colour), nor_gl (OpenGL normal), arm (AO / roughness / metal).
"""
import io, json, os, sys, urllib.request
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), 'public', 'tex')
os.makedirs(OUT, exist_ok=True)

TEXTURES = {
    # key in app        : poly haven asset id
    'asphalt':            'asphalt_02',
    'track':              'rubberized_track',
    'pavers':             'granite_tile',
    'plaza':              'grey_tiles',
    'grass':              'sparse_grass',
    'brick':              'large_red_bricks',
    'facade_tile':        'long_white_tiles',
    'concrete_tile':      'concrete_wall_004',
    'plaster':            'white_stucco',
    'mosaic':             'blue_floor_tiles_01',
    'roof_concrete':      'concrete_floor_worn_001',
    'clay_roof':          'clay_roof_tiles_02',
    'wood':               'fine_grained_wood',
    'bark':               'japanese_camphor_bark',
    'palm_bark':          'palm_bark',
    'leaf_litter':        'forest_leaves_02',
    'metal':              'box_profile_metal_sheet',
    'roof_tile':          'anti_skid_tiles',
}
HDRI = 'kloofendal_48d_partly_cloudy_puresky'
UA = {'User-Agent': 'utaipei-campus3d/0.1 (course project)'}


def get(url, tries=4):
    for i in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90).read()
        except Exception as ex:  # flaky CDN reads: retry a few times
            if i == tries - 1:
                raise
            print('  retry', url.rsplit('/', 1)[-1], ex)


def save_jpg(data, path, size, quality):
    im = Image.open(io.BytesIO(data)).convert('RGB')
    if im.size[0] != size:
        im = im.resize((size, size), Image.LANCZOS)
    im.save(path, 'JPEG', quality=quality, optimize=True)


def main():
    credits = {}
    for key, asset in TEXTURES.items():
        files = json.loads(get(f'https://api.polyhaven.com/files/{asset}'))
        for mp, size, q in (('Diffuse', 1024, 84), ('nor_gl', 1024, 88), ('arm', 512, 85)):
            node = files.get(mp)
            if not node:
                print('  missing', asset, mp); continue
            url = node['1k']['jpg']['url']
            name = {'Diffuse': 'diff', 'nor_gl': 'nor', 'arm': 'arm'}[mp]
            dst = os.path.join(OUT, f'{key}_{name}.jpg')
            if not os.path.exists(dst):
                save_jpg(get(url), dst, size, q)
        credits[key] = f'https://polyhaven.com/a/{asset}'
        print('ok', key, asset)
    hdr = os.path.join(OUT, 'sky_1k.hdr')
    if not os.path.exists(hdr):
        files = json.loads(get(f'https://api.polyhaven.com/files/{HDRI}'))
        open(hdr, 'wb').write(get(files['hdri']['1k']['hdr']['url']))
    credits['sky'] = f'https://polyhaven.com/a/{HDRI}'
    json.dump(credits, open(os.path.join(OUT, 'credits.json'), 'w'), indent=1)
    total = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
    print('total MB', round(total / 1e6, 2))


if __name__ == '__main__':
    sys.exit(main())
