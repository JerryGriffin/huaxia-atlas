# -*- coding: utf-8 -*-
"""Supplement CHGIS prefecture polygons with Hartwell GIS v5 (published source).

CHGIS V6 leaves big prefecture-level gaps in some phases.  Hartwell GIS v5
(Harvard/CHGIS, doi:10.7910/DVN/29302) has national prefecture layers for the
time slices 741, 1080, 1200 and 1391.  This script uses those real, published
polygons to fill only the parts of a high-level region that active CHGIS
prefecture polygons do not cover.

Rules:
  * a Hartwell polygon is used only when it contains an active CHGIS
    prefecture seat that has no sourced CHGIS polygon for that year;
  * if several active seats fall inside one Hartwell polygon, the seat nearest
    the polygon centroid is chosen (the others remain point-only labels);
  * the Hartwell polygon is clipped to the region and to the residual left by
    the CHGIS polygons; it is never merged with or substituted for a sourced
    CHGIS polygon;
  * the emitted feature keeps the active CHGIS seat's name/type and carries
    `hartwell: 1`, `hy` (Hartwell slice year) and `hsrc`;
  * Hartwell polygons are never used to infer a county's parent;
  * no polygon is made up: where Hartwell has no suitable polygon the gap stays.

Inputs are produced by tools/export_hartwell_inputs.js; the raw Hartwell
shapefiles are expected in .build/external/hartwell<year>_p.shp (from the
Harvard Dataverse zip v5_Hartwell_2010.zip, v5_Hartwell/ folder).

Usage:
  node tools/export_hartwell_inputs.js .
  py tools/build_hartwell_fills.py .
"""
import hashlib
import json
import math
import os
import sys
from collections import defaultdict

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else '.')
sys.path.insert(0, os.path.join(ROOT, '.build', 'pylib'))
import shapefile
from shapely.geometry import Point, Polygon, MultiPolygon
from shapely.ops import unary_union
from shapely.prepared import prep
from shapely.validation import make_valid

MIN_PIECE_AREA = 1e-5
# Output cleanup: clipped Hartwell fragments can leave sub-pixel slivers or
# pin-holes along erased CHGIS polygons.  They are not meaningful geography.
MIN_OUTPUT_PART = 1e-3  # square degrees, roughly 12 km^2
MIN_OUTPUT_HOLE = 1e-3
DIGITS = 3
HARTWELL_DIR = os.path.join(ROOT, '.build', 'external')

# Xian 1980 Gauss-Kruger zone 19 inverse, identical to build_counties.py.
_A = 6378140.0
_F = 1.0 / 298.257
_E2 = _F * (2 - _F)
_EP2 = _E2 / (1 - _E2)
_K0 = 1.0
_LON0 = math.radians(111.0)
_FE = 19500000.0


def gk19_to_wgs84(x, y):
    x = x - _FE
    e4 = _E2 * _E2
    e6 = e4 * _E2
    mu = (y / _K0) / (_A * (1 - _E2 / 4 - 3 * e4 / 64 - 5 * e6 / 256))
    e1 = (1 - math.sqrt(1 - _E2)) / (1 + math.sqrt(1 - _E2))
    phi1 = (mu
            + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * math.sin(2 * mu)
            + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * math.sin(4 * mu)
            + (151 * e1 ** 3 / 96) * math.sin(6 * mu))
    c1 = _EP2 * math.cos(phi1) ** 2
    t1 = math.tan(phi1) ** 2
    n1 = _A / math.sqrt(1 - _E2 * math.sin(phi1) ** 2)
    r1 = _A * (1 - _E2) / (1 - _E2 * math.sin(phi1) ** 2) ** 1.5
    d = x / (n1 * _K0)
    lat = phi1 - (n1 * math.tan(phi1) / r1) * (
        d ** 2 / 2
        - (5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * _EP2) * d ** 4 / 24
        + (61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * _EP2 - 3 * c1 * c1) * d ** 6 / 720
    )
    lon = _LON0 + (
        d
        - (1 + 2 * t1 + c1) * d ** 3 / 6
        + (5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * _EP2 + 24 * t1 * t1) * d ** 5 / 120
    ) / math.cos(phi1)
    return [round(math.degrees(lon), DIGITS), round(math.degrees(lat), DIGITS)]


def load_hartwell(year):
    """Read the Hartwell national prefecture layer and return WGS84 pieces."""
    path = os.path.join(HARTWELL_DIR, 'hartwell%d_p.shp' % year)
    if not os.path.exists(path):
        raise SystemExit('缺少 Hartwell 源文件：' + path)
    reader = shapefile.Reader(path, encoding='big5')
    fields = [f[0] for f in reader.fields[1:]]
    out = []
    for rec, sh in zip(reader.records(), reader.shapes()):
        props = dict(zip(fields, rec))
        gi = sh.__geo_interface__
        if gi['type'] == 'Polygon':
            polys = [gi['coordinates']]
        elif gi['type'] == 'MultiPolygon':
            polys = gi['coordinates']
        else:
            continue
        parts = []
        for poly in polys:
            rings = []
            for ring in poly:
                pr = [gk19_to_wgs84(x, y) for x, y in ring]
                if len(pr) >= 4:
                    rings.append(pr)
            if rings:
                parts.append(rings)
        if not parts:
            continue
        # build polygons while dropping degenerate rings only
        geoms = []
        for rings in parts:
            try:
                g = Polygon(rings[0], rings[1:])
            except Exception:
                continue
            if not g.is_valid:
                try:
                    g = make_valid(g)
                except Exception:
                    g = g.buffer(0)
            if g is not None and not g.is_empty:
                geoms.append(g)
        if not geoms:
            continue
        g = geoms[0] if len(geoms) == 1 else MultiPolygon([x for x in geoms if x.geom_type == 'Polygon'])
        if g.is_empty:
            continue
        if g.geom_type == 'GeometryCollection':
            # make_valid can split a polygon into lines + polygons
            ps = [x for x in g.geoms if x.geom_type == 'Polygon']
            if not ps:
                continue
            g = ps[0] if len(ps) == 1 else MultiPolygon(ps)
        c = g.centroid
        out.append({'props': props, 'g': g, 'cx': c.x, 'cy': c.y, 'prep': prep(g)})
    return out


def geom_of(g):
    if not g:
        return None
    t, c = g.get('t'), g.get('c')
    if not c:
        return None
    if t == 'Polygon':
        geom = Polygon(c[0], c[1:])
    elif t == 'MultiPolygon':
        geom = MultiPolygon([Polygon(p[0], p[1:]) for p in c])
    else:
        return None
    if geom.is_empty:
        return None
    if not geom.is_valid:
        try:
            geom = make_valid(geom)
        except Exception:
            geom = geom.buffer(0)
    return geom


def clean_ring(coords, digits=DIGITS):
    out = []
    for x, y in coords:
        q = [round(float(x), digits), round(float(y), digits)]
        if not out or q != out[-1]:
            out.append(q)
    if len(out) >= 2 and out[0] == out[-1]:
        out.pop()
    if len(out) < 3:
        return None
    out.append(out[0][:])
    return out


def geometry_to_g(geom, digits=DIGITS, min_part=MIN_OUTPUT_PART, min_hole=MIN_OUTPUT_HOLE):
    if geom is None or geom.is_empty:
        return None
    if not geom.is_valid:
        try:
            geom = make_valid(geom)
        except Exception:
            geom = geom.buffer(0)
    if geom.is_empty:
        return None
    if geom.geom_type == 'GeometryCollection':
        ps = [x for x in geom.geoms if x.geom_type == 'Polygon']
        if not ps:
            return None
        geom = ps[0] if len(ps) == 1 else MultiPolygon(ps)
    parts = [geom] if geom.geom_type == 'Polygon' else [p for p in getattr(geom, 'geoms', []) if p.geom_type == 'Polygon']
    polys = []
    for p in parts:
        if p.area < min_part:
            continue
        r = clean_ring(p.exterior.coords, digits)
        if r is None:
            continue
        rings = [r]
        for hole in p.interiors:
            # A pin-hole carved by a simplified CHGIS polygon is not a real
            # enclave/lake; drop holes below the output threshold.
            if Polygon(hole).area < min_hole:
                continue
            hr = clean_ring(hole.coords, digits)
            if hr is not None:
                rings.append(hr)
        try:
            if Polygon(rings[0], rings[1:]).area < min_part:
                continue
        except Exception:
            continue
        polys.append(rings)
    if not polys:
        return None
    if len(polys) == 1:
        return {'t': 'Polygon', 'c': polys[0]}
    return {'t': 'MultiPolygon', 'c': polys}


def dist_deg(a, b):
    if not a or not b:
        return 1e9
    mid = math.radians((a[1] + b[1]) / 2)
    return math.hypot((a[0] - b[0]) * math.cos(mid), a[1] - b[1])


def pref_type_rank(k):
    k = str(k or '')
    if k.startswith('直隶'):
        return 0
    if k == '府':
        return 1
    if any(ch in k for ch in '州厅軍军路郡国'):
        return 2
    return 3


def seat_rank(p):
    return 0 if 'slice' in str(p.get('src') or '') else 1


def dedupe_seats(items):
    order = sorted(enumerate(items), key=lambda it: (seat_rank(it[1]), it[0]))
    kept, drop = [], set()
    for oi, p in order:
        if not p.get('xy'):
            drop.add(oi)
            continue
        duplicate = False
        for q in kept:
            if p.get('n') == q.get('n') and dist_deg(p['xy'], q.get('xy')) <= 0.5:
                if seat_rank(p) == 0 or seat_rank(q) == 0 or (p.get('k') or '') == (q.get('k') or ''):
                    duplicate = True
                    break
        if duplicate:
            drop.add(oi)
        else:
            kept.append(p)
    return [p for i, p in enumerate(items) if i not in drop]


def dedupe_polys(items):
    order = sorted(enumerate(items), key=lambda it: (
        pref_type_rank(it[1].get('k')),
        -(it[1].get('e', 0) - it[1].get('b', 0)),
        -it[1].get('b', 0), it[0]))
    kept, drop = [], set()
    for oi, p in order:
        duplicate = False
        for q in kept:
            if p.get('n') == q.get('n') and dist_deg(p.get('xy'), q.get('xy')) <= 0.5:
                duplicate = True
                break
        if duplicate:
            drop.add(oi)
        else:
            kept.append(p)
    return [p for i, p in enumerate(items) if i not in drop]


def matching_real(seat, real_by_name):
    for item in real_by_name.get(seat.get('n'), ()):
        p, pg = item
        if pg is not None and pg.covers(Point(seat['xy'])):
            return p
        center = p.get('xy')
        if p.get('k') and seat.get('k') and p['k'] == seat['k'] and center:
            if dist_deg(seat['xy'], center) <= 0.5:
                return p
    return None


def merge_features(features):
    groups = {}
    for feat in features:
        g = feat.get('g')
        if not g:
            continue
        gh = hashlib.sha1(json.dumps(g, separators=(',', ':'), ensure_ascii=False).encode('utf-8')).hexdigest()
        key = (feat.get('n') or '', feat.get('k') or '', feat.get('hartwell', 0), feat.get('hy', 0),
               round(feat['xy'][0], 4), round(feat['xy'][1], 4), gh)
        groups.setdefault(key, []).append(feat)
    merged = []
    for rows in groups.values():
        rows.sort(key=lambda f: (f['b'], f['e']))
        cur = dict(rows[0])
        for row in rows[1:]:
            if row['b'] <= cur['e'] + 1:
                cur['e'] = max(cur['e'], row['e'])
            else:
                merged.append(cur)
                cur = dict(row)
        merged.append(cur)
    return merged


def assign_region(xy, regs, regpreps):
    best = None
    ba = 1e99
    pt = Point(xy[0], xy[1])
    for i, (_, g, pg) in enumerate(regs):
        if pg.covers(pt):
            a = g.area
            if a < ba:
                best = i
                ba = a
    return best


def build():
    inp_path = os.path.join(ROOT, '.build', 'hartwell-input', 'input.json')
    with open(inp_path, encoding='utf-8') as f:
        inp = json.load(f)
    buckets = inp['buckets']
    phases = inp['phases']
    chunks = inp['chunks']

    seats = []
    polys = []
    for bid, A in chunks.items():
        for s in A.get('prefSeats', []):
            s = dict(s)
            s['_idx'] = len(seats)
            seats.append(s)
        for p in A.get('prefPolys', []):
            p = dict(p)
            p['_idx'] = len(polys)
            polys.append(p)

    hart_cache = {}
    out = []
    report = {'phases': [], 'features': 0, 'area': 0.0, 'buckets': {}}

    for ph in phases:
        f, u = ph['f'], ph['u']
        hy = ph['hartwell']
        if hy not in hart_cache:
            hart_cache[hy] = load_hartwell(hy)
        harts = hart_cache[hy]

        regs = []
        for r in ph.get('rg', []):
            g = geom_of(r.get('g'))
            if g is None or g.is_empty:
                continue
            regs.append((r.get('n') or '', g, prep(g)))
        if not regs:
            continue

        cand_seats = [s for s in seats if s.get('xy') and s.get('k') not in ('非政区国土', '非政区辖地')
                      and s.get('b', 0) <= u and s.get('e', 0) >= f]
        cand_polys = [p for p in polys if p.get('xy') and p.get('b', 0) <= u and p.get('e', 0) >= f]

        seats_by_region = defaultdict(list)
        for s in cand_seats:
            ri = assign_region(s['xy'], regs, None)
            if ri is not None:
                seats_by_region[ri].append(s)
        # Assign real polygons with their own geometry-backed region check only
        # through the anchor (same rule as the browser hierarchy builder).
        reg_geoms = [(n, g) for n, g, _ in regs]
        reg_preps = [prep(g) for _, g in reg_geoms]
        regs_simple = [(n, g, reg_preps[i]) for i, (n, g) in enumerate(reg_geoms)]
        polys_by_region = defaultdict(list)
        for p in cand_polys:
            ri = assign_region(p['xy'], regs_simple, None)
            if ri is not None:
                polys_by_region[ri].append(p)

        made_phase = 0
        regions_touched = set()
        for ri, (rname, rg, rprep_i) in enumerate(regs_simple):
            rseats = seats_by_region.get(ri, [])
            rpolys = polys_by_region.get(ri, [])
            if not rseats:
                continue
            # Event years from seats and sourced polygons assigned here.
            events = {f, u + 1}
            for s in rseats:
                if f <= s.get('b', 0) <= u:
                    events.add(s['b'])
                if f <= s.get('e', 0) + 1 <= u + 1:
                    events.add(s['e'] + 1)
            for p in rpolys:
                if f <= p.get('b', 0) <= u:
                    events.add(p['b'])
                if f <= p.get('e', 0) + 1 <= u + 1:
                    events.add(p['e'] + 1)
            events = sorted(events)

            reg_geo = None
            for n, g, _ in regs_simple:
                if n == rname:
                    reg_geo = g
                    break
            # regs_simple can contain duplicate names; use index-based list
            reg_geo = regs_simple[ri][1]
            residual_cache = {}
            hits_cache = {}
            centroid_lookup = [(h['cx'], h['cy']) for h in harts]

            for a, b0 in zip(events, events[1:]):
                if a > b0 - 1:
                    continue
                active_seats = dedupe_seats([s for s in rseats if s.get('b', 0) <= a <= s.get('e', 0)])
                if not active_seats:
                    continue
                active_polys = dedupe_polys([p for p in rpolys if p.get('b', 0) <= a <= p.get('e', 0)])
                active_key = tuple(sorted(p['_idx'] for p in active_polys))
                residual = residual_cache.get(active_key)
                if residual is None:
                    if active_polys:
                        real_geoms = []
                        for p in active_polys:
                            g2 = geom_of(p.get('g'))
                            if g2 is not None:
                                real_geoms.append(g2)
                        if real_geoms:
                            try:
                                un = unary_union(real_geoms)
                                if not un.is_valid:
                                    un = make_valid(un)
                            except Exception:
                                un = None
                            residual = reg_geo.difference(un) if un is not None else reg_geo
                        else:
                            residual = reg_geo
                    else:
                        residual = reg_geo
                    if residual is not None and not residual.is_empty and not residual.is_valid:
                        try:
                            residual = make_valid(residual)
                        except Exception:
                            residual = residual.buffer(0)
                    residual_cache[active_key] = residual
                if residual is None or residual.is_empty or residual.area < MIN_PIECE_AREA:
                    continue
                residual_prep = prep(residual)
                real_by_name = defaultdict(list)
                for p in active_polys:
                    pg = geom_of(p.get('g'))
                    real_by_name[p.get('n')].append((p, pg))

                # Map each Hartwell polygon back to the active seats whose
                # anchors lie inside it.  Point-in-Hartwell is cached by the
                # candidate seat object id (the geometry is static).
                by_h = defaultdict(list)
                for s in active_seats:
                    sid = id(s)
                    hits = hits_cache.get(sid)
                    if hits is None:
                        pt = Point(s['xy'])
                        hits = [hi for hi, h in enumerate(harts) if h['prep'].covers(pt)]
                        hits_cache[sid] = hits
                    for hi in hits:
                        by_h[hi].append(s)

                used_pieces = []
                # Deterministic order: the source Hartwell polygons overlap a
                # little in 1080 (approximately 1.4 sq deg nationally).  Keep
                # the first polygon's part and subtract it from later ones so
                # no two supplemental fills overlap in the same region/year.
                for hi, cand in sorted(by_h.items()):
                    h = harts[hi]
                    # The seat nearest the Hartwell polygon centroid is its
                    # representative.  If that seat already has a sourced
                    # CHGIS polygon, leave this Hartwell polygon unused.
                    cx, cy = centroid_lookup[hi]
                    chosen = min(cand, key=lambda s: dist_deg(s['xy'], (cx, cy)))
                    if matching_real(chosen, real_by_name) is not None:
                        continue
                    if not residual_prep.covers(Point(chosen['xy'])):
                        continue
                    try:
                        piece = h['g'].intersection(residual)
                        if used_pieces and not piece.is_empty:
                            piece = piece.difference(unary_union(used_pieces))
                    except Exception:
                        continue
                    if piece.is_empty or piece.area < MIN_PIECE_AREA:
                        continue
                    gg = geometry_to_g(piece)
                    if not gg:
                        continue
                    used_pieces.append(piece)
                    out.append({
                        'n': chosen['n'], 'k': chosen.get('k') or '',
                        'b': a, 'e': b0 - 1,
                        'xy': [round(chosen['xy'][0], 4), round(chosen['xy'][1], 4)],
                        'g': gg, 'hartwell': 1, 'hsrc': 'Hartwell GIS v5', 'hy': hy
                    })
                    regions_touched.add(rname)
                    made_phase += 1
        if made_phase:
            report['phases'].append({'period': ph['period'], 'key': ph['key'], 'f': f, 'u': u,
                                     'hartwell': hy, 'features': made_phase,
                                     'regions': len(regions_touched)})
            report['features'] += made_phase
    report['features_before_merge'] = report['features']
    out = merge_features(out)
    report['features'] = len(out)
    report['area'] = sum(geom_of(f['g']).area for f in out if geom_of(f['g']) is not None)
    return out, report


def write_outputs(features, report):
    out_dir = os.path.join(ROOT, 'data', 'hartwell-fills')
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(ROOT, '.build', 'hartwell-input', 'input.json'), encoding='utf-8') as f:
        meta = json.load(f)
    buckets = meta['buckets']
    by_bucket = {}
    for b in buckets:
        rows = []
        for feat in features:
            if feat['b'] <= b['to'] and feat['e'] >= b['from']:
                rows.append(feat)
        by_bucket[b['id']] = rows
    for b in buckets:
        path = os.path.join(out_dir, b['id'] + '.js')
        with open(path, 'w', encoding='utf-8', newline='\n') as f:
            f.write('(function(){\nwindow.AtlasData=window.AtlasData||{};\n')
            f.write('window.AtlasData.hartwellFills=window.AtlasData.hartwellFills||{};\n')
            f.write('window.AtlasData.hartwellFills["' + b['id'] + '"]=' +
                    json.dumps(by_bucket[b['id']], ensure_ascii=False, separators=(',', ':')) + ';\n})();\n')
    report['buckets'] = {b['id']: len(by_bucket[b['id']]) for b in buckets}
    report['feature_count'] = len(features)
    return report


def main():
    features, report = build()
    report = write_outputs(features, report)
    os.makedirs(os.path.join(ROOT, '.build', 'hartwell-input'), exist_ok=True)
    with open(os.path.join(ROOT, '.build', 'hartwell-input', 'report.json'), 'w', encoding='utf-8') as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    print('Hartwell v5 fill features: %d (before merge %d), area %.2f sq deg, buckets %d' % (
        report['feature_count'], report['features_before_merge'], report['area'], len(report['buckets'])))
    for p in report['phases']:
        print('  %s %s (%s-%s, Hartwell %s): %d' % (p['period'], p['key'], p['f'], p['u'], p['hartwell'], p['features']))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
