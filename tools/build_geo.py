# -*- coding: utf-8 -*-
"""Build data/geo.js from Natural Earth 1:50m.

Only Europe and Asia are kept.  The old rectangular longitude/latitude clip
(20E..180E, 20S..82N) cut Africa, western Europe, the Arctic and Chukotka with
straight lines, which looked like a torn map.  Land is now clipped to the
Natural Earth continent assignment (Europe + Asia, plus the Asian Sinai), so
the outer edge follows the actual coastline/continental boundary.

Run with a Python that has Shapely 2.x:
    py tools/build_geo.py .
"""
import json
import os
import sys

root = sys.argv[1]
sys.path.insert(0, os.path.join(root, '.build', 'pylib'))
from shapely import make_valid
from shapely.geometry import shape, box, Polygon
from shapely.ops import unary_union

B = os.path.join(root, '.build', 'ne')
OUT = os.path.join(root, 'data')

# Keep the whole of Europe (Iceland/Azores in the west, the Urals in the east)
# and the whole of Asia, including Chukotka east of the antimeridian.  The
# longitudes below 180 are used as-is; Chukotka is unwrapped to 180..191E.
DOMAIN = box(-38, -15, 200, 86)
EUROPE_MIN_LAT = 34.0    # drops the Canary/Madeira/Americas/Indian Ocean pieces
ASIA_MIN_LAT = -15.0

# Asia's Sinai is part of Egypt in Natural Earth's country layer (Africa).
# This polygon follows the Suez Canal and the east coast of the Gulf of Suez,
# so intersecting it with Egypt keeps Sinai without pulling in African Egypt.
SINAI = Polygon([
    (32.30, 31.35), (34.26, 31.35), (34.95, 29.50), (34.55, 28.00),
    (34.25, 27.62), (33.90, 27.75), (33.50, 28.20), (33.05, 28.70),
    (32.65, 29.40), (32.50, 30.00), (32.27, 30.60), (32.30, 31.35),
])

# Europe-Asia divide: Ural Mountains -> Ural River -> Caspian Sea -> Greater
# Caucasus -> Black Sea -> Turkish Straits.  Drawn dashed by the page; it is a
# cultural/geographic boundary line, not another polygon clip.
DIVIDE = [
    [66.80, 69.10], [65.50, 68.30], [64.30, 67.10], [63.00, 66.00],
    [61.70, 64.70], [60.60, 63.10], [59.80, 61.40], [59.40, 59.70],
    [58.90, 57.90], [58.60, 56.20], [58.20, 54.50], [57.70, 52.90],
    [58.40, 51.70], [57.20, 51.30], [56.00, 51.75], [54.50, 51.50],
    [53.00, 51.30], [51.80, 50.60], [51.60, 49.20], [51.80, 47.70],
    [51.90, 46.80], [50.60, 44.30], [49.80, 42.00], [49.90, 40.60],
    [49.20, 41.00], [48.00, 41.70], [47.00, 42.20], [46.00, 42.60],
    [45.00, 42.90], [44.00, 43.10], [43.00, 43.25], [42.00, 43.40],
    [41.00, 43.50], [40.00, 43.60], [39.60, 43.60], [36.50, 42.80],
    [33.50, 42.00], [31.00, 41.50], [29.10, 41.20], [28.00, 40.70],
    [26.70, 40.40], [26.20, 40.10],
]


def _shift_ring(ring, shift):
    return [[x + 360 if shift else x, y] for x, y in ring]


def _shift_component(rings):
    # Shift a whole polygon/line together.  Shifting individual vertices on
    # opposite sides of the antimeridian would create a segment that jumps
    # across half the world and would then be clipped into a bogus river/land
    # strip over Eurasia.
    shift = any(x < -150 for ring in rings for x, y in ring)
    return [_shift_ring(r, shift) for r in rings]


def unwrap_geojson(g):
    """Shift far-east polygons (Chukotka) to 180..191E; keep Europe western."""
    t = g['type']
    c = g['coordinates']
    if t == 'Polygon':
        c = _shift_component(c)
    elif t == 'MultiPolygon':
        c = [_shift_component(p) for p in c]
    elif t == 'LineString':
        c = _shift_component([c])[0]
    elif t == 'MultiLineString':
        c = [_shift_component([l])[0] for l in c]
    elif t == 'GeometryCollection':
        return {'type': t, 'geometries': [unwrap_geojson(z) for z in g['geometries']]}
    return {'type': t, 'coordinates': c}


def unwrap_antimeridian(geom):
    return shape(unwrap_geojson(geom.__geo_interface__))


def as_polys(geom):
    if geom.is_empty:
        return []
    if geom.geom_type == 'Polygon':
        return [geom]
    if geom.geom_type == 'MultiPolygon':
        return list(geom.geoms)
    if hasattr(geom, 'geoms'):
        out = []
        for g in geom.geoms:
            out += as_polys(g)
        return out
    return []


def clean_ring(coords):
    ring = [[round(x, 2), round(y, 2)] for x, y in coords]
    out = []
    for c in ring:
        if not out or c != out[-1]:
            out.append(c)
    if len(out) >= 2 and out[0] == out[-1]:
        out.pop()
    return out


def polygons_to_rings(geom, min_area, simplify):
    g = geom.simplify(simplify, preserve_topology=True) if simplify else geom
    rings = []
    for p in as_polys(g):
        if p.area < min_area:
            continue
        ring = clean_ring(p.exterior.coords)
        if len(ring) >= 4:
            rings.append(ring)
    rings.sort(key=lambda r: -abs(sum(
        r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1]
        for i in range(len(r) - 1)
    )))
    return rings


def build_land_mask(countries):
    parts = []
    for f in countries['features']:
        pr = f['properties']
        cont = pr.get('CONTINENT')
        if cont not in ('Europe', 'Asia'):
            continue
        geom = make_valid(unwrap_antimeridian(shape(f['geometry'])))
        for p in as_polys(geom):
            c = p.centroid
            if cont == 'Europe' and c.y < EUROPE_MIN_LAT:
                continue
            if cont == 'Asia' and c.y < ASIA_MIN_LAT:
                continue
            parts.append(p)

    # Add the Asian Sinai (Egypt is tagged Africa by Natural Earth).
    for f in countries['features']:
        if f['properties'].get('ADMIN') == 'Egypt':
            egypt = make_valid(unwrap_antimeridian(shape(f['geometry'])))
            parts += as_polys(egypt.intersection(SINAI))

    mask = make_valid(unary_union(parts)).intersection(DOMAIN)
    print('continent mask parts', len(as_polys(mask)))
    return mask


def build_land(mask):
    d = json.load(open(os.path.join(B, 'ne_50m_land.geojson'), encoding='utf-8-sig'))
    pieces = []
    for f in d['features']:
        geom = make_valid(unwrap_antimeridian(shape(f['geometry'])))
        geom = geom.intersection(mask)
        pieces += as_polys(geom)
    merged = unary_union(pieces)
    print('land polygons', len(as_polys(merged)))
    return polygons_to_rings(merged, 0.006, 0.045)


def build_lakes(mask):
    p = os.path.join(B, 'ne_50m_lakes.geojson')
    if not os.path.exists(p):
        return []
    d = json.load(open(p, encoding='utf-8-sig'))
    out = []
    for f in d['features']:
        g = unwrap_antimeridian(shape(f['geometry'])).intersection(mask)
        for q in as_polys(g.simplify(0.025, preserve_topology=True)):
            if q.area < 0.04:
                continue
            out.append({'n': (f['properties'].get('name') or ''),
                        'r': clean_ring(q.exterior.coords)})
    print('lakes', len(out))
    return out


def build_rivers(mask):
    p = os.path.join(B, 'ne_50m_rivers_lake_centerlines.geojson')
    if not os.path.exists(p):
        return []
    d = json.load(open(p, encoding='utf-8-sig'))
    out = []
    for f in d['features']:
        g = unwrap_antimeridian(shape(f['geometry'])).intersection(mask)
        if g.is_empty:
            continue
        g = g.simplify(0.035, preserve_topology=True)
        lines = []

        def add(geom):
            if geom.geom_type == 'LineString':
                cs = clean_ring(geom.coords)
                # A line must keep its two distinct end points; clean_ring
                # removes a duplicated closing point, which is harmless here.
                if len(cs) >= 2:
                    lines.append(cs)
            elif geom.geom_type in ('MultiLineString', 'GeometryCollection'):
                for z in geom.geoms:
                    add(z)

        add(g)
        if lines:
            pr = f['properties']
            out.append({'n': (pr.get('name') or ''),
                        's': pr.get('scalerank') or 0,
                        'l': lines})
    out.sort(key=lambda x: x['s'] if isinstance(x['s'], (int, float)) else 9)
    print('rivers', len(out), 'lines', sum(len(x['l']) for x in out))
    return out


countries = json.load(open(os.path.join(B, 'ne_50m_admin_0_countries.geojson'), encoding='utf-8-sig'))
mask = build_land_mask(countries)
land = build_land(mask)
lakes = build_lakes(mask)
rivers = build_rivers(mask)

geo = {
    'land': land,
    'lakes': lakes,
    'rivers': rivers,
    'divide': DIVIDE,
    'extent': [round(x, 2) for x in mask.bounds],
}
js = ('(function(){window.AtlasGeo=' + json.dumps(geo, ensure_ascii=False, separators=(',', ':')) + ';})();\n')
open(os.path.join(OUT, 'geo.js'), 'w', encoding='utf-8').write(js)
print('wrote geo.js', round(len(js) / 1024 / 1024, 2), 'MB', 'extent', geo['extent'])
