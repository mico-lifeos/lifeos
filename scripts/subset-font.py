import sys; sys.path.insert(0, sys.argv[1])
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset
src, out = sys.argv[2], sys.argv[3]
f = TTFont(src)
o = subset.Options(); o.flavor = 'woff2'; o.layout_features = ['kern', 'mark', 'mkmk', 'ccmp', 'locl', 'calt', 'case', 'tnum', 'pnum', 'cv10', 'ss07', 'ss08', 'frac', 'numr', 'dnom']
o.name_IDs = ['*']; o.notdef_outline = True; o.hinting = False
s = subset.Subsetter(o)
u = list(range(0x20, 0x7f)) + list(range(0xa0, 0x180)) + [0x2013, 0x2014, 0x2018, 0x2019, 0x201a, 0x201c, 0x201d, 0x201e, 0x2020, 0x2022, 0x2026, 0x2030, 0x2032, 0x2033, 0x2039, 0x203a, 0x20ac, 0x20b1, 0x2122, 0x2190, 0x2191, 0x2192, 0x2193, 0x2212, 0x2248, 0x2260, 0x2264, 0x2265, 0x2713, 0x2009, 0x200a, 0x202f, 0x2318]
s.populate(unicodes=u); s.subset(f)
f = instancer.instantiateVariableFont(f, {'wght': (300, 400, 700)}); f.flavor = 'woff2'; f.save(out)
import os; print(os.path.getsize(out), len(f.getBestCmap()))
