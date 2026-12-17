# -*- coding: utf-8 -*-
"""Build one exact-year historical administrative dataset.

Unlike v1.0/v1.1, the output is not a set of benchmark-year snapshots.  It
contains every CHGIS V6 time-series county seat and prefecture polygon with
its BEG_YR/END_YR, so the browser can filter to the *current calendar year*.
The two official slices (1820 and 1911) are kept separately because they have
fuller point coverage and parent fields.

The 1911 county/prefecture cells are read from the mapshaper-cleaned files in
.build/ref/ and written to data/counties/parcels-1911.js.  Each county parcel
also carries a 20% topology-cleaned copy in `gd`; the browser uses the 5% copy
for overview frames and swaps to the dense copy at close zoom.  The 1911 county
seats themselves remain points; the cell layer is a separate, real-polygon
layer.  No Voronoi or nearest-point geometry is created.
"""
import glob
import json
import math
import os
import re
import sys

root = sys.argv[1]
sys.path.insert(0, os.path.join(root, '.build', 'pylib'))
import shapefile
from shapely import set_precision
from shapely.geometry import shape, Polygon
from shapely.ops import unary_union
from shapely.strtree import STRtree

RAW = os.path.join(root, '.build', 'raw')
OUT = os.path.join(root, 'data', 'counties')
DOMAIN = (55.0, -2.0, 165.0, 62.0)
FIRST, LAST = -221, 1911


def in_domain(lon, lat):
    return DOMAIN[0] < lon < DOMAIN[2] and DOMAIN[1] < lat < DOMAIN[3]


def clean_ring(coords, digits=3):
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


def geometry_to_g(g, digits=3):
    if g is None or g.is_empty:
        return None
    if not g.is_valid:
        try:
            g = g.buffer(0)
        except Exception:
            pass
    if g.is_empty:
        return None
    parts = [g] if g.geom_type == 'Polygon' else [p for p in getattr(g, 'geoms', []) if p.geom_type == 'Polygon']
    polys = []
    for p in parts:
        rings = []
        for ring in [p.exterior] + list(p.interiors):
            r = clean_ring(ring.coords, digits)
            if r is not None:
                rings.append(r)
        if rings:
            polys.append(rings)
    if not polys:
        return None
    if len(polys) == 1:
        return {'t': 'Polygon', 'c': polys[0]}
    return {'t': 'MultiPolygon', 'c': polys}


# Xian 1980 Gauss-Kruger zone 19 inverse (1911 county polygons have no WGS84 target)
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
    return math.degrees(lon), math.degrees(lat)


def g_to_geom(g):
    if not g:
        return Polygon()
    if g.get('t') == 'Polygon':
        return Polygon(g['c'][0], g['c'][1:])
    if g.get('t') == 'MultiPolygon':
        return unary_union([Polygon(poly[0], poly[1:]) for poly in g['c']])
    return Polygon()


def read_shp(folder):
    f = glob.glob(os.path.join(RAW, 'extracted', folder, '*.shp'))[0]
    return shapefile.Reader(f, encoding='utf-8')


def parse_year_points(reader, year):
    out = []
    for i in range(len(reader.records())):
        r = reader.record(i).as_dict()
        x, y = float(r['X_COORD']), float(r['Y_COORD'])
        if not in_domain(x, y):
            continue
        out.append({
            'n': (r.get('NAME_CH') or '').strip(),
            'k': (r.get('TYPE_CH') or '').strip(),
            'xy': [round(x, 3), round(y, 3)],
            'loc': (r.get('PRES_LOC') or '').strip(),
            'p': (r.get('LEV2_CH') or '').strip(),
            'b': year, 'e': year,
            'src': 'CHGIS V6 %s slice' % year,
        })
    return out


def normalize_pref_type_1911(value):
    """Normalize known CHGIS 1911 prefecture type spellings for comparison."""
    value = (value or '').strip()
    return {
        '州府': '直隶州',
        'Zhiliting': '直隶厅',
        '直隶廳': '直隶厅',
        '路': '府',
    }.get(value, value)


def _polygon_parts(geom):
    if geom is None or geom.is_empty:
        return []
    if geom.geom_type == 'Polygon':
        return [geom]
    if geom.geom_type == 'MultiPolygon':
        return list(geom.geoms)
    out = []
    for part in getattr(geom, 'geoms', []):
        out.extend(_polygon_parts(part))
    return out


def _load_land_union():
    path = os.path.join(root, '.build', 'ne', 'ne_50m_land.geojson')
    if not os.path.exists(path):
        return None
    try:
        feats = json.load(open(path, encoding='utf-8')).get('features', [])
        return unary_union([shape(f['geometry']).buffer(0) for f in feats if f.get('geometry')])
    except Exception as exc:
        print('  warning: Natural Earth land mask unavailable:', exc)
        return None


def _close_pref_partition_holes(kept, land=None, min_land_fraction=0.9, max_rounds=4):
    """Close numerical gaps between adjacent canonical prefCells.

    The source pref polygons are independently simplified, so their shared
    edges leave thousands of metre-scale slivers (0.0002 square degrees or
    less).  Each *land* hole of the union is handed to the adjacent cell with
    the longest shared boundary.  Holes that are mostly water are preserved:
    CHGIS prefecture polygons legitimately exclude lakes/estuaries, and the
    renderer clips cells to Natural Earth land anyway.  No new boundary is
    invented - the hole edge is already the union of the neighbouring source
    edges.
    """
    filled = 0
    skipped_water = 0
    for _round in range(max_rounds):
        if not kept:
            break
        geoms = [item['geom'] for item in kept]
        union = unary_union(geoms)
        holes = []
        for poly in _polygon_parts(union):
            for ring in poly.interiors:
                holes.append(Polygon(ring))
        if not holes:
            break
        tree = STRtree(geoms)
        by_cell = {}
        for hole in holes:
            if hole.area <= 1e-11:
                continue
            if land is not None:
                land_frac = hole.intersection(land).area / hole.area
                if land_frac < min_land_fraction:
                    skipped_water += 1
                    continue
            best_i, best_shared, best_dist = None, -1.0, float('inf')
            for j in tree.query(hole):
                j = int(j)
                shared = geoms[j].boundary.intersection(hole.boundary).length
                dist = geoms[j].distance(hole)
                if shared > best_shared + 1e-12 or (abs(shared - best_shared) <= 1e-12 and dist < best_dist):
                    best_i, best_shared, best_dist = j, shared, dist
            if best_i is None:
                best_i = int(tree.nearest(hole))
            by_cell.setdefault(best_i, []).append(hole)
        if not by_cell:
            break
        round_filled = 0
        for idx, hs in by_cell.items():
            kept[idx]['geom'] = unary_union([kept[idx]['geom']] + hs).buffer(0)
            round_filled += len(hs)
        filled += round_filled
        if round_filled == 0:
            break
    return filled, skipped_water


def _base_pref_name(name):
    s = re.sub(r'\s+', '', str(name or ''))
    s = re.sub(r'（[^）]*）|\([^)]*\)', '', s)
    while True:
        nxt = re.sub(r'(直隶州|直隶厅|军民府|宣慰司|宣抚司|安抚司|招讨司|长官司|府|州|厅|县|军|监)$', '', s)
        if nxt == s:
            break
        s = nxt
    out = s or str(name or '').strip()
    return {'雅安': '雅州', '阿尔泰': '阿尔泰地区'}.get(out, out)


def _link_1911_geometry(parcels, pref_cells):
    """Attach each parcel to the 1911 prefCell it geometrically belongs to.

    Cross-validation uses three independent witnesses: the parcel polygon, the
    official `p` attribute, and the canonical prefCell polygons.  The largest
    geometric overlap is the map hierarchy parent; the official string stays
    untouched on the parcel for provenance.  This is what keeps a parcel from
    opening under a prefecture whose polygon lies elsewhere (e.g. 崖州 parcel
    under 琼州府 in the raw attribute table).
    """
    pref_geoms = [g_to_geom(item['g']).buffer(0) for item in pref_cells]
    pref_areas = [g.area for g in pref_geoms]
    tree = STRtree(pref_geoms)
    by_base = {}
    for i, item in enumerate(pref_cells):
        by_base.setdefault(_base_pref_name(item.get('n')), []).append(i)
    reassigned = []
    for item in parcels:
        p = g_to_geom(item['g']).buffer(0)
        best_i, best_key = None, None
        official = item.get('p')
        official_base = _base_pref_name(official)
        for j in tree.query(p):
            j = int(j)
            inter = p.intersection(pref_geoms[j]).area
            if inter <= 0:
                continue
            official_ok = j in by_base.get(official_base, ())
            key = (inter, 1 if official_ok else 0, -pref_areas[j])
            if best_key is None or key > best_key:
                best_i, best_key = j, key
        if best_i is None:
            # Extremely rare: no area overlap.  Fall back to the official name,
            # then to the nearest prefCell so no sourced parcel is dropped.
            if by_base.get(official_base):
                best_i = by_base[official_base][0]
            else:
                best_i = int(tree.nearest(p))
        item['pi'] = int(best_i)
        if official_base and _base_pref_name(pref_cells[best_i].get('n')) != official_base:
            reassigned.append((item.get('n'), official, pref_cells[best_i].get('n')))
    print('  1911 parcel -> pref geometry links:', len(parcels),
          '| official-name conflicts resolved by geometry:', len(reassigned))
    if reassigned:
        print('   examples:', '; '.join('%s: %s -> %s' % r for r in reassigned[:6]))
    return reassigned


def _build_1911_fallback_cells(parcels, pref_cells, min_component_area=0.0005, detail_min_component_area=0.01):
    """Build honest '未分县' completion cells for 1911 subdivision views.

    CHGIS has no county polygon for several banners/native offices and for the
    large frontier prefectures.  We subtract the parcels that belong to each
    prefCell and keep the remainder as a fallback cell when its largest
    component is visibly significant.  The remainder's edges are inherited from
    the authoritative prefCell boundary and county parcel boundaries; no centre
    points, Voronoi cells or invented internal borders are added.  It is
    labelled `未分县` rather than masquerading as a county.
    """
    groups = {}
    for i, item in enumerate(parcels):
        groups.setdefault(int(item.get('pi', -1)), []).append(item)
    pref_geoms = [g_to_geom(item['g']).buffer(0) for item in pref_cells]
    fallbacks = []
    total_parts = 0
    for j, item in enumerate(pref_cells):
        pref = pref_geoms[j]
        members = groups.get(j, [])
        base_union = unary_union([g_to_geom(m['g']).buffer(0) for m in members]) if members else None
        detail_union = unary_union([g_to_geom(m['gd']).buffer(0) for m in members]) if members and all(m.get('gd') for m in members) else None
        rem = pref.difference(base_union) if base_union is not None else pref
        parts = [p for p in _polygon_parts(rem) if p.area > 0.00001]
        if not parts:
            continue
        largest_part = max(p.area for p in parts)
        if largest_part < min_component_area:
            continue
        rem = unary_union(parts).buffer(0)
        det = None
        # Store the 20% detail copy only for cells with a visually significant
        # component; the remainder are sub-0.01-square-degree seam fillers that
        # the prefCell fill already backs at every zoom.  This keeps the
        # 1911 payload compact without hiding any macro hole.
        if detail_union is not None and largest_part >= detail_min_component_area:
            remd = pref.difference(detail_union)
            dparts = [p for p in _polygon_parts(remd) if p.area > 0.00001]
            if dparts:
                det = unary_union(dparts).buffer(0)
        pg = geometry_to_g(set_precision(rem, 0.000001, mode='valid_output'), 6)
        if pg is None:
            continue
        cell = {
            'n': item.get('n') or '', 'k': '未分县',
            'p': item.get('n') or '', 'pi': j,
            'xy': [round(rem.representative_point().x, 3), round(rem.representative_point().y, 3)],
            'g': pg,
        }
        if det is not None:
            dg = geometry_to_g(set_precision(det, 0.000001, mode='valid_output'), 6)
            if dg is not None:
                cell['gd'] = dg
        fallbacks.append(cell)
        total_parts += len(parts)
    print('  1911 unassigned fallback cells:', len(fallbacks), 'parts:', total_parts,
          'threshold:', min_component_area)
    return fallbacks


def canonical_1911_pref_cells(pref_point_types):
    """Build the 1911 prefecture cells from the authoritative layers.

    The time-series export contains both the official 1911 slice and older
    records still active in 1911, including spelling/administrative aliases
    (澄江府/澂江府, 嘉定府/嘉定州, 酉阳直隶州/酉阳州, ...).  Running mapshaper
    -clean on that mixture carved many aliases down to near-zero slivers,
    because clean resolves overlaps by removing area from the later feature.
    The map then assigned county children to a collapsed parent.

    v1.19 instead resolves the mixed source deterministically:

    1. official pgn_1911_* polygons have first claim (and keep the 1911 type);
    2. time-series polygons matching an official 1911 prefecture seat name
       come next, using the official seat's type and normalized CHGIS
       spellings (州府/直隶州, Zhiliting/直隶厅, 路/府);
    3. other active polygons (道/部落/盟/旗/地方 etc. needed to preserve
       coverage) come last.

    A later polygon is dropped when >=98.5% of its area is already claimed by a
    higher-priority one; otherwise it keeps only its unclaimed remainder.  The
    small 1.5% allowance prevents duplicate aliases from surviving as slivers
    while keeping genuine coverage gaps.  No synthetic boundary is created:
    every output vertex comes from an active authoritative polygon.
    """
    pref_point_types = pref_point_types or {}
    rows = []
    for f in PREF_POLY_SRC:
        p = f.get('properties') or {}
        b, e = p.get('b'), p.get('e')
        if b is None or e is None or not (int(b) <= 1911 <= int(e)):
            continue
        name = (p.get('n') or '').strip()
        typ = normalize_pref_type_1911(p.get('t'))
        if not name:
            continue
        try:
            g = shape(f['geometry'])
        except Exception:
            continue
        if not g.is_valid:
            g = g.buffer(0)
        if g.is_empty:
            continue
        oid = str(p.get('id') or '')
        if oid.startswith('pgn_1911_'):
            group = 0
        elif name in pref_point_types:
            group = 1
        else:
            group = 2
        type_match = 1 if name in pref_point_types and typ == pref_point_types[name] else 0
        rows.append((group, -type_match, g.area, name, typ, g))

    # Smaller features first within the same priority: a nested 直隶厅 inside
    # a 府 should keep its own polygon instead of being swallowed by the larger
    # unit.  Dropping a mostly-overlapped later feature is handled separately.
    rows.sort(key=lambda row: (row[0], row[1], row[2]))
    claimed = None
    kept = []
    dropped = 0
    for group, _type_match, area, name, typ, g in rows:
        if group == 1 and pref_point_types.get(name):
            typ = pref_point_types[name]
        remaining = g if claimed is None else g.difference(claimed)
        if remaining.is_empty:
            dropped += 1
            continue
        if remaining.area < max(0.0002, area * 0.015) and kept:
            # This is an alias/sliver of an already claimed feature.  Instead
            # of creating another tiny cell (or dropping real coverage), give
            # the small leftover to the nearest kept cell.  The canonical
            # layer's union then still equals the union of all authoritative
            # active pref polygons, so no new hole appears in the pref layer.
            nearest = min(kept, key=lambda item: item['geom'].distance(remaining))
            nearest['geom'] = unary_union([nearest['geom'], remaining]).buffer(0)
            dropped += 1
        else:
            kept.append({'n': name, 'k': typ, 'geom': remaining})
        claimed = remaining if claimed is None else unary_union([claimed, remaining])

    # Preserve the coverage envelope of the previous mapshaper-cleaned pref
    # layer.  mapshaper's snapping can add a thin border that the raw active
    # union does not contain (about 1 sq deg over the whole country); keeping
    # that envelope avoids introducing a new visible slit in the county mosaic.
    # Only the thin leftover pieces are added, to the nearest canonical cell;
    # the collapsed alias cells themselves are not restored.
    try:
        old = json.load(open(os.path.join(root, '.build', 'ref', '1911_prefs_clean.geojson'), encoding='utf-8'))
        old_union = unary_union([shape(f['geometry']).buffer(0) for f in old.get('features', []) if f.get('geometry')])
        current_union = unary_union([item['geom'] for item in kept]) if kept else Polygon()
        extra = old_union.difference(current_union)
        parts = list(extra.geoms) if extra.geom_type == 'MultiPolygon' else ([extra] if not extra.is_empty else [])
        extras = 0
        for part in parts:
            if part.is_empty or part.area < 0.0002 or not kept:
                continue
            nearest = min(kept, key=lambda item: item['geom'].distance(part))
            nearest['geom'] = unary_union([nearest['geom'], part]).buffer(0)
            extras += 1
        print('  preserved', extras, 'old cleaned coverage slivers')
    except Exception as exc:
        print('  warning: could not extend canonical pref coverage from old layer:', exc)

    # Close metre-scale slivers between adjacent cells.  Shared borders in the
    # source were simplified independently, so their union leaves thousands of
    # tiny interior rings; those are land gaps, not lakes.  Water-dominated
    # holes are intentionally preserved and the renderer masks cells to the
    # Natural Earth land outline.
    land = _load_land_union()
    filled_pre, water_pre = _close_pref_partition_holes(kept, land)
    print('  closed pre-precision pref-cell land holes:', filled_pre,
          '| preserved water holes:', water_pre)

    rounded = []
    for item in kept:
        g = item['geom']
        if g.is_empty:
            continue
        # Repair self-touching introduced by merging old coverage slivers.
        # A 1e-7 deg output grid is fine enough to keep every intersection
        # point of the shared pref boundaries; coarser grids (1e-4…1e-6)
        # independently snap neighbouring cells and create overlaps, which
        # would break the layer partition.  The coordinates are written at
        # the same 7-decimal precision.
        g = set_precision(g, 0.0000001, mode='valid_output')
        if not g.is_empty:
            rounded.append({'n': item['n'], 'k': item['k'], 'geom': g})
    # set_precision can reopen hairline slits; close them again on the exact
    # geometry that will be serialized.
    filled_post, water_post = _close_pref_partition_holes(rounded, land)
    print('  closed post-precision pref-cell land holes:', filled_post,
          '| preserved water holes:', water_post)

    out = []
    for item in rounded:
        g = item['geom']
        if g.is_empty:
            continue
        pg = geometry_to_g(g, 7)
        if pg is None:
            continue
        rp = g.representative_point()
        out.append({
            'n': item['n'], 'k': item['k'],
            'xy': [round(rp.x, 3), round(rp.y, 3)],
            'g': pg,
        })
    print('canonical 1911 prefCells:', len(out), 'from', len(rows), 'active polygons; merged',
          dropped, 'aliases/slivers into neighbouring cells')
    return out


def load_cleaned_1911(pref_point_types=None):
    """Load the mapshaper-cleaned 1911 county coverage and the authoritative
    1911 prefecture cells.

    The high-resolution county source shapefile is inverse-projected once,
    then mapshaper's topology-aware clean/simplify removes slivers and overlaps
    without inventing boundaries.  The 1911 prefecture cells are rebuilt from
    the official 1911 slice plus active time-series records with deterministic
    alias priority (see canonical_1911_pref_cells), because cleaning the mixed
    alias set directly collapsed several prefectures.  See tools/README.md for
    the two mapshaper commands and the source description.
    """
    def read(name):
        return json.load(open(os.path.join(root, '.build', 'ref', name), encoding='utf-8'))['features']

    def compact(features, parent):
        out = []
        for f in features:
            try:
                g = shape(f['geometry'])
            except Exception:
                continue
            if not g.is_valid:
                g = g.buffer(0)
            if g.is_empty:
                continue
            pg = geometry_to_g(g, 6)
            if pg is None:
                continue
            props = f.get('properties') or {}
            p = g.representative_point()
            item = {
                'n': (props.get('n') or '').strip(),
                'k': (props.get('k') or '').strip(),
                'xy': [round(p.x, 3), round(p.y, 3)],
                'g': pg,
            }
            if parent:
                item['p'] = (props.get('p') or '').strip()
            out.append(item)
        return out

    parcel_src = read('1911_counties_clean_5pct.geojson')
    parcels = compact(parcel_src, True)
    detail_src = read('1911_counties_clean_20pct.geojson')
    pref_cells = canonical_1911_pref_cells(pref_point_types)
    # v1.18: keep a second, denser topology-cleaned version of each parcel.
    # The browser uses the 5% copy for overview/drag frames and switches to
    # this 20% copy when the user is zoomed in, where 5% outlines looked
    # angular.  Both files were simplified by mapshaper with shared-boundary
    # topology, so no plot gains a gap or overlap by carrying both.
    if len(detail_src) != len(parcels):
        raise SystemExit('1911 detail coverage mismatch: %d vs %d' % (len(detail_src), len(parcels)))
    detailed = 0
    for item, f, d in zip(parcels, parcel_src, detail_src):
        dp = d.get('properties') or {}
        sp = f.get('properties') or {}
        if (dp.get('n'), dp.get('p')) != (sp.get('n'), sp.get('p')):
            raise SystemExit('1911 detail feature order mismatch near %s' % sp.get('n'))
        try:
            dg = geometry_to_g(shape(d['geometry']), 6)
        except Exception:
            dg = None
        if dg is not None:
            item['gd'] = dg
            detailed += 1
    print('cleaned 1911 parcels', len(parcels), 'detailed', detailed, 'prefCells', len(pref_cells))
    _link_1911_geometry(parcels, pref_cells)
    fallback_cells = _build_1911_fallback_cells(parcels, pref_cells)
    return {
        'src': 'CHGIS V6 / mapshaper clean counties; canonical 1911 prefCells; geometry-linked parcels',
        'year': 1911,
        'lod': {'overview': '5pct', 'detail': '20pct'},
        'parcels': parcels,
        'prefCells': pref_cells,
        'fallbackCells': fallback_cells,
    }


# Load raw GeoJSON exports
COUNTY_SRC = json.load(open(os.path.join(RAW, 'county_points.geojson'), encoding='utf-8'))['features']
PREF_POINT_SRC = json.load(open(os.path.join(RAW, 'pref_points.geojson'), encoding='utf-8'))['features']
PREF_POLY_SRC = json.load(open(os.path.join(RAW, 'pref_polygons.geojson'), encoding='utf-8'))['features']

# Only original CHGIS records.  The export also contains TGAZ backfill records
# starting tgaz_, which duplicate the 1820/1911 slices and distort point counts.
COUNTY_SRC = [f for f in COUNTY_SRC if str(f['properties'].get('id', '')).startswith('cnty_')]
PREF_POINT_SRC = [f for f in PREF_POINT_SRC if str(f['properties'].get('id', '')).startswith('pref_')]

seats = []
for f in COUNTY_SRC:
    p = f['properties']
    if p.get('b') is None or p.get('e') is None:
        continue
    lon, lat = f['geometry']['coordinates']
    if not in_domain(lon, lat) or not p.get('n'):
        continue
    seats.append({
        'n': (p.get('n') or '').strip(), 'k': (p.get('t') or '').strip(),
        'b': int(p['b']), 'e': int(p['e']),
        'xy': [round(float(lon), 3), round(float(lat), 3)],
        'loc': (p.get('p') or '').strip(),
    })

pref_seats = []
for f in PREF_POINT_SRC:
    p = f['properties']
    if p.get('b') is None or p.get('e') is None:
        continue
    lon, lat = f['geometry']['coordinates']
    if not in_domain(lon, lat) or not p.get('n'):
        continue
    pref_seats.append({
        'n': (p.get('n') or '').strip(), 'k': (p.get('t') or '').strip(),
        'b': int(p['b']), 'e': int(p['e']),
        'xy': [round(float(lon), 3), round(float(lat), 3)],
        'loc': (p.get('p') or '').strip(),
    })

pref_polys = []
for f in PREF_POLY_SRC:
    p = f['properties']
    if p.get('b') is None or p.get('e') is None:
        continue
    try:
        g = shape(f['geometry'])
    except Exception:
        continue
    PG = geometry_to_g(g, 3)
    if PG is None or not p.get('n'):
        continue
    pref_polys.append({
        'n': (p.get('n') or '').strip(), 'k': (p.get('t') or '').strip(),
        'b': int(p['b']), 'e': int(p['e']),
        'xy': [round(float(p.get('cx', 0)), 3), round(float(p.get('cy', 0)), 3)],
        'g': PG, 'src': 'CHGIS V6 pref polygon',
    })

# Official slices
R1911C = read_shp('1911_cnty_pts')
R1820C = read_shp('1820_cnty_pts')
R1911P = read_shp('1911_pref_pts')
R1820P = read_shp('1820_pref_pts')
C_1911 = parse_year_points(R1911C, 1911)
C_1820 = parse_year_points(R1820C, 1820)
P_1911 = parse_year_points(R1911P, 1911)
P_1820 = parse_year_points(R1820P, 1820)

# Official pref points are useful label fallback at the exact slice years.
for p in P_1911 + P_1820:
    pref_seats.append(p)

# ---- runtime chunks (100-year buckets) -----------------------------------
# The page only downloads the bucket that contains the displayed year.  A
# feature active across two buckets is copied into both, so one request always
# provides every seat/prefecture active in any year of that bucket.  Parent
# prefecture candidates are precomputed here so the browser no longer runs
# point-in-polygon tests for every county seat on first paint.
BUCKET = 100


def _feature_polygons(f):
    g = f.get('g')
    if not g:
        return []
    if isinstance(g, list):
        return [g]
    if g.get('t') == 'Polygon':
        return [g['c']]
    if g.get('t') == 'MultiPolygon':
        return g['c']
    return []


def _polygon_area_js(ring):
    s = 0.0
    n = len(ring)
    for i in range(n):
        a = ring[i]
        b = ring[(i + 1) % n]
        s += a[0] * b[1] - b[0] * a[1]
    return abs(s) / 2.0


def _prepare_parent_geom(f):
    polys = _feature_polygons(f)
    if not polys:
        return None
    bl = [float('inf'), float('inf'), float('-inf'), float('-inf')]
    area = 0.0
    for poly in polys:
        for ri, ring in enumerate(poly):
            for pt in ring:
                lon, lat = pt[0], pt[1]
                if lon < bl[0]:
                    bl[0] = lon
                if lon > bl[2]:
                    bl[2] = lon
                if lat < bl[1]:
                    bl[1] = lat
                if lat > bl[3]:
                    bl[3] = lat
            if ri == 0:
                area += _polygon_area_js(ring)
    return (bl, polys, area)


def _point_in_ring(pt, ring):
    """Same ray casting / boundary convention as pointInRing() in app.js."""
    x, y = pt[0], pt[1]
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside


def _point_in_prepared(geom, pt):
    bl, polys, _area = geom
    if pt[0] < bl[0] or pt[0] > bl[2] or pt[1] < bl[1] or pt[1] > bl[3]:
        return False
    for poly in polys:
        if not poly:
            continue
        if _point_in_ring(pt, poly[0]):
            in_hole = False
            for h in range(1, len(poly)):
                if _point_in_ring(pt, poly[h]):
                    in_hole = True
                    break
            if not in_hole:
                return True
    return False


def _parent_candidates(seat, prepared, bucket_polys):
    """Indices into bucket_polys that contain the seat, smallest area first.

    The lifetime filter is safe because the browser only asks for a parent at a
    year when the seat itself is active; any polygon active then necessarily
    overlaps the seat's own lifetime.
    """
    out = []
    for idx, p in enumerate(bucket_polys):
        if p['e'] < seat['b'] or p['b'] > seat['e']:
            continue
        geom = prepared[idx]
        if geom is None:
            continue
        if _point_in_prepared(geom, seat['xy']):
            out.append((geom[2], idx))
    out.sort(key=lambda item: (item[0], item[1]))
    return [idx for _area, idx in out]


def _write_js(path, payload):
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(payload)


os.makedirs(OUT, exist_ok=True)
annual_dir = os.path.join(OUT, 'annual')
os.makedirs(annual_dir, exist_ok=True)
# Drop chunks from a previous build with a different bucket count.
for name in os.listdir(annual_dir):
    if name == 'slices.js' or (name.startswith('b') and name.endswith('.js')):
        os.remove(os.path.join(annual_dir, name))

slices = {
    '1820': {'counties': C_1820},
    '1911': {'counties': C_1911},
}
slices_payload = ('(function(){\n'
                  'window.AtlasData=window.AtlasData||{};\n'
                  'window.AtlasData.annualSlices=' + json.dumps(slices, ensure_ascii=False, separators=(',', ':')) + ';\n'
                  '})();\n')
_write_js(os.path.join(annual_dir, 'slices.js'), slices_payload)

bucket_meta = []
chunk_bytes = 0
for bi, start in enumerate(range(FIRST, LAST + 1, BUCKET)):
    end = min(start + BUCKET - 1, LAST)
    b_seats = [s for s in seats if s['b'] <= end and s['e'] >= start]
    b_polys = [p for p in pref_polys if p['b'] <= end and p['e'] >= start]
    b_pref_seats = [f for f in pref_seats if f['b'] <= end and f['e'] >= start]
    prepared = [_prepare_parent_geom(p) for p in b_polys]
    for seat in b_seats:
        seat['pp'] = _parent_candidates(seat, prepared, b_polys)
    chunk_id = 'b%d' % bi
    chunk = {'seats': b_seats, 'prefPolys': b_polys, 'prefSeats': b_pref_seats}
    payload = ('(function(){\n'
               'window.AtlasData=window.AtlasData||{};\n'
               'window.AtlasData.annualChunks=window.AtlasData.annualChunks||{};\n'
               'window.AtlasData.annualChunks[' + json.dumps(chunk_id) + ']=' +
               json.dumps(chunk, ensure_ascii=False, separators=(',', ':')) + ';\n'
               '})();\n')
    _write_js(os.path.join(annual_dir, chunk_id + '.js'), payload)
    chunk_bytes += len(payload.encode('utf-8'))
    bucket_meta.append({
        'id': chunk_id, 'from': start, 'to': end,
        'seats': len(b_seats), 'prefPolys': len(b_polys), 'prefSeats': len(b_pref_seats),
    })
    print('chunk %s %d..%d seats=%d prefPolys=%d prefSeats=%d' % (
        chunk_id, start, end, len(b_seats), len(b_polys), len(b_pref_seats)))

index = {
    'src': 'CHGIS V6',
    'version': 4,
    'range': [FIRST, LAST],
    'bucket': BUCKET,
    'start': FIRST,
    'path': 'data/counties/annual/',
    'slicesFile': 'data/counties/annual/slices.js',
    'buckets': bucket_meta,
}
index_payload = ('(function(){\n'
                 'window.AtlasData=window.AtlasData||{};\n'
                 'window.AtlasData.annualIndex=' + json.dumps(index, ensure_ascii=False, separators=(',', ':')) + ';\n'
                 '})();\n')
index_path = os.path.join(OUT, 'annual-index.js')
_write_js(index_path, index_payload)
# The monolithic file is no longer part of the runtime payload.
legacy_path = os.path.join(OUT, 'annual.js')
if os.path.exists(legacy_path):
    os.remove(legacy_path)
print('annual chunks:', len(bucket_meta), 'files,', round(chunk_bytes / 1024 / 1024, 2), 'MB total; index', len(index_payload), 'bytes')
print('slices.js:', round(len(slices_payload.encode('utf-8')) / 1024, 1), 'KB')
print('seats', len(seats), 'prefPolys', len(pref_polys), 'prefSeats', len(pref_seats))
print('slices: 1820 counties', len(C_1820), '; 1911 counties', len(C_1911))

parcels = load_cleaned_1911({p['n']: p['k'] for p in P_1911 if p['n']})
parcels_js = ('(function(){\n'
              'window.AtlasData=window.AtlasData||{};\n'
              'window.AtlasData.parcels1911=' + json.dumps(parcels, ensure_ascii=False, separators=(',', ':')) + ';\n'
              '})();\n')
with open(os.path.join(OUT, 'parcels-1911.js'), 'w', encoding='utf-8') as fh:
    fh.write(parcels_js)
print('parcels-1911.js written:', round(len(parcels_js) / 1024 / 1024, 2), 'MB',
      'parcels', len(parcels['parcels']), 'prefCells', len(parcels['prefCells']))
print('seats b/e range', min(s['b'] for s in seats), max(s['e'] for s in seats))



