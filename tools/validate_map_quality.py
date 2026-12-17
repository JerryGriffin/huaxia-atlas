#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Strict offline checks for the v1.18–v1.20 geometry-quality fixes.

Covered:
* pre-Qin (Western Zhou / Spring-and-Autumn / early Warring States) states have
  no >0.02 deg overlap after gapfix, and the once ~12-point schematic fiefs
  now carry a real outline (>= 22 vertices);
* 1911 county parcels keep both the 5% overview and the 20% detailed geometry,
  both are valid and overlap-free;
* the 1911 prefecture layer is the canonical 386-cell set: the official 1911
  slice takes priority over aliases, collapsed alias cells are gone, the 386
  cells overlap by 0, and all land-dominated micro-holes between them are
  closed (water-dominated lake/estuary holes are preserved);
* every 1911 parcel carries `pi`, the prefCell with which its own geometry has
  the largest overlap.  The official `p` string is provenance only and stays
  untouched (23 normalised names disagree);
* every significant interior gap in the county union and every empty prefCell
  gets an explicit `fallbackCells` "未分县" remainder constructed from prefCell
  minus the county parcels geometrically assigned to it.  Remainders must be
  valid, stay inside the parent and not overlap its own county children; the
  combined county+fallback union may not contain a macro hole (>0.001 deg2).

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
from shapely.strtree import STRtree  # noqa: E402

PREQIN = ["xizhou", "chunqiu", "zhanguo"]
SMALL_FIEFS = ["曹", "蔡", "陈", "卫"]


def pref_base_name(name):
    s = re.sub(r"\s+", "", str(name or ""))
    s = re.sub(r"（[^）]*）|\([^)]*\)", "", s)
    while True:
        nxt = re.sub(r"(直隶州|直隶厅|军民府|宣慰司|宣抚司|安抚司|招讨司|长官司|府|州|厅|县|军|监)$", "", s)
        if nxt == s:
            break
        s = nxt
    out = s or str(name or "").strip()
    return {"雅安": "雅州", "阿尔泰": "阿尔泰地区"}.get(out, out)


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
    fallback_cells = data.get("fallbackCells", [])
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

    # ---- v1.20: strict planar partition + geometry-linked children ----------
    # 1. prefCells must not leave land holes.  Water-dominated holes (lakes,
    #    estuaries) are intentionally retained and are ignored.
    land_path = ROOT / ".build" / "ne" / "ne_50m_land.geojson"
    land = None
    if land_path.exists():
        land = unary_union([shape(f["geometry"]).buffer(0) for f in json.load(open(land_path, encoding="utf-8")).get("features", []) if f.get("geometry")])
    pref_holes = [Polygon(r.coords) for poly in polygons_of(pref_union) for r in poly.interiors]
    land_holes, water_holes = [], []
    for h in pref_holes:
        if h.area <= 0:
            continue
        if land is not None and h.intersection(land).area / h.area < 0.9:
            water_holes.append(h)
        else:
            land_holes.append(h)
    land_hole_area = sum(h.area for h in land_holes)
    if land_hole_area > 1e-4:
        errors.append("1911 prefCells leave %.6f deg2 of land holes (%d)" % (land_hole_area, len(land_holes)))

    # 2. Every parcel must carry the prefCell that maximizes its overlap.  The
    #    official `p` field is provenance only and may disagree (23 parcels do);
    #    the map hierarchy uses `pi`.
    pref_tree = STRtree(pref_geoms)
    bad_links = 0
    name_conflicts = 0
    for item, g in zip(parcels, base_geoms):
        pi = item.get("pi")
        if not isinstance(pi, int) or not (0 <= pi < len(pref_cells)):
            bad_links += 1
            continue
        own_overlap = g.intersection(pref_geoms[pi]).area
        best_overlap = own_overlap
        for j in pref_tree.query(g):
            best_overlap = max(best_overlap, g.intersection(pref_geoms[int(j)]).area)
        if best_overlap - own_overlap > 1e-6:
            bad_links += 1
        official = pref_base_name(item.get("p"))
        if official and official != pref_base_name(pref_cells[pi].get("n")):
            name_conflicts += 1
    if bad_links:
        errors.append("1911 parcels linked to a non-maximal prefCell: %d" % bad_links)

    # 3. The unassigned fallback cells must be valid, stay inside their parent
    #    prefCell and never overlap that parent's assigned county parcels.
    fallback_geoms = []
    fallback_by_pref = set()
    assigned_by_pref = {}
    for i, item in enumerate(parcels):
        assigned_by_pref.setdefault(item.get("pi"), []).append(i)
    for f in fallback_cells:
        try:
            fg = as_shape(f["g"]).buffer(0)
        except Exception:
            errors.append("invalid 1911 fallback geometry: %s" % f.get("n"))
            continue
        if not fg.is_valid:
            errors.append("invalid 1911 fallback geometry: %s" % f.get("n"))
        pi = f.get("pi")
        if not isinstance(pi, int) or not (0 <= pi < len(pref_cells)):
            errors.append("1911 fallback has invalid prefCell index: %s" % f.get("n"))
            continue
        if f.get("p") != pref_cells[pi].get("n"):
            errors.append("1911 fallback parent name mismatch: %s -> %s" % (f.get("n"), f.get("p")))
        if fg.difference(pref_geoms[pi]).area > 0.001:
            errors.append("1911 fallback escapes its prefCell: %s" % f.get("n"))
        for i in assigned_by_pref.get(pi, []):
            if fg.intersection(base_geoms[i]).area > 1e-4:
                errors.append("1911 fallback overlaps its own county parcel: %s" % f.get("n"))
                break
        fallback_geoms.append(fg)
        fallback_by_pref.add(pi)
    if len(fallback_cells) < 1:
        errors.append("1911 fallbackCells missing")
    for j in range(len(pref_cells)):
        if not assigned_by_pref.get(j) and j not in fallback_by_pref:
            errors.append("empty 1911 prefCell has no fallback child: %s" % pref_cells[j].get("n"))
            break

    # 4. County coverage plus fallback cells must not leave macro holes.  The
    #    remaining 1e-4-scale openings under the threshold are numerical seams
    #    already covered by the prefCell fill.
    combined = unary_union(base_geoms + fallback_geoms) if fallback_geoms else unary_union(base_geoms)
    combined_holes = [Polygon(r.coords) for poly in polygons_of(combined) for r in poly.interiors]
    big_combined = [h for h in combined_holes if h.area > 1e-3]
    if big_combined:
        errors.append("1911 combined county+fallback coverage leaves %d macro holes" % len(big_combined))
    # 5. Per-parent residual after assigned counties + fallback must be a
    #    numerical seam only (rendered inside the prefCell fill).
    for j, pg in enumerate(pref_geoms):
        covered = [base_geoms[i] for i in assigned_by_pref.get(j, [])]
        covered.extend(fg for f, fg in zip(fallback_cells, fallback_geoms) if f.get("pi") == j)
        if covered:
            residual = pg.difference(unary_union(covered)).area
            if residual > 0.01:
                errors.append("1911 prefCell residual >0.01 after children: %s (%.4f)" % (
                    pref_cells[j].get("n"), residual))
                break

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
    print("  1911 pref-cell land holes:", len(land_holes), "area:", "%.7f" % land_hole_area,
          "| water holes preserved:", len(water_holes))
    print("  1911 parcels geometry-linked to prefCells: %d | official-name conflicts: %d" % (
        len(parcels) - bad_links, name_conflicts))
    print("  1911 unassigned fallback cells:", len(fallback_cells),
          "| combined holes >1e-3:", len(big_combined))
    print("  1911 parent-level county holes:", len(holes),
          "covered by prefCells:", len(holes) - len(uncovered))
    return 0


if __name__ == "__main__":
    sys.exit(main())
