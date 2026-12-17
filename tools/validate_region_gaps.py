#!/usr/bin/env python3
"""Validate data/regiongaps/<period>.js.

Each record is only a label anchor.  This check makes sure it names an existing
polity, sits inside that polity's source polygon, is not inside one of that
phase's high-level region polygons, is not inside another root polity, and is
on land.  It does not turn these anchors into administrative polygons.
"""
from __future__ import annotations
import json, sys
from pathlib import Path
from shapely.geometry import shape, Point
from shapely.ops import unary_union
from shapely import make_valid
from shapely.strtree import STRtree

def geom_of(f):
    g = f.get("g")
    if not g:
        return None
    try:
        return make_valid(shape({"type": g["t"], "coordinates": g["c"]}))
    except Exception:
        return None

def read_store(root, name, prefix):
    out = {}
    for p in sorted((root / "data" / name).glob("*.js")):
        text = p.read_text(encoding="utf-8")
        start = text.index(prefix) + len(prefix)
        end = text.index("]=", start)
        pid = json.loads(text[start:end])
        out[pid] = json.loads(text[text.index("=", end) + 1:text.rindex(";})();")])
    return out

def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
    inp = root / ".build" / "culture-input"
    phases = json.loads((inp / "phases.json").read_text(encoding="utf-8"))["phases"]
    land = unary_union([shape(f["geometry"]).buffer(0) for f in
                        json.loads((inp / "land.geojson").read_text(encoding="utf-8"))["features"]])
    store = read_store(root, "regiongaps", "window.AtlasRegionGaps[")
    phase_by_key = {(p["period"], "%s@%s" % (p["key"], p["f"])): p for p in phases}
    errors = []
    labels = 0
    tang742 = []
    for pid, recs in store.items():
        for key, rows in recs.items():
            phase = phase_by_key.get((pid, key))
            if phase is None:
                errors.append(("unknown phase", pid, key))
                continue
            roots = []
            for idx, f in enumerate(phase["po"]):
                g = geom_of(f)
                if g is not None and not g.is_empty and f.get("r") != "neighbor":
                    roots.append((idx, f, g))
            root_tree = STRtree([g for _, _, g in roots]) if roots else None
            # Reproduce the browser assignment of each region to its parent
            # root, so the "inside a child region" test only checks the label
            # owner's own children (regions of other unexpanded roots are not
            # painted at the same time).
            region_by_parent = {}
            for rf in phase.get("rg") or []:
                rg = geom_of(rf)
                if rg is None or rg.is_empty:
                    continue
                a = rf.get("a")
                owner = None
                if a:
                    pt = Point(a)
                    best = None; best_area = 1e99
                    for ridx, pf, pg in roots:
                        if pg.geom_type not in ("Polygon", "MultiPolygon"):
                            continue
                        if pg.contains(pt) and pg.area < best_area:
                            best_area = pg.area; best = ridx
                    if best is None:
                        nearest = None; nd = 4.5
                        for ridx, pf, pg in roots:
                            d = pg.distance(pt)
                            if d < nd:
                                nd = d; nearest = ridx
                        best = nearest
                    owner = best
                if owner is not None:
                    region_by_parent.setdefault(owner, []).append(rg)
            region_trees = {k: STRtree(v) for k, v in region_by_parent.items() if v}
            for rec in rows:
                labels += 1
                i = rec.get("i")
                if not isinstance(i, int) or i < 0 or i >= len(phase["po"]):
                    errors.append(("bad index", pid, key, i)); continue
                target = phase["po"][i]
                if target.get("n") != rec.get("n") or target.get("r") != rec.get("r"):
                    errors.append(("target mismatch", pid, key, rec.get("n"), target.get("n"))); continue
                if target.get("r") == "neighbor":
                    errors.append(("neighbor target", pid, key, rec.get("n"))); continue
                a = rec.get("a")
                if not isinstance(a, list) or len(a) != 2:
                    errors.append(("bad anchor", pid, key, rec)); continue
                pt = Point(a)
                tg = geom_of(target)
                if tg is None or not tg.contains(pt):
                    errors.append(("anchor outside target", pid, key, rec.get("n"), a))
                own_tree = region_trees.get(i)
                if own_tree is not None and len(own_tree.query(pt, predicate="within")) > 0:
                    errors.append(("anchor inside a region child", pid, key, rec.get("n"), a))
                if root_tree is not None:
                    hits = root_tree.query(pt, predicate="within")
                    if any(roots[h][0] != i for h in hits):
                        errors.append(("anchor inside another root", pid, key, rec.get("n"), a))
                if not land.contains(pt):
                    errors.append(("anchor off land", pid, key, rec.get("n"), a))
                if pid == "tang" and rec.get("n") == "唐" and phase["f"] <= 742 <= phase["u"]:
                    tang742.append((tuple(round(v, 3) for v in a), rec.get("area")))
    if len(tang742) != 5:
        errors.append(("742 Tang label count", len(tang742), tang742))
    print("高级政区缺环标注校验：分期文件 %d，标注 %d，742 唐 %d，错误 %d" % (
        len(store), labels, len(tang742), len(errors)))
    for e in errors[:20]:
        print("ERR", e)
    if errors:
        raise SystemExit(1)

if __name__ == "__main__":
    main()

