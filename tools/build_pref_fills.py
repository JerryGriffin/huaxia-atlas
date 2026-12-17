# -*- coding: utf-8 -*-
"""Fill missing CHGIS prefecture polygons with explicitly schematic cells.

The CHGIS V6 time series contains many prefecture seats (府州治所) but leaves
large parts of several high-level regions (道/路/省) without 府州 polygons,
especially before 1350.  The site used to show those parts as a parent-coloured
gap ("源数据缺环").  This builder makes the map visually complete without
pretending the result is a sourced historical boundary:

  * real CHGIS prefecture polygons always win and are subtracted from the fill;
  * the remaining part of a region is divided among the active, otherwise
    unfilled prefecture seats by a nearest-seat (Voronoi) partition, clipped to
    the region and carrying the same year range as the seats it uses;
  * every generated feature is marked `synthetic:1`, so the UI can say so;
  * no region polygon, seat, or real pref polygon is modified.

The geometry is computed in lon/lat after scaling x by cos(latitude) so cells
are not stretched east-west.  Shared cell edges remain straight in lon/lat and
therefore tile without gaps.  The result is a schematic completion, not a
restoration of historical boundaries.

Usage:
  node tools/export_pref_fill_inputs.js .
  py tools/build_pref_fills.py .
"""
import hashlib
import json
import math
import os
import sys
from collections import defaultdict

from shapely import voronoi_polygons, get_parts, make_valid
from shapely.affinity import scale as affine_scale
from shapely.geometry import Point, Polygon, MultiPolygon
from shapely.ops import unary_union
from shapely.prepared import prep

DIGITS = 3
MIN_CELL_AREA = 1e-6          # square degrees; ignore numerical slivers
MIN_RESIDUAL_AREA = 1e-5      # do not build a fill for a negligible remainder
ANNUAL_FIRST, ANNUAL_LAST = -221, 1911


def load(root):
    with open(os.path.join(root, '.build', 'pref-fill', 'input.json'), encoding='utf-8') as f:
        return json.load(f)


def geometry(g):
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


def geometry_to_g(geom, digits=DIGITS):
    if geom is None or geom.is_empty:
        return None
    if not geom.is_valid:
        try:
            geom = make_valid(geom)
        except Exception:
            geom = geom.buffer(0)
    if geom.is_empty:
        return None
    parts = [geom] if geom.geom_type == 'Polygon' else [p for p in getattr(geom, 'geoms', []) if p.geom_type == 'Polygon']
    polys = []
    for p in parts:
        rings = []
        for ring in [p.exterior] + list(p.interiors):
            r = clean_ring(ring.coords, digits)
            if r is not None:
                rings.append(r)
        if not rings:
            continue
        if Polygon(rings[0], rings[1:]).area < MIN_CELL_AREA:
            continue
        polys.append(rings)
    if not polys:
        return None
    if len(polys) == 1:
        return {'t': 'Polygon', 'c': polys[0]}
    return {'t': 'MultiPolygon', 'c': polys}


def distance_deg(a, b):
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
    """Mirror dedupePrefSeats() in app.js."""
    order = sorted(enumerate(items), key=lambda it: (seat_rank(it[1]), it[0]))
    kept, drop = [], set()
    for oi, p in order:
        if not p.get('xy'):
            drop.add(oi)
            continue
        duplicate = False
        for q in kept:
            if p.get('n') != q.get('n'):
                continue
            if distance_deg(p['xy'], q.get('xy')) > 0.5:
                continue
            if seat_rank(p) == 0 or seat_rank(q) == 0 or (p.get('k') or '') == (q.get('k') or ''):
                duplicate = True
                break
        if duplicate:
            drop.add(oi)
        else:
            kept.append(p)
    return [p for i, p in enumerate(items) if i not in drop]


def dedupe_polys(items):
    """Mirror dedupePrefPolys() in app.js."""
    order = sorted(enumerate(items), key=lambda it: (
        pref_type_rank(it[1].get('k')),
        -(it[1].get('e', 0) - it[1].get('b', 0)),
        -it[1].get('b', 0), it[0]))
    kept, drop = [], set()
    for oi, p in order:
        pa = p.get('xy')
        duplicate = False
        for q in kept:
            if p.get('n') != q.get('n'):
                continue
            if distance_deg(pa, q.get('xy')) <= 0.5:
                duplicate = True
                break
        if duplicate:
            drop.add(oi)
        else:
            kept.append(p)
    return [p for i, p in enumerate(items) if i not in drop]


def pref_anchor(p):
    a = p.get('xy') or p.get('a') or p.get('c')
    if a:
        return a
    return None


def matching_real(seat, real_by_name):
    """Return the active sourced polygon that already represents this seat.

    This mirrors prefCoveredBySameName() in app.js: same name, and either the
    seat lies inside the polygon or the polygon's anchor is within 0.5 degrees.
    """
    for p in real_by_name.get(seat.get('n'), ()):
        if point_in(p, seat['xy']):
            return p
        center = pref_anchor(p)
        if p.get('k') and seat.get('k') and p['k'] == seat['k'] and center:
            if distance_deg(seat['xy'], center) <= 0.5:
                return p
    return None


# Geometry cache for prepared features.  Accept either a feature dict with a
# `g` member or an already-constructed Shapely geometry.
_prepared_geoms = {}


def geom_cached(obj):
    if obj is None:
        return None
    if hasattr(obj, 'geom_type'):
        return obj
    key = id(obj)
    if key not in _prepared_geoms:
        if isinstance(obj, dict):
            raw = obj.get('g') if 'g' in obj else obj
        else:
            raw = obj
        _prepared_geoms[key] = geometry(raw)
    return _prepared_geoms[key]


def point_in(obj, xy):
    g = geom_cached(obj)
    if g is None:
        return False
    return g.covers(Point(xy[0], xy[1]))


def make_clusters(items, tol=0.02):
    """Group simultaneously-active seats that sit at the same place.

    CHGIS has duplicated/name-changed seats (州 and 郡) at identical
    coordinates.  Only one Voronoi seed may represent such a place.
    """
    clusters = []
    for item in items:
        xy = item['xy']
        placed = False
        for cluster in clusters:
            if distance_deg(xy, cluster[0]['xy']) <= tol:
                cluster.append(item)
                placed = True
                break
        if not placed:
            clusters.append([item])
    return clusters


def pick_representative(items):
    return sorted(items, key=lambda p: (
        pref_type_rank(p.get('k')),
        -(p.get('e', 0) - p.get('b', 0)),
        -p.get('b', 0),
        p.get('n') or ''))[0]


def region_key(p, region_items):
    """Smallest region polygon containing the seat/anchor (app.js pickContaining)."""
    best = None
    for idx, g, prepared, area in region_items:
        if prepared.contains(Point(p[0], p[1])):
            if best is None or area < best[1]:
                best = (idx, area)
    return best[0] if best else None


def add_feature(out, seat, a, b, geom, region_name, patch=False, anchor=None):
    g = geometry_to_g(geom)
    if not g:
        return False
    xy = anchor or seat['xy']
    row = {
        'n': seat['n'], 'k': seat.get('k') or '', 'b': a, 'e': b,
        'xy': [round(xy[0], 4), round(xy[1], 4)],
        'g': g, 'synthetic': 1, '_r': region_name
    }
    if patch:
        # A patch is merged into the sourced polygon of the same name by the
        # browser, so its internal seam is not drawn as a new boundary.
        row['patch'] = 1
    out.append(row)
    return True


def build(root, only_period=None, only_phase=None):
    data = load(root)
    phases = data['phases']
    chunks = data['chunks']
    buckets = data['buckets']

    seats, polys = [], []
    for b in buckets:
        A = chunks.get(b['id'])
        if not A:
            continue
        for s in A.get('prefSeats', []):
            s = dict(s)
            s['_bucket'] = b['id']
            seats.append(s)
        for p in A.get('prefPolys', []):
            p = dict(p)
            p['_bucket'] = b['id']
            polys.append(p)

    # Sort by bucket/data order, matching how buildAnnualView sees the arrays.
    bucket_order = {b['id']: i for i, b in enumerate(buckets)}
    seats.sort(key=lambda s: bucket_order.get(s['_bucket'], 0))
    polys.sort(key=lambda p: bucket_order.get(p['_bucket'], 0))

    out = []
    report = {'phases': [], 'features': 0, 'area': 0.0}

    for ph in phases:
        if only_period and ph['period'] != only_period:
            continue
        if only_phase and ph['key'] != only_phase:
            continue
        f, u = max(ph['f'], ANNUAL_FIRST), min(ph['u'], ANNUAL_LAST)
        if f > u:
            continue
        phase_report = {'period': ph['period'], 'key': ph['key'], 'f': f, 'u': u,
                        'regions': 0, 'features': 0, 'area': 0.0}
        # All region polygons with their prepared versions and areas.
        regions = []
        for i, r in enumerate(ph['rg']):
            g = geometry(r.get('g'))
            if g is None or g.is_empty:
                continue
            regions.append((i, g, prep(g), g.area, r.get('n') or ''))
        if not regions:
            continue
        region_lookup = [(i, g, prepared, area) for i, g, prepared, area, _ in regions]
        region_names = {i: name for i, _, _, _, name in regions}

        cand_seats = [s for s in seats if s.get('b', 0) <= u and s.get('e', 0) >= f
                      and s.get('xy') and s.get('k') not in ('非政区国土', '非政区辖地')]
        cand_polys = [p for p in polys if p.get('b', 0) <= u and p.get('e', 0) >= f
                      and pref_anchor(p)]

        # Assign seats and sourced polygons to the smallest containing region.
        seats_by_region = defaultdict(list)
        for s in cand_seats:
            ri = region_key(s['xy'], region_lookup)
            if ri is not None:
                seats_by_region[ri].append(s)
        polys_by_region = defaultdict(list)
        for p in cand_polys:
            a = pref_anchor(p)
            ri = region_key(a, region_lookup)
            if ri is not None:
                polys_by_region[ri].append(p)

        for ri, g, prepared, area, rname in regions:
            rseats = seats_by_region.get(ri, [])
            rpolys = polys_by_region.get(ri, [])
            if not rseats:
                continue
            # Events that can change either the active seats or the sourced
            # polygons.  Split the phase so every interval has a fixed set.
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

            # Cache Voronoi cells per (region, active missing-seed coordinates)
            # and residual union per (region, active sourced polygon ids).
            cell_cache = {}
            residual_cache = {}
            sx = max(0.2, math.cos(math.radians((g.bounds[1] + g.bounds[3]) / 2)))
            region_scaled = affine_scale(g, xfact=sx, yfact=1, origin=(0, 0))
            made_here = 0

            for a, b in zip(events, events[1:]):
                if a > b - 1:
                    continue
                active_seats = dedupe_seats([s for s in rseats if s.get('b', 0) <= a <= s.get('e', 0)])
                if not active_seats:
                    continue
                active_polys = dedupe_polys([p for p in rpolys if p.get('b', 0) <= a <= p.get('e', 0)])
                real_by_name = defaultdict(list)
                for p in active_polys:
                    real_by_name[p.get('n')].append(p)

                active_key = tuple(sorted(id(p) for p in active_polys))
                residual = residual_cache.get(active_key)
                if residual is None:
                    if active_polys:
                        real_geoms = [g2 for g2 in (geom_cached(p.get('g')) for p in active_polys) if g2]
                        if real_geoms:
                            try:
                                union = unary_union(real_geoms)
                                if not union.is_valid:
                                    union = make_valid(union)
                            except Exception:
                                union = None
                            residual = g.difference(union) if union else g
                        else:
                            residual = g
                    else:
                        residual = g
                    if residual is not None and not residual.is_empty and not residual.is_valid:
                        try:
                            residual = make_valid(residual)
                        except Exception:
                            residual = residual.buffer(0)
                    residual_cache[active_key] = residual
                if residual is None or residual.is_empty:
                    continue
                if residual.area < MIN_RESIDUAL_AREA:
                    continue

                # Partition every residual hole among every active seat, not
                # only the seats without a sourced polygon.  A covered seat
                # gets a patch that the browser merges into its sourced polygon
                # (with _gapPatched stroking), so the gap is filled without
                # adding a second, overlapping prefecture.  A missing seed
                # hidden under another unit's sourced polygon is not allowed to
                # own a fill cell.
                seats_for_cells = []
                for s in active_seats:
                    covered = matching_real(s, real_by_name)
                    if covered or point_in(residual, s['xy']):
                        seats_for_cells.append(s)
                if not seats_for_cells:
                    continue
                reps = []
                for cluster in make_clusters(seats_for_cells):
                    paired = [(s, matching_real(s, real_by_name)) for s in cluster]
                    covered_items = [x for x in paired if x[1] is not None]
                    if covered_items:
                        seat, match = covered_items[0]
                    else:
                        seat = pick_representative(cluster)
                        match = None
                    reps.append((seat, match))
                if not reps:
                    continue

                key = tuple((round(s['xy'][0], 5), round(s['xy'][1], 5)) for s, _ in reps)
                cache = cell_cache.get(key)
                if cache is None:
                    pts = [Point(s['xy'][0] * sx, s['xy'][1]) for s, _ in reps]
                    pts_geom = MultiPointSafe(pts)
                    cells = []
                    try:
                        if len(pts) == 1:
                            cells = [region_scaled]
                        else:
                            v = voronoi_polygons(pts_geom, extend_to=region_scaled, ordered=True)
                            cells = list(get_parts(v))
                    except Exception:
                        cells = []
                    cache = cells
                    cell_cache[key] = cache
                if len(cache) != len(reps):
                    continue
                residual_scaled = affine_scale(residual, xfact=sx, yfact=1, origin=(0, 0))
                for (seat, match), cell in zip(reps, cache):
                    try:
                        piece = cell.intersection(residual_scaled)
                    except Exception:
                        continue
                    if piece.is_empty or piece.area < MIN_CELL_AREA:
                        continue
                    piece = affine_scale(piece, xfact=1.0 / sx, yfact=1, origin=(0, 0))
                    # Intervals are half-open [a, b); the app treats b/e as
                    # inclusive, so the stored end year is b - 1.
                    if match is not None:
                        anchor = pref_anchor(match)
                        if add_feature(out, match, a, b - 1, piece, rname, patch=True, anchor=anchor):
                            made_here += 1
                    else:
                        if add_feature(out, seat, a, b - 1, piece, rname):
                            made_here += 1
            if made_here:
                phase_report['regions'] += 1
                phase_report['features'] += made_here
        if phase_report['features']:
            report['phases'].append(phase_report)
            report['features'] += phase_report['features']
    report['features_before_merge'] = report['features']
    out = merge_features(out)
    report['features'] = len(out)
    report['area'] = sum(geometry(f['g']).area for f in out if geometry(f['g']))
    return out, report


def MultiPointSafe(points):
    from shapely.geometry import MultiPoint
    return MultiPoint(points)


def merge_features(features):
    """Collapse repeated per-interval copies of the same geometry.

    A phase is split at every seat/polygon start and end year.  The resulting
    cells are often geometrically identical across adjacent intervals (the
    residual did not change for that seat).  Grouping by name/type/anchor,
    patch flag and geometry, then joining contiguous year ranges, removes most
    of that duplication without changing any year's visual result.
    """
    groups = {}
    for feat in features:
        g = feat.get('g')
        if not g:
            continue
        gh = hashlib.sha1(json.dumps(g, separators=(',', ':'), ensure_ascii=False).encode('utf-8')).hexdigest()
        key = (feat.get('n') or '', feat.get('k') or '', 1 if feat.get('patch') else 0,
               round(feat['xy'][0], 4), round(feat['xy'][1], 4), gh)
        groups.setdefault(key, []).append(feat)
    merged = []
    for rows in groups.values():
        rows.sort(key=lambda f: (f['b'], f['e']))
        cur = dict(rows[0])
        cur.pop('_r', None)
        for row in rows[1:]:
            if row['b'] <= cur['e'] + 1:
                cur['e'] = max(cur['e'], row['e'])
            else:
                merged.append(cur)
                cur = dict(row)
                cur.pop('_r', None)
        merged.append(cur)
    return merged


def write_outputs(root, features, report, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    # Deduplicate features that touch multiple buckets; the same synthetic
    # feature is written to every bucket whose range it overlaps.
    by_bucket = defaultdict(list)
    with open(os.path.join(root, '.build', 'pref-fill', 'input.json'), encoding='utf-8') as f:
        meta = json.load(f)
    for b in meta['buckets']:
        lo, hi = b['from'], b['to']
        rows = []
        for feat in features:
            if feat['b'] <= hi and feat['e'] >= lo:
                row = dict(feat)
                row.pop('_r', None)
                rows.append(row)
        by_bucket[b['id']] = rows
    for bid, rows in by_bucket.items():
        path = os.path.join(out_dir, bid + '.js')
        with open(path, 'w', encoding='utf-8', newline='\n') as f:
            f.write('(function(){\nwindow.AtlasData=window.AtlasData||{};\n')
            f.write('window.AtlasData.prefFills=window.AtlasData.prefFills||{};\n')
            f.write('window.AtlasData.prefFills["' + bid + '"]=' + json.dumps(rows, ensure_ascii=False, separators=(',', ':')) + ';\n})();\n')
    report['buckets'] = {bid: len(rows) for bid, rows in by_bucket.items()}
    report['feature_count'] = len(features)
    report['total_area_sqdeg'] = sum(geometry(f['g']).area for f in features)
    return report


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    root = os.path.abspath(sys.argv[1])
    only_period = None
    only_phase = None
    out_dir = os.path.join(root, 'data', 'pref-fills')
    args = sys.argv[2:]
    i = 0
    while i < len(args):
        if args[i] == '--only-period' and i + 1 < len(args):
            only_period = args[i + 1]
            i += 2
        elif args[i] == '--only-phase' and i + 1 < len(args):
            only_phase = args[i + 1]
            i += 2
        elif args[i] == '--out-dir' and i + 1 < len(args):
            out_dir = os.path.abspath(args[i + 1])
            i += 2
        else:
            print('unknown argument: ' + args[i])
            return 2
    features, report = build(root, only_period, only_phase)
    if not os.path.isabs(out_dir):
        out_dir = os.path.abspath(out_dir)
    report = write_outputs(root, features, report, out_dir)
    report_path = os.path.join(root, '.build', 'pref-fill', 'report.json')
    os.makedirs(os.path.dirname(report_path), exist_ok=True)
    with open(report_path, 'w', encoding='utf-8') as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    print('synthetic pref cells: %d, area %.2f sq deg, buckets %d' % (
        report['feature_count'], report['total_area_sqdeg'], len(report['buckets'])))
    print('report -> ' + report_path)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
