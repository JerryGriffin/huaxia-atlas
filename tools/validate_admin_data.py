# -*- coding: utf-8 -*-
"""Validate the annual historical administrative dataset.

The app filters CHGIS BEG_YR/END_YR in the browser, so the validator checks
both the raw file contract and the exact-year views that result from it.

Run:  python tools/validate_admin_data.py <project-root>
"""
import json
import os
import re
import sys

root = sys.argv[1] if len(sys.argv) > 1 else '.'
path = os.path.join(root, 'data', 'counties', 'annual.js')
parcels_path = os.path.join(root, 'data', 'counties', 'parcels-1911.js')

errors = []
warnings = []


def err(msg):
    errors.append(msg)


def warn(msg):
    warnings.append(msg)


def valid_ring(ring):
    if not isinstance(ring, list) or len(ring) < 4:
        return False
    if ring[0] != ring[-1]:
        return False
    for pt in ring:
        if not (isinstance(pt, list) and len(pt) == 2):
            return False
        x, y = pt
        if not (55 < x < 165 and -2 < y < 62):
            return False
    return True


def valid_g(g):
    if not isinstance(g, dict):
        return False
    t, c = g.get('t'), g.get('c')
    if t == 'Polygon':
        return isinstance(c, list) and len(c) >= 1 and all(valid_ring(r) for r in c)
    if t == 'MultiPolygon':
        return (isinstance(c, list) and len(c) >= 1 and
                all(isinstance(poly, list) and len(poly) >= 1 and all(valid_ring(r) for r in poly)
                    for poly in c))
    return False


def valid_xy(xy):
    return (isinstance(xy, list) and len(xy) == 2 and
            55 < xy[0] < 165 and -2 < xy[1] < 62)


def valid_dates(obj):
    b, e = obj.get('b'), obj.get('e')
    return isinstance(b, int) and isinstance(e, int) and b <= e and -1000 <= b <= 1912 and e <= 1912


def active(obj, year):
    return obj['b'] <= year <= obj['e']


def dedupe_seats(items):
    seen = set()
    out = []
    for f in items:
        key = (f.get('n'), f.get('k'), round(f['xy'][0], 4), round(f['xy'][1], 4))
        if key in seen:
            continue
        seen.add(key)
        out.append(f)
    return out


if not os.path.exists(path):
    print('MISSING', path)
    sys.exit(1)

src = open(path, encoding='utf-8').read()
m = re.search(r'window\.AtlasData\.annual=(\{.*\});', src, re.S)
if not m:
    print('annual assignment not found')
    sys.exit(1)
try:
    A = json.loads(m.group(1))
except Exception as exc:
    print('annual JSON parse failed:', exc)
    sys.exit(1)

print('annual.js', round(len(src) / 1024 / 1024, 2), 'MB')
print('top-level keys:', ', '.join(A.keys()))
if 'tgaz' in src.lower():
    err('TGAZ records found in annual.js (should be filtered out)')

seats = A.get('seats') or []
polys = A.get('prefPolys') or []
pref_seats = A.get('prefSeats') or []
print('seats', len(seats), '| prefPolys', len(polys), '| prefSeats', len(pref_seats))

if len(seats) != 10476:
    warn('seat record count differs from reference 10476: %d' % len(seats))
if len(polys) != 3927:
    warn('prefecture polygon count differs from reference 3927: %d' % len(polys))
if len(pref_seats) != 5867:
    warn('prefecture seat count differs from reference 5867: %d' % len(pref_seats))

for i, f in enumerate(seats):
    if not f.get('n'):
        err('seat %d missing name' % i)
    if not valid_xy(f.get('xy')):
        err('seat %r invalid xy' % f.get('n'))
    if not valid_dates(f):
        err('seat %r invalid dates' % f.get('n'))
    if 'g' in f:
        err('seat %r has polygon geometry' % f.get('n'))

for i, f in enumerate(pref_seats):
    if not valid_xy(f.get('xy')):
        err('prefSeat %r invalid xy' % f.get('n'))
    if not valid_dates(f):
        err('prefSeat %r invalid dates' % f.get('n'))
    if 'g' in f:
        err('prefSeat %r has polygon geometry' % f.get('n'))

for i, f in enumerate(polys):
    if not f.get('n'):
        err('pref polygon %d missing name' % i)
    if not valid_dates(f):
        err('pref polygon %r invalid dates' % f.get('n'))
    if not valid_xy(f.get('xy')):
        err('pref polygon %r invalid anchor' % f.get('n'))
    if not valid_g(f.get('g')):
        err('pref polygon %r malformed geometry' % f.get('n'))
    if not f.get('src'):
        err('pref polygon %r missing source' % f.get('n'))

slices = A.get('slices') or {}
for year, key in ((1820, '1820'), (1911, '1911')):
    s = slices.get(key)
    if not s:
        err('missing slice ' + key)
        continue
    counties = s.get('counties') or []
    print('slice', key, 'counties', len(counties))
    for c in counties:
        if 'g' in c:
            err('slice %s county %r has polygon geometry' % (key, c.get('n')))
    if not counties:
        err('empty slice ' + key)
    if 'bounds' in s:
        err('slice %s still embeds an old bounds layer' % key)

s1911 = slices.get('1911') or {}
if len(s1911.get('counties') or []) != 2154:
    err('1911 slice county count != 2154')
s1820 = slices.get('1820') or {}
if len(s1820.get('counties') or []) != 1859:
    err('1820 slice county count != 1859')

# Separate 1911 cell layer (cleaned by mapshaper)
if not os.path.exists(parcels_path):
    err('missing parcels-1911.js')
    parcel_data = None
else:
    psrc = open(parcels_path, encoding='utf-8').read()
    pm = re.search(r'window\.AtlasData\.parcels1911=(\{.*\});', psrc, re.S)
    if not pm:
        err('parcels1911 assignment not found')
        parcel_data = None
    else:
        try:
            parcel_data = json.loads(pm.group(1))
        except Exception as exc:
            err('parcels1911 JSON parse failed: %s' % exc)
            parcel_data = None
    if parcel_data:
        parcels = parcel_data.get('parcels') or []
        pref_cells = parcel_data.get('prefCells') or []
        print('parcels-1911.js', round(len(psrc) / 1024 / 1024, 2), 'MB',
              'parcels', len(parcels), 'prefCells', len(pref_cells))
        if len(parcels) != 1971:
            err('1911 parcel count != 1971')
        if len(pref_cells) != 392:
            err('1911 prefecture-cell count != 392')
        for b in parcels:
            if not valid_g(b.get('g')) or not b.get('n'):
                err('1911 parcel %r malformed' % b.get('n'))
            if 'g' in b and not valid_xy(b.get('xy')):
                err('1911 parcel %r invalid anchor' % b.get('n'))
        for b in pref_cells:
            if not valid_g(b.get('g')) or not b.get('n'):
                err('1911 pref-cell %r malformed' % b.get('n'))

        # Topology check: the cleaned county-cell coverage has no overlaps.
        try:
            from shapely.geometry import Polygon
            from shapely.ops import unary_union
            from shapely.strtree import STRtree

            def to_geom(g):
                if g['t'] == 'Polygon':
                    return Polygon(g['c'][0], g['c'][1:])
                return unary_union([Polygon(poly[0], poly[1:]) for poly in g['c']])

            gs = [to_geom(b['g']) for b in parcels]
            tree = STRtree(gs)
            overlap = 0
            for i, g in enumerate(gs):
                for j in tree.query(g):
                    j = int(j)
                    if j <= i:
                        continue
                    if g.intersection(gs[j]).area > 1e-7:
                        overlap += 1
            if overlap:
                err('1911 parcel coverage has %d overlapping pairs' % overlap)
            else:
                print('1911 parcel coverage: 0 overlapping pairs')

            pgs = [to_geom(b['g']) for b in pref_cells]
            ptree = STRtree(pgs)
            poverlap = 0
            for i, g in enumerate(pgs):
                for j in ptree.query(g):
                    j = int(j)
                    if j <= i:
                        continue
                    if g.intersection(pgs[j]).area > 1e-7:
                        poverlap += 1
            if poverlap:
                err('1911 pref-cell coverage has %d overlapping pairs' % poverlap)
            else:
                print('1911 pref-cell coverage: 0 overlapping pairs')
        except Exception as exc:
            warn('could not run Shapely overlap check: %s' % exc)

# The views the browser actually builds for selected years.
expected = {
    -221: (345, 4),
    742: (1493, 121),
    743: (1491, 121),
    800: (1437, 130),
    1820: (1858, 332),
    1850: (1463, 280),
    1910: (1518, 343),
    1911: (2153, 394),
}

print('\nyear   activeSeats  activePrefPolys')
for year, (exp_seats, exp_polys) in expected.items():
    if year == 1820:
        cs = slices['1820'].get('counties') or []
    elif year == 1911:
        cs = slices['1911'].get('counties') or []
    else:
        cs = [s for s in seats if active(s, year)]
    cs = dedupe_seats(cs)
    ps = [p for p in polys if active(p, year)]
    print('%-5d %11d %15d' % (year, len(cs), len(ps)))
    if len(cs) != exp_seats:
        err('%d active seats expected %d, got %d' % (year, exp_seats, len(cs)))
    if len(ps) != exp_polys:
        err('%d active pref polygons expected %d, got %d' % (year, exp_polys, len(ps)))

# This difference is the regression guard for "precision to the year": the
# old benchmark-year implementation could never produce it.
s742 = dedupe_seats([s for s in seats if active(s, 742)])
s743 = dedupe_seats([s for s in seats if active(s, 743)])
if len(s742) == len(s743):
    err('742 and 743 have the same seat count; annual filtering may be broken')

if warnings:
    print('\nWARNINGS:')
    for w in warnings[:20]:
        print(' ', w)
if errors:
    print('\nFAILED: %d error(s)' % len(errors))
    for e in errors[:80]:
        print(' ', e)
    sys.exit(1)

print('\nOK: annual historical dataset is structurally valid; historical counties are point-only.')
