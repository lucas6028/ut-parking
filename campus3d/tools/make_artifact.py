"""Turn a built page into an artifact page (no doctype/html/head/body wrappers) and list files to publish.

    python tools/make_artifact.py            # dist/index.html   -> dist/artifact.html + dist/artifact_files.json
    python tools/make_artifact.py visitor    # dist/visitor.html -> dist/artifact_visitor.html + dist/artifact_visitor_files.json

The files map is {published path: path relative to dist}.
"""
import json, os, re, sys

DIST = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'dist')
PAGE = sys.argv[1] if len(sys.argv) > 1 else 'index'
OUT_HTML = 'artifact.html' if PAGE == 'index' else f'artifact_{PAGE}.html'
OUT_FILES = 'artifact_files.json' if PAGE == 'index' else f'artifact_{PAGE}_files.json'
# data the page never fetches (the visitor page only shows 天母)
SKIP_DATA = {'visitor': {'data/boai.json'}}.get(PAGE, set())

html = open(os.path.join(DIST, f'{PAGE}.html'), encoding='utf-8').read()

head = re.search(r'<head>(.*)</head>', html, re.S).group(1)
body = re.search(r'<body>(.*)</body>', html, re.S).group(1)
keep = []
for tag in re.findall(r'<title>.*?</title>|<meta name="claude:[^>]*>|<link [^>]*>|<style>.*?</style>|<script[^>]*>.*?</script>', head, re.S):
    keep.append(tag)
page = '\n'.join(keep) + '\n' + body.strip() + '\n'
open(os.path.join(DIST, OUT_HTML), 'w', encoding='utf-8').write(page)

files = {}
for root, _, names in os.walk(DIST):
    for n in names:
        rel = os.path.relpath(os.path.join(root, n), DIST).replace('\\', '/')
        if '/' not in rel or rel.endswith('.hdr') or rel in SKIP_DATA:
            continue  # pages and file lists live at the top level; only subfolders are published
        files[rel] = rel
json.dump(files, open(os.path.join(DIST, OUT_FILES), 'w'), indent=0)
total = sum(os.path.getsize(os.path.join(DIST, f)) for f in files)
print(len(files), 'files', round(total / 1e6, 2), 'MB')
print(json.dumps(files, separators=(',', ':')))
