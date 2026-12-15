"""Build assets/fonts/noto-serif-tc-700.woff2: Noto Serif TC Bold cut down to the characters this site's own text uses
(headings are set in it; see site.css). Re-run after adding heading text with new characters, or they fall back to the
system font.
usage: python tools/make_font.py path/to/NotoSerifTC[wght].ttf     (needs: pip install fonttools brotli)
Source font: https://github.com/google/fonts/tree/main/ofl/notoseriftc (SIL Open Font License, see assets/fonts/OFL.txt)."""
import glob, io, os, sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

here = os.path.dirname(os.path.abspath(__file__)); app = os.path.join(here, '..')
chars = set(map(chr, range(0x20, 0x7f))) | set('，。、；：？！「」（）《》～…—·　％＋')
for p in glob.glob(os.path.join(app, '*.html')) + glob.glob(os.path.join(app, 'assets', '*.js')):
    chars |= {c for c in io.open(p, encoding='utf-8').read() if ord(c) > 0x7f}
font = instancer.instantiateVariableFont(TTFont(sys.argv[1]), {'wght': 700})
opt = subset.Options(); opt.flavor = 'woff2'; opt.layout_features = ['*']; opt.name_IDs = [1, 2, 4, 6, 13, 14]
s = subset.Subsetter(opt); s.populate(text=''.join(sorted(chars))); s.subset(font)
dst = os.path.join(app, 'assets', 'fonts', 'noto-serif-tc-700.woff2')
font.flavor = 'woff2'; font.save(dst)
have = set(map(chr, TTFont(dst).getBestCmap()))
print(len(chars), 'characters asked,', len(chars - have), 'not in the font:', ''.join(sorted(chars - have))[:40], '|', os.path.getsize(dst), 'bytes')
