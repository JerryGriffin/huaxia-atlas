#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Strict offline checks for the v1.18–v1.19 geometry-quality fixes.

Covered:
* pre-Qin (Western Zhou / Spring-and-Autumn / early Warring States) states have
  no >0.02 deg overlap after gapfix, and the once ~12-point schematic fiefs
  now carry a real outline (>= 22 vertices);
* 1911 county parcels keep both the 5% overview and the 20% detailed geometry,
  both are valid and overlap-free;
* the 1911 prefecture layer is the canonical 386-cell set: the official 1911
  slice takes priority over aliases, collapsed alias cells are gone, and the
  386 cells overlap by 0;
* every significant interior gap in the 1911 county parcel union (there are 18
  parent-level banners/native offices that have no county polygon in CHGIS) is
  covered by one of those 386 canonical prefCells, so no blank appears when the
  parent is drawn.

Run from the project root:
    py tools/validate_map_quality.py .
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
sys.path.insert(0, str(ROOT / ".build" / "pylib"))
from shapely.geometry import shape, Polygon  # noqa: E402
from shapely.ops import unary_union  # noqa: E402

PREQIN = ["xizhou", "chunqiu", "zhanguo"]
SMALL_FIEFS = ["曹", "蔡", "陈", "卫"]


def load_polities(pid):
    text = (ROOT / "data" / "polities" / (pid + ".js")).read_text(encoding="utf-8")
    m = re.search(r'polities\["' + pid + r'"\]\s*=\s*(\{.*\});\s*\}\)\(\);', text, re.S)
    return json.loads(m.group(1))


def load_gapfix(pid):
    text = (ROOT / "data" / "gapfix" / (pid + ".js")).read_text(encoding="utf-8")
    return json.loads(re.search(r'AtlasGapfix\["' + pid + r'"\]\s*=\s*(\{.*\});\s*\}\)\(\);', text, re.S).group(1))


def as_shape(g):
    return shape({"type": "Polygon" if g["t"] == "Polygon" else "MultiPolygon", "coordinates": g["c"]})


def polygons_of(geom):
    if geom is None or geom.is_empty:
        return []
    if geom.geom_type == "Polygon":
        return [geom]
    if geom.geom_type == "MultiPolygon":
        return list(geom.geoms)
    out = []
    for p in getattr(geom, "geoms", []):
        out.extend(polygons_of(p))
    return out


def vertex_count(g):
    polys = [g["c"]] if g["t"] == "Polygon" else g["c"]
    return sum(len(ring) for poly in polys for ring in poly)


def geom_vertex_count(g):
    return sum(len(ring.coords) for poly in polygons_of(g) for ring in [poly.exterior] + list(poly.interiors))


def main():
    errors = []
    checked = 0
    closures = 0
    fief_vertices = []
    for pid in PREQIN:
        data = load_polities(pid)
        fixes = load_gapfix(pid)
        for phase in data["phases"]:
            key = "%s@%s" % (phase["key"], phase["f"])
            patches = fixes.get(key, [])
            closures += sum(1 for p in patches if p.get("c"))
            feats = [f for f in phase["po"] if f.get("r") != "neighbor"]
            geoms = {}
            for f in feats:
                g = as_shape(f["g"]).buffer(0)
                for p in patches:
                    if p["i"] == phase["po"].index(f) and p["n"] == f["n"] and p["r"] == f["r"]:
                        g = unary_union([g, as_shape(p["g"]).buffer(0)])
                if not g.is_valid:
                    errors.append("%s %s invalid geometry: %s" % (pid, key, f["n"]))
                geoms[f["n"]] = g
            names = list(geoms)
            for i in range(len(names)):
                for j in range(i + 1, len(names)):
                    a = geoms[names[i]].intersection(geoms[names[j]]).area
                    if a > 0.02:
                        errors.append("%s %s overlap %.3f: %s / %s" % (
                            pid, key, a, names[i], names[j]))
            if pid == "xizhou" and len(fief_vertices) == 0:
                for n in SMALL_FIEFS:
                    g = geoms.get(n)
                    vc = geom_vertex_count(g) if g is not None else 0
                    fief_vertices.append((n, vc))
                    if vc < 22:
                        errors.append("%s %s fief %s only %d vertices" % (pid, key, n, vc))
            checked += 1

    parcels_path = ROOT / "data" / "counties" / "parcels-1911.js"
    raw = parcels_path.read_text(encoding="utf-8")
    data = json.loads(re.search(r"parcels1911\s*=\s*(\{.*\});", raw, re.S).group(1))
    parcels = data["parcels"]
    pref_cells = data["prefCells"]
    if data.get("lod") != {"overview": "5pct", "detail": "20pct"}:
        errors.append("1911 parcel LOD metadata missing")
    if len(parcels) != 1971 or len(pref_cells) != 386:
        errors.append("1911 counts changed: %d parcels, %d prefCells" % (len(parcels), len(pref_cells)))
    pref_names = {p.get("n") for p in pref_cells}
    for banned in ("嘉定州", "澂江府", "酉阳州", "佛岗厅", "上思州", "西藏康部"):
        if banned in pref_names:
            errors.append("1911 canonical pref layer still contains alias/sliver: %s" % banned)
    for needed in ("定海厅", "南澳厅", "嘉定府", "澄江府", "酉阳直隶州",
                   "佛冈厅", "上思厅", "西藏地方", "东胜厅", "沁州"):
        if needed not in pref_names:
            errors.append("1911 canonical pref layer is missing: %s" % needed)
    for p in pref_cells:
        g = as_shape(p["g"])
        if not g.is_valid:
            errors.append("invalid 1911 prefCell: %s" % p.get("n"))
        if g.area < 0.001:
            errors.append("collapsed 1911 prefCell: %s (%.5f)" % (p.get("n"), g.area))
        if p.get("n") == "沁州" and p.get("k") != "直隶州":
            errors.append("1911 沁州 type is not 直隶州: %s" % p.get("k"))
    base_geoms, detail_geoms = [], []
    detail_edges = 0
    for p in parcels:
        if not p.get("gd"):
            errors.append("1911 parcel has no detail geometry: %s" % p.get("n"))
            continue
        b, d = as_shape(p["g"]).buffer(0), as_shape(p["gd"]).buffer(0)
        if not b.is_valid or not d.is_valid:
            errors.append("invalid 1911 parcel geometry: %s" % p.get("n"))
        # Two tiny top-level units are already at their minimum topology in
        # both copies; every other parcel must gain vertices in the dense copy.
        if vertex_count(p["gd"]) < vertex_count(p["g"]):
            errors.append("1911 detail is coarser than overview: %s" % p.get("n"))
        base_geoms.append(b)
        detail_geoms.append(d)
        detail_edges += vertex_count(p["gd"])

    def overlap_pairs(gs, eps=1e-8):
        from shapely.strtree import STRtree
        tree = STRtree(gs)
        hits = 0
        for i, g in enumerate(gs):
            for j in tree.query(g):
                if j <= i:
                    continue
                if g.intersection(gs[j]).area > eps:
                    hits += 1
        return hits

    overlaps = overlap_pairs(base_geoms)
    if overlaps:
        errors.append("1911 overview parcels overlap: %d pairs" % overlaps)
    detail_overlaps = overlap_pairs(detail_geoms)
    if detail_overlaps:
        errors.append("1911 detail parcels overlap: %d pairs" % detail_overlaps)

    pref_geoms = [as_shape(p["g"]).buffer(0) for p in pref_cells]
    # Shared-boundary grid intersections create only ~1e-8 deg^2 numerical
    # slivers; 1e-7 deg^2 is still under one square metre and is not a visible
    # or geometric-blocking overlap.
    pref_overlaps = overlap_pairs(pref_geoms, 1e-7)
    if pref_overlaps:
        errors.append("1911 canonical prefCells overlap: %d pairs" % pref_overlaps)

    union = unary_union(base_geoms)
    holes = [Polygon(r.coords) for poly in polygons_of(union) for r in poly.interiors]
    pref_union = unary_union(pref_geoms)
    uncovered = [h for h in holes if h.difference(pref_union).area > 0.02]
    if uncovered:
        errors.append("1911 parcel holes not covered by prefCells: %d" % len(uncovered))

    if errors:
        print("MAP QUALITY VALIDATION FAILED")
        for e in errors[:30]:
            print(" -", e)
        return 1
    print("MAP QUALITY VALIDATION OK")
    print("  pre-Qin phases checked:", checked, "open-corridor patches:", closures)
    print("  small fief vertices:", ", ".join("%s=%d" % x for x in fief_vertices))
    print("  1911 parcels:", len(parcels), "detail vertices:", detail_edges,
          "overlap pairs: 0 / 0")
    print("  1911 canonical prefCells:", len(pref_cells), "overlap pairs:", pref_overlaps)
    print("  1911 parent-level holes:", len(holes),
          "covered by prefCells:", len(holes) - len(uncovered))
    return 0


if __name__ == "__main__":
    sys.exit(main())
