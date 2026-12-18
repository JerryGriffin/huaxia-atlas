#!/usr/bin/env python3
"""Validate the completed high-level region layer (v1.26).

Every non-neighbour polity that has high-level region children (道/路/省/郡 …)
must be fully partitioned by those children on land, without overlaps or
overhang, and without relying on the old `data/regiongaps` parent-colour
pockets.  The check mirrors `app.js` region -> parent assignment (seat anchor
inside the smallest polity, else nearest within 4.5 degrees) and reports the
worst residuals.  It also asserts that `data/regiongaps` is empty, because the
source gaps have been filled by `tools/build_region_fills.py`.

Usage: py tools/validate_region_gaps.py .
"""
from __future__ import annotations
import json, sys, time
from pathlib import Path
from shapely import make_valid
from shapely.geometry import Point, shape
from shapely.ops import unary_union

MIN_COMPONENT = 0.001      # square degrees: any visible gap must be gone
MAX_PARENT_GAP = 0.02      # square degrees: total numerical residual per parent
MAX_PARENT_OVERLAP = 0.01  # square degrees
MAX_PARENT_OUTSIDE = 0.01  # square degrees: clipped region must stay in parent


def geom_of(f):
    g = f.get("g")
    if not g:
        return None
    try:
        return make_valid(shape({"type": g["t"], "coordinates": g["c"]}))
    except Exception:
        return None


def parts(g):
    if g is None or g.is_empty:
        return []
    if g.geom_type == "Polygon":
        return [g]
    if g.geom_type == "MultiPolygon":
        return list(g.geoms)
    if hasattr(g, "geoms"):
        out = []
        for x in g.geoms:
            out.extend(parts(x))
        return out
    return []


def clean(g):
    if g is None or g.is_empty:
        return None
    if not g.is_valid:
        g = make_valid(g)
    ps = [p for p in parts(g) if p.area > 0]
    return unary_union(ps) if ps else None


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
    land_fc = json.loads((inp / "land.geojson").read_text(encoding="utf-8"))
    land = unary_union([shape(f["geometry"]).buffer(0) for f in land_fc["features"]])
    gaps_store = read_store(root, "regiongaps", "window.AtlasRegionGaps[")
    errors = []
    labels = 0
    for pid, recs in gaps_store.items():
        for key, rows in recs.items():
            for rec in rows:
                labels += 1
                if len(errors) < 20:
                    errors.append(("unfilled source-gap label still present", pid, key, rec.get("n"), rec.get("area")))

    stats = {"phases_rg": 0, "parents": 0, "regions": 0, "unassigned": 0,
             "gap_total": 0.0, "max_gap_piece": 0.0, "max_parent_gap": 0.0,
             "overlap_total": 0.0, "outside_total": 0.0, "invalid": 0,
             "worst_parent": ""}
    per_period = {}
    started = time.time()
    for ph in phases:
        rg_rows = ph.get("rg") or []
        if not rg_rows:
            continue
        stats["phases_rg"] += 1
        pid = ph["period"]
        per_period.setdefault(pid, {"phases": 0, "regions": 0, "parents": 0,
                                    "gap": 0.0, "overlap": 0.0, "outside": 0.0})
        per_period[pid]["phases"] += 1
        drivable = []
        for idx, f in enumerate(ph["po"]):
            if f.get("r") == "neighbor":
                continue
            g = geom_of(f)
            if g is not None and not g.is_empty:
                drivable.append((idx, f, g))
        assigned = {}
        for rf in rg_rows:
            rg = geom_of(rf)
            if rg is None or rg.is_empty:
                stats["invalid"] += 1
                errors.append(("empty/invalid region geometry", pid, ph["f"], rf.get("n")))
                continue
            if not rg.is_valid:
                stats["invalid"] += 1
                errors.append(("invalid region geometry", pid, ph["f"], rf.get("n")))
            a = rf.get("a")
            parent = None
            if a:
                pt = Point(a)
                best_area = 1e99
                for idx, pf, pg in drivable:
                    if pg.geom_type not in ("Polygon", "MultiPolygon"):
                        continue
                    if pg.contains(pt) and pg.area < best_area:
                        best_area = pg.area
                        parent = idx
                if parent is None:
                    nd = 4.5
                    for idx, pf, pg in drivable:
                        d = pg.distance(pt)
                        if d < nd:
                            nd = d
                            parent = idx
            if parent is None:
                stats["unassigned"] += 1
                errors.append(("unassigned region", pid, ph["f"], rf.get("n"), a))
                continue
            assigned.setdefault(parent, []).append((rf, rg))
        for pidx, items in assigned.items():
            pf = ph["po"][pidx]
            pg = clean(geom_of(pf))
            if pg is None:
                continue
            stats["parents"] += 1
            per_period[pid]["parents"] += 1
            regs = []
            outside = 0.0
            for rf, rg in items:
                outside += rg.difference(pg).area
                regs.append(rg)
            stats["regions"] += len(items)
            per_period[pid]["regions"] += len(items)
            used = unary_union(regs)
            overlap = max(0.0, sum(g.area for g in regs) - used.area)
            gap = clean(pg.difference(used).intersection(land))
            gap_parts = parts(gap)
            gap_area = sum(c.area for c in gap_parts)
            max_piece = max((c.area for c in gap_parts), default=0.0)
            stats["gap_total"] += gap_area
            stats["overlap_total"] += overlap
            stats["outside_total"] += outside
            per_period[pid]["gap"] += gap_area
            per_period[pid]["overlap"] += overlap
            per_period[pid]["outside"] += outside
            if gap_area > stats["max_parent_gap"]:
                stats["max_parent_gap"] = gap_area
                stats["worst_parent"] = "%s %s %s gap=%.6f pieces=%d" % (
                    pid, ph["f"], pf.get("n"), gap_area, len(gap_parts))
            stats["max_gap_piece"] = max(stats["max_gap_piece"], max_piece)
            if gap_area > MAX_PARENT_GAP or max_piece >= MIN_COMPONENT:
                errors.append(("unfilled land gap", pid, ph["f"], pf.get("n"),
                               round(gap_area, 6), len(gap_parts), round(max_piece, 6)))
            if overlap > MAX_PARENT_OVERLAP:
                errors.append(("sibling region overlap", pid, ph["f"], pf.get("n"), round(overlap, 6)))
            if outside > MAX_PARENT_OUTSIDE:
                errors.append(("region outside parent", pid, ph["f"], pf.get("n"), round(outside, 6)))
    print("高级政区覆盖校验：%d 个有高级政区的分期，%d 个父政权，%d 个政区；"
          "残留缺口 %.4f 平方度（最大单片 %.5f，最差父政权：%s），"
          "兄弟重叠 %.4f，越出父面 %.4f，无效 %d，未归属 %d，旧缺环标注 %d；%d 项错误；用时 %.1fs" % (
              stats["phases_rg"], stats["parents"], stats["regions"],
              stats["gap_total"], stats["max_gap_piece"], stats["worst_parent"] or "无",
              stats["overlap_total"], stats["outside_total"], stats["invalid"],
              stats["unassigned"], labels, len(errors), time.time() - started))
    for e in errors[:25]:
        print("ERR", e)
    if errors:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
