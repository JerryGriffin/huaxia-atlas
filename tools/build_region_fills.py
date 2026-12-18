#!/usr/bin/env python3
"""Complete the high-level region (道/路/省/郡 …) layer of every phase.

v1.26: the Jiangshan Atlas high-level polygons do not cover their parent polity
polygons completely; in addition, many region polygons extend outside the
polity they belong to.  This script produces a complete, non-overlapping
partition of every non-neighbour polity that has high-level children, using
only sourced geometry as the starting point:

  1. Assign each region to its parent polity exactly as the browser does
     (seat anchor inside the smallest polity, else nearest within 4.5 degrees).
  2. Clip every region to its parent polity.
  3. Resolve the (small) overlaps between sibling regions: the smaller region
     keeps the shared overlap, the larger one yields (deterministic).
  4. Compute the remaining land gap of the parent polity.  Every gap component
     at or above --min-area is merged into the sibling region with which it
     shares the longest boundary (nearest sibling when it is an island /
     detached piece).  No new unit is invented and no arbitrary new boundary is
     drawn: the new edge is either the parent's sourced outer border or the
     boundary of the surviving sourced region that absorbed the gap.
  5. Write the completed regions to data/polities/<period>.js (--apply).

Sources used for this completion are recorded in docs/DATA_REVIEW.md.  The
remaining gaps below --min-area are numerical slivers; they are reported, not
hidden.  `tools/validate_region_gaps.py` re-checks the result.

Usage:
  py tools/build_region_fills.py .                 # dry run, writes .build/region-fills
  py tools/build_region_fills.py . --apply         # also rewrite data/polities/*.js
  py tools/build_region_fills.py . --min-area 0.000001
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from collections import defaultdict
from pathlib import Path

from shapely import make_valid
from shapely.geometry import Point, shape
from shapely.ops import unary_union

POLITY_RE = re.compile(
    r'^(.*?window\.AtlasData\.polities\["([^"]+)"\]=)(.*?)(;\r?\n\}\)\(\);\s*)$',
    re.S,
)


def geom(f):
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
    """Return a valid Polygon/MultiPolygon (or None) without line fragments."""
    if g is None or g.is_empty:
        return None
    if not g.is_valid:
        g = make_valid(g)
    ps = parts(g)
    if not ps:
        return None
    ps = [p for p in ps if p.area > 0]
    if not ps:
        return None
    return unary_union(ps)


def geojson_geom(g):
    """Polygon/MultiPolygon -> lightweight {t,c} with 4-decimal coordinates."""
    ps = parts(g)
    if not ps:
        return None

    def ring(coords):
        out = []
        for x, y in coords:
            xy = [round(float(x), 4), round(float(y), 4)]
            if not out or out[-1] != xy:
                out.append(xy)
        if out and out[0] != out[-1]:
            out.append(out[0][:])
        return out

    polys = []
    for p in ps:
        ext = ring(p.exterior.coords)
        if len(ext) < 4:
            continue
        holes = []
        for h in p.interiors:
            hr = ring(h.coords)
            if len(hr) >= 4:
                holes.append(hr)
        polys.append([ext] + holes)
    if not polys:
        return None
    if len(polys) == 1:
        return {"t": "Polygon", "c": polys[0]}
    return {"t": "MultiPolygon", "c": polys}


def assign_regions(phase):
    """Mirror app.js buildHierarchy: region anchor -> smallest containing root."""
    drivable = []
    for idx, f in enumerate(phase["po"]):
        if f.get("r") == "neighbor":
            continue
        g = geom(f)
        if g is not None and not g.is_empty:
            drivable.append((idx, f, g))
    assigned = defaultdict(list)
    for rf in phase.get("rg") or []:
        rg = geom(rf)
        if rg is None or rg.is_empty:
            continue
        a = rf.get("a")
        best = None
        if a:
            pt = Point(a)
            best_area = 1e99
            for idx, pf, pg in drivable:
                if pg.geom_type not in ("Polygon", "MultiPolygon"):
                    continue
                if pg.contains(pt) and pg.area < best_area:
                    best_area = pg.area
                    best = (idx, pf, pg)
            if best is None:
                nd = 4.5
                for idx, pf, pg in drivable:
                    d = pg.distance(pt)
                    if d < nd:
                        nd = d
                        best = (idx, pf, pg)
        if best is not None:
            assigned[best[0]].append((rf, rg))
    return drivable, assigned


def fill_phase(phase, land, min_area):
    drivable, assigned = assign_regions(phase)
    new_rg = []
    stats = {
        "parents": 0,
        "regions": 0,
        "clipped": 0,
        "overlap_resolved": 0.0,
        "swallowed": 0,
        "empty_clip": 0,
        "gap_before": 0.0,
        "gap_filled": 0.0,
        "fill_pieces": 0,
        "residual": 0.0,
        "residual_pieces": 0,
        "max_residual": 0.0,
        "outside_before": 0.0,
    }
    out_by_id = {}
    for pidx, items in assigned.items():
        pf = phase["po"][pidx]
        pg = clean(geom(pf))
        if pg is None:
            continue
        stats["parents"] += 1
        stats["regions"] += len(items)
        clipped = []
        for rf, rg in items:
            outside = rg.difference(pg).area
            stats["outside_before"] += outside
            c = clean(rg.intersection(pg))
            if c is None or c.is_empty:
                stats["empty_clip"] += 1
                # Never drop a sourced unit silently: keep it as clipped to the
                # nearest land-parent part is impossible, so record and leave
                # its original geometry out of the partition.
                continue
            if outside > 1e-4:
                stats["clipped"] += 1
            clipped.append([rf, c])
        if not clipped:
            continue
        # Resolve sibling overlaps: smaller region wins the overlap.
        clipped.sort(key=lambda x: x[1].area)
        kept = []
        used = None
        for rf, c in clipped:
            before = c.area
            if used is not None:
                c = clean(c.difference(used))
            if c is None or c.is_empty:
                stats["swallowed"] += 1
                continue
            stats["overlap_resolved"] += max(0.0, before - c.area)
            kept.append([rf, c])
            used = c if used is None else unary_union([used, c])
        if not kept:
            continue
        gap = clean(pg.difference(used).intersection(land))
        gap_comps = [c for c in parts(gap) if c.area > 1e-9]
        stats["gap_before"] += sum(c.area for c in gap_comps)
        fillable = [c for c in gap_comps if c.area >= min_area]
        # Group gap pieces by target sibling (longest shared border, then
        # nearest).  Union each target's pieces once.
        by_target = defaultdict(list)
        for c in fillable:
            best = None
            best_len = -1.0
            best_dist = 1e99
            for k, (rf, reg) in enumerate(kept):
                L = 0.0
                if reg.intersects(c):
                    try:
                        L = reg.boundary.intersection(c.boundary).length
                    except Exception:
                        L = 0.0
                d = reg.distance(c)
                if L > best_len + 1e-12 or (abs(L - best_len) <= 1e-12 and d < best_dist):
                    best = k
                    best_len = L
                    best_dist = d
            if best is not None:
                by_target[best].append(c)
        for k, pieces in by_target.items():
            rf, reg = kept[k]
            merged = clean(unary_union([reg] + pieces))
            if merged is not None:
                kept[k][1] = merged
                stats["fill_pieces"] += len(pieces)
                stats["gap_filled"] += sum(c.area for c in pieces)
        # Residual below --min-area, and any un-targeted piece.
        final_union = unary_union([c for rf, c in kept])
        resid = clean(pg.difference(final_union).intersection(land))
        rcomps = [c for c in parts(resid) if c.area > 1e-9]
        stats["residual"] += sum(c.area for c in rcomps)
        stats["residual_pieces"] += len(rcomps)
        if rcomps:
            stats["max_residual"] = max(stats["max_residual"], max(c.area for c in rcomps))
        for k, (rf, c) in enumerate(kept):
            g = geojson_geom(c)
            if g is not None:
                out_by_id[id(rf)] = g
    for rf in phase.get("rg") or []:
        ng = out_by_id.get(id(rf))
        if ng is None:
            new_rg.append(rf)
        else:
            new_rg.append({"n": rf["n"], "k": rf.get("k", ""), "a": rf.get("a"), "g": ng})
    return new_rg, stats


def apply_period(root, period_id, phase_updates):
    path = root / "data" / "polities" / (period_id + ".js")
    text = path.read_text(encoding="utf-8")
    m = POLITY_RE.match(text)
    if not m:
        raise RuntimeError("无法解析政区文件：" + str(path))
    prefix, pid, body, suffix = m.groups()
    data = json.loads(body)
    changed = 0
    for ph in data["phases"]:
        key = "%s@%s" % (ph["key"], ph["f"])
        if key in phase_updates:
            ph["rg"] = phase_updates[key]
            changed += 1
    payload = prefix + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + suffix
    path.write_text(payload, encoding="utf-8")
    return changed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("root", nargs="?", default=".")
    ap.add_argument("--apply", action="store_true", help="rewrite data/polities/*.js")
    ap.add_argument("--min-area", type=float, default=0.000001,
                    help="fill gap components at or above this many square degrees")
    ap.add_argument("--only", default="", help="comma separated period ids (debug)")
    args = ap.parse_args()
    root = Path(args.root).resolve()
    inp = root / ".build" / "culture-input"
    phases = json.loads((inp / "phases.json").read_text(encoding="utf-8"))["phases"]
    land_fc = json.loads((inp / "land.geojson").read_text(encoding="utf-8"))
    land = unary_union([shape(f["geometry"]).buffer(0) for f in land_fc["features"]])
    only = set(x for x in args.only.split(",") if x)

    out_dir = root / ".build" / "region-fills"
    out_dir.mkdir(parents=True, exist_ok=True)
    all_stats = {}
    updates = defaultdict(dict)
    total = defaultdict(float)
    started = time.time()
    for n, ph in enumerate(phases):
        pid = ph["period"]
        if only and pid not in only:
            continue
        if not ph.get("rg"):
            continue
        new_rg, st = fill_phase(ph, land, args.min_area)
        key = "%s@%s" % (ph["key"], ph["f"])
        updates[pid][key] = new_rg
        st["period"] = pid
        st["f"] = ph["f"]
        all_stats["%s/%s" % (pid, key)] = st
        for k, v in st.items():
            if isinstance(v, (int, float)):
                total[k] += v
        print("%s %s %s gap_before=%.2f filled=%.2f resid=%.4f pieces=%d/%d" % (
            pid, ph["f"], ph["key"], st["gap_before"], st["gap_filled"],
            st["residual"], st["fill_pieces"], st["residual_pieces"]), flush=True)
    for pid in sorted(updates):
        (out_dir / (pid + ".json")).write_text(
            json.dumps(updates[pid], ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8")
    (out_dir / "_stats.json").write_text(
        json.dumps(all_stats, ensure_ascii=False), encoding="utf-8")
    print("TOTAL phases=%d gap_before=%.2f filled=%.2f residual=%.6f residual_pieces=%d max_residual=%.6f fill_pieces=%d outside_before=%.1f time=%.1fs" % (
        len(all_stats), total["gap_before"], total["gap_filled"], total["residual"],
        int(total["residual_pieces"]), total["max_residual"], int(total["fill_pieces"]),
        total["outside_before"], time.time() - started))
    if args.apply:
        for pid in sorted(updates):
            changed = apply_period(root, pid, updates[pid])
            print("applied", pid, changed, "phases")
        print("wrote data/polities/*.js")


if __name__ == "__main__":
    main()
