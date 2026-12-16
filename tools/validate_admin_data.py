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
index_path = os.path.join(root, 'data', 'counties', 'annual-index.js')
annual_dir = os.path.join(root, 'data', 'counties', 'annual')
slices_path = os.path.join(annual_dir, 'slices.js')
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


if not os.path.exists(index_path):
    print('MISSING', index_path)
    sys.exit(1)

src = open(index_path, encoding='utf-8').read()
m = re.search(r'window\.AtlasData\.annualIndex=(\{.*\});', src, re.S)
if not m:
    print('annualIndex assignment not found')
    sys.exit(1)
try:
    IDX = json.loads(m.group(1))
except Exception as exc:
    print('annualIndex JSON parse failed:', exc)
    sys.exit(1)
print('annual-index.js', round(len(src) / 1024, 1), 'KB;',
      'range', IDX.get('range'), 'bucket', IDX.get('bucket'),
      'buckets', len(IDX.get('buckets') or []))
if 'tgaz' in src.lower():
    err('TGAZ records found in annual-index.js (should be filtered out)')

buckets = IDX.get('buckets') or []
if not buckets:
    err('annual index has no buckets')
if not os.path.isdir(annual_dir):
    err('missing annual chunk directory')
    chunks = {}
else:
    chunks = {}
    files = {}
    for name in os.listdir(annual_dir):
        if name.startswith('b') and name.endswith('.js'):
            files[name[:-3]] = os.path.join(annual_dir, name)
    expected_ids = {b['id'] for b in buckets}
    if set(files) != expected_ids:
        err('chunk files do not match index buckets: extra=%s missing=%s' % (
            sorted(set(files) - expected_ids), sorted(expected_ids - set(files))))
    total_bytes = 0
    for b in buckets:
        path = files.get(b['id'])
        if not path:
            continue
        text = open(path, encoding='utf-8').read()
        total_bytes += len(text)
        if 'tgaz' in text.lower():
            err('TGAZ records found in chunk ' + b['id'])
        cm = re.search(r'window\.AtlasData\.annualChunks\["?' + re.escape(b['id']) +
                       r'"?\]=(\{.*\});', text, re.S)
        if not cm:
            err('chunk assignment not found: ' + b['id'])
            continue
        try:
            chunk = json.loads(cm.group(1))
        except Exception as exc:
            err('chunk %s JSON parse failed: %s' % (b['id'], exc))
            continue
        chunks[b['id']] = chunk
        c_seats = chunk.get('seats') or []
        c_polys = chunk.get('prefPolys') or []
        c_pref_seats = chunk.get('prefSeats') or []
        if (len(c_seats), len(c_polys), len(c_pref_seats)) != (
                b.get('seats'), b.get('prefPolys'), b.get('prefSeats')):
            err('bucket %s counts differ from index: %s' % (
                b['id'], (len(c_seats), len(c_polys), len(c_pref_seats))))
        for group, label in ((c_seats, 'seat'), (c_pref_seats, 'prefSeat'), (c_polys, 'prefPoly')):
            for f in group:
                if not f.get('n'):
                    err('%s in %s missing name' % (label, b['id']))
                if not valid_dates(f):
                    err('%s %r in %s invalid dates' % (label, f.get('n'), b['id']))
                if not (f['b'] <= b['to'] and f['e'] >= b['from']):
                    err('%s %r in %s is outside its bucket years' % (label, f.get('n'), b['id']))
                if label != 'prefPoly':
                    if not valid_xy(f.get('xy')):
                        err('%s %r in %s invalid xy' % (label, f.get('n'), b['id']))
                    if 'g' in f:
                        err('%s %r in %s has polygon geometry' % (label, f.get('n'), b['id']))
                else:
                    if not valid_xy(f.get('xy')):
                        err('%s %r in %s invalid anchor' % (label, f.get('n'), b['id']))
                    if not valid_g(f.get('g')):
                        err('%s %r in %s malformed geometry' % (label, f.get('n'), b['id']))
                    if not f.get('src'):
                        err('%s %r in %s missing source' % (label, f.get('n'), b['id']))
        for s in c_seats:
            if 'pp' not in s or not isinstance(s.get('pp'), list):
                err('seat %r in %s is missing precomputed parent candidates' % (s.get('n'), b['id']))
                continue
            for idx in s['pp']:
                if not isinstance(idx, int) or idx < 0 or idx >= len(c_polys):
                    err('seat %r in %s has invalid parent index %r' % (s.get('n'), b['id'], idx))
    print('annual chunks:', len(chunks), 'files,', round(total_bytes / 1024 / 1024, 2), 'MB total')

seats = []
polys = []
pref_seats = []
for chunk in chunks.values():
    seats.extend(chunk.get('seats') or [])
    polys.extend(chunk.get('prefPolys') or [])
    pref_seats.extend(chunk.get('prefSeats') or [])


def uniq_count(items, key):
    return len({json.dumps(key(f), ensure_ascii=False, sort_keys=True) for f in items})


u_seats = uniq_count(seats, lambda f: [f.get('n'), f.get('k'), f.get('b'), f.get('e'), f.get('xy'), f.get('loc')])
u_polys = uniq_count(polys, lambda f: [f.get('n'), f.get('k'), f.get('b'), f.get('e'), f.get('xy'), f.get('src'), f.get('g')])
u_pref_seats = uniq_count(pref_seats, lambda f: [f.get('n'), f.get('k'), f.get('b'), f.get('e'), f.get('xy'), f.get('loc'), f.get('src')])
print('unique seats', u_seats, '| unique prefPolys', u_polys, '| unique prefSeats', u_pref_seats,
      '(exact duplicates in the source are collapsed by this count)')
if u_seats != 10476:
    warn('unique seat count differs from reference 10476: %d' % u_seats)
if u_polys != 3925:
    warn('unique prefecture polygon count differs from reference 3925: %d' % u_polys)
if u_pref_seats != 5867:
    warn('unique prefecture seat count differs from reference 5867: %d' % u_pref_seats)

if not os.path.exists(slices_path):
    err('missing slices.js')
    slices = {}
else:
    ssrc = open(slices_path, encoding='utf-8').read()
    sm = re.search(r'window\.AtlasData\.annualSlices=(\{.*\});', ssrc, re.S)
    if not sm:
        err('annualSlices assignment not found')
        slices = {}
    else:
        try:
            slices = json.loads(sm.group(1))
        except Exception as exc:
            err('annualSlices JSON parse failed: %s' % exc)
            slices = {}
    print('slices.js', round(len(ssrc) / 1024, 1), 'KB')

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
        if len(pref_cells) != 386:
            err('1911 prefecture-cell count != 386')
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

def bucket_for(year):
    for b in buckets:
        if b['from'] <= year <= b['to']:
            return b
    return None


def year_seats(year):
    if year in (1820, 1911):
        return slices.get(str(year), {}).get('counties') or []
    b = bucket_for(year)
    A = chunks.get(b['id']) if b else None
    return [s for s in (A.get('seats') or []) if active(s, year)] if A else []


def year_polys(year):
    b = bucket_for(year)
    A = chunks.get(b['id']) if b else None
    return [p for p in (A.get('prefPolys') or []) if active(p, year)] if A else []


print('\nyear   activeSeats  activePrefPolys')
for year, (exp_seats, exp_polys) in expected.items():
    cs = dedupe_seats(year_seats(year))
    ps = year_polys(year)
    print('%-5d %11d %15d' % (year, len(cs), len(ps)))
    if len(cs) != exp_seats:
        err('%d active seats expected %d, got %d' % (year, exp_seats, len(cs)))
    if len(ps) != exp_polys:
        err('%d active pref polygons expected %d, got %d' % (year, exp_polys, len(ps)))

# This difference is the regression guard for "precision to the year": the
# old benchmark-year implementation could never produce it.
s742 = dedupe_seats(year_seats(742))
s743 = dedupe_seats(year_seats(743))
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
