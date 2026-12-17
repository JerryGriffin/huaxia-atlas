#!/usr/bin/env python3
"""Find real polity-coloured pockets that have no high-level region polygon.

For every phase and every non-neighbour polity that has `rg` (道/路/省/郡 …)
children, compute the part of the polity not covered by those children and not
covered by any other root polity.  These are not a new administrative layer:
they are places where the source's high-level polygons are incomplete, while
the polity polygon is still painted there by the hierarchy renderer.  The
script records only a label anchor and the area for each significant piece, so
the browser can show the parent polity's name in that pocket instead of an
anonymous colour patch.  No polygon, boundary or invented unit is produced.

Output: data/regiongaps/<period>.js  (window.AtlasRegionGaps[period], key "key@f")
"""
from __future__ import annotations
import json, sys, time
from collections import defaultdict
from pathlib import Path
from shapely.geometry import shape, Point
from shapely.ops import unary_union
from shapely import make_valid

MIN_LABEL_AREA = 0.5  # square degrees; below this the pocket is not labelled

def geom(f):
    g = f.get("g")
    if not g:
        return None
    try:
        return make_valid(shape({"type": g["t"], "coordinates": g["c"]}))
    except Exception:
        return None

def comps(g):
    if g is None or g.is_empty:
        return []
    if hasattr(g, "geoms"):
        out = []
        for x in g.geoms:
            out.extend(comps(x))
        return out
    return [g] if g.area > 0 else []

def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
    inp = root / ".build" / "culture-input"
    phases = json.loads((inp / "phases.json").read_text(encoding="utf-8"))["phases"]
    land_fc = json.loads((inp / "land.geojson").read_text(encoding="utf-8"))
    land = unary_union([shape(f["geometry"]).buffer(0) for f in land_fc["features"]])
    out = {}
    stats = {"labels": 0, "area": 0.0, "phases": 0, "parents": 0}
    started = time.time()
    for phase in phases:
        pols = []
        for idx, f in enumerate(phase["po"]):
            g = geom(f)
            if g is not None and not g.is_empty:
                pols.append((idx, f, g))
        drivable = [(idx, f, g) for idx, f, g in pols if f.get("r") != "neighbor"]
        if not drivable or not phase.get("rg"):
            continue
        assigned = defaultdict(list)
        for rf in phase["rg"]:
            rg = geom(rf)
            if rg is None or rg.is_empty:
                continue
            a = rf.get("a")
            parent = None
            if a:
                pt = Point(a)
                best = None
                best_area = 1e99
                for idx, pf, pg in drivable:
                    if pg.geom_type not in ("Polygon", "MultiPolygon"):
                        continue
                    if pg.contains(pt):
                        if pg.area < best_area:
                            best_area = pg.area
                            best = (idx, pf, pg)
                if best is None:
                    nearest = None
                    nd = 4.5
                    for idx, pf, pg in drivable:
                        d = pg.distance(pt)
                        if d < nd:
                            nd = d
                            nearest = (idx, pf, pg)
                    best = nearest
                parent = best
            if parent is not None:
                assigned[parent[0]].append(rg)
        labels = []
        for pidx, rgs in assigned.items():
            pf = phase["po"][pidx]
            pg = geom(pf)
            if pg is None:
                continue
            ru = unary_union(rgs)
            others = unary_union([g for idx, f, g in drivable if idx != pidx])
            gap = pg.difference(ru).difference(others).intersection(land)
            for c in comps(gap):
                if c.area < MIN_LABEL_AREA:
                    continue
                rp = c.representative_point()
                labels.append({
                    "i": pidx, "n": pf.get("n", ""), "r": pf.get("r", ""),
                    "a": [round(rp.x, 3), round(rp.y, 3)],
                    "area": round(c.area, 3)
                })
                stats["labels"] += 1
                stats["area"] += c.area
        if labels:
            labels.sort(key=lambda x: (-x["area"], x["i"]))
            out.setdefault(phase["period"], {})["%s@%s" % (phase["key"], phase["f"])] = labels
            stats["phases"] += 1
            stats["parents"] += len({x["i"] for x in labels})
    out_dir = root / "data" / "regiongaps"
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob("*.js"):
        old.unlink()
    periods = sorted({p["period"] for p in phases})
    total_bytes = 0
    for period in periods:
        recs = out.get(period, {})
        payload = ("(function(){window.AtlasRegionGaps=window.AtlasRegionGaps||{};window.AtlasRegionGaps[" +
                   json.dumps(period) + "]=" +
                   json.dumps(recs, ensure_ascii=False, separators=(",", ":")) + ";})();\n")
        (out_dir / (period + ".js")).write_text(payload, encoding="utf-8")
        total_bytes += len(payload.encode("utf-8"))
    print("高级政区缺环标注：%d 个分期、%d 个政权、%d 个标注、%.1f 平方度；%s/*.js（%.2f MB），用时 %.1fs" % (
        stats["phases"], stats["parents"], stats["labels"], stats["area"], out_dir, total_bytes / 1024 / 1024, time.time() - started))

if __name__ == "__main__":
    main()
