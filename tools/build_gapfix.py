#!/usr/bin/env python3
"""Fill blank land pockets between polities and write data/gapfix/<period>.js.

The upstream polity snapshots occasionally leave a real hole between two or
more adjacent polygons (for example western Sichuan between Wei, Liu Bei,
Xiqiang and Xiangxiong in 220 CE).  The base map then shows raw land inside a
region that should be continuous territory.

This script finds interior holes in the union of all polity polygons of each
phase, clips them to the historical-China repair mask (the High-Qing maximum
extent, already used as a geographic reference, not as a culture clip), and
assigns each repair patch to an adjacent source feature.  The target is
preferentially a Chinese member (main/vassal/rival/protectorate) when it owns
at least half of the ordinary adjacency share; otherwise the adjacent
neighbour with the largest shared boundary receives the patch.  The patch is
merged into the target's geometry at runtime and is also fed into the
culture-union build.

Two v1.18 safeguards matter here:
* an interior ring may enclose an island that is another component of the
  same union (for example 鲜虞 inside a 晋 hole); only ``hole - union`` is
  genuinely empty land and may be filled;
* for the three pre-Qin periods, narrow open corridors between neighbours are
  bridged with a morphological closing (radius 0.8°), then any pockets that
  the new bridges enclose are filled too.  Open unclaimed frontiers are not
  invented.

Inputs:  .build/culture-input/phases.json and land.geojson
Outputs: data/gapfix/<period>.js   (window.AtlasGapfix[period], keyed "key@f")

Run order for a full rebuild:
    node tools/export_culture_inputs.js .
    py   tools/build_gapfix.py .
    py   tools/build_culture.py .
"""
from __future__ import annotations

import json
import sys
import time
from collections import defaultdict
from pathlib import Path

from shapely import set_precision
from shapely.geometry import Polygon, shape
from shapely.ops import unary_union

ROLES = {"main", "vassal", "rival", "protectorate"}
MIN_PATCH_AREA = 0.02        # square degrees; below this is a sub-pixel sliver
SEL_THRESHOLD = 0.5          # selected member share needed to beat a neighbour
OUTPUT_PRECISION = 0.0001    # 4 decimal degrees keeps seams invisible even at high zoom
ROLE_PRIORITY = {"main": 0, "vassal": 1, "rival": 2, "protectorate": 3, "neighbor": 4}

# v1.18: the earliest phases also leave narrow *open* gaps between neighbouring
# states (a blank corridor that reaches the map edge, so it is not an interior
# ring).  Those were especially visible in the Western Zhou and Spring-and-
# Autumn views.  For those three periods only, a morphological closing with a
# small radius bridges corridors up to roughly 2*CLOSE_RADIUS degrees wide;
# only pieces that actually touch at least two polities are accepted.  Huge
# unclaimed frontiers are left untouched (they are not "connections").
CLOSE_PERIODS = {"xizhou", "chunqiu", "zhanguo"}
CLOSE_RADIUS = 0.8
CLOSE_MIN_AREA = 0.05


def as_shape(g):
    if not g:
        return None
    return shape({"type": "Polygon" if g["t"] == "Polygon" else "MultiPolygon", "coordinates": g["c"]})


def polygons_of(geom):
    if geom is None or geom.is_empty:
        return []
    if geom.geom_type == "Polygon":
        return [geom]
    if geom.geom_type == "MultiPolygon":
        return list(geom.geoms)
    if hasattr(geom, "geoms"):
        out = []
        for part in geom.geoms:
            out.extend(polygons_of(part))
        return out
    return []


def round_coords(value, digits=4):
    if isinstance(value, (list, tuple)):
        if value and isinstance(value[0], (int, float)):
            return [round(float(x), digits) for x in value]
        return [round_coords(v, digits) for v in value]
    return value


def patch_js(poly):
    snp = set_precision(poly, OUTPUT_PRECISION, mode="valid_output")
    if snp is None or snp.is_empty:
        return None
    parts = polygons_of(snp)
    if not parts:
        return None
    rings = [[list(ring.coords) for ring in [p.exterior] + list(p.interiors)] for p in parts]
    return {"t": "MultiPolygon", "c": round_coords(rings)}


def choose_target(piece, feats, allow_nearest=True):
    """Return (index, target feature) for a repair patch, or None."""
    adj = []
    for idx, f, g in feats:
        shared = piece.boundary.intersection(g.boundary).length
        if shared > 1e-4:
            adj.append((shared, idx, f, g))
    if not adj:
        if not allow_nearest:
            return None
        nearest = sorted(((piece.distance(g), idx, f) for idx, f, g in feats), key=lambda x: x[0])
        if not nearest or nearest[0][0] >= 0.5:
            return None
        return nearest[0][1], nearest[0][2]
    max_all = max(x[0] for x in adj)
    selected = [x for x in adj if x[2]["r"] in ROLES]
    if selected and max(x[0] for x in selected) >= SEL_THRESHOLD * max_all:
        pool = selected
    else:
        pool = adj
    pool.sort(key=lambda x: (-x[0], ROLE_PRIORITY.get(x[2]["r"], 9), x[2]["n"]))
    shared, idx, target, _ = pool[0]
    return idx, target


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
    inp = root / ".build" / "culture-input"
    phases = json.loads((inp / "phases.json").read_text(encoding="utf-8"))["phases"]
    land_fc = json.loads((inp / "land.geojson").read_text(encoding="utf-8"))
    land = unary_union([shape(f["geometry"]).buffer(0) for f in land_fc["features"]])

    qing = next(p for p in phases if p["period"] == "qing" and p["key"] == "s_qing_d")
    mask = unary_union([as_shape(f["g"]).buffer(0) for f in qing["po"] if f["r"] in ROLES]).intersection(land).buffer(0)

    out = {}
    stats = {"patches": 0, "area": 0.0, "by_role": defaultdict(int), "phases": 0}
    stats["closure_patches"] = 0
    stats["closure_area"] = 0.0
    started = time.time()
    for phase in phases:
        feats = []
        for idx, f in enumerate(phase["po"]):
            geom = as_shape(f["g"])
            if geom is not None and not geom.is_empty:
                feats.append((idx, f, geom.buffer(0)))
        if not feats:
            continue
        union_all = unary_union([g for _, _, g in feats]).intersection(land)
        patches = []

        def add_patch(piece, target_idx, target, closure=False):
            if piece is None or piece.is_empty or piece.area < (CLOSE_MIN_AREA if closure else MIN_PATCH_AREA):
                return
            if not piece.is_valid:
                piece = piece.buffer(0)
            if piece.is_empty or piece.area < (CLOSE_MIN_AREA if closure else MIN_PATCH_AREA):
                return
            js = patch_js(piece)
            if not js:
                return
            rec = {"i": target_idx, "n": target["n"], "r": target["r"], "g": js}
            if closure:
                # Marks a corridor-bridging patch (not an original interior
                # hole); the browser tests use it to assert this pass ran.
                rec["c"] = 1
            patches.append(rec)
            stats["patches"] += 1
            stats["area"] += piece.area
            stats["by_role"][target["r"]] += 1
            if closure:
                stats["closure_patches"] += 1
                stats["closure_area"] += piece.area

        # 1. interior holes in the union of polities
        for poly in polygons_of(union_all):
            for ring in poly.interiors:
                hole = Polygon(ring)
                if not hole.is_valid:
                    hole = hole.buffer(0)
                if hole.area < MIN_PATCH_AREA:
                    continue
                # An interior ring of one polygon can contain an island that is
                # a separate component of the same union (e.g. 鲜虞 inside a
                # hole of 晋's polygon).  Only the part of the hole that is not
                # covered by any feature is genuinely empty; filling the whole
                # ring would paint 晋 over 鲜虞 and create an overlap.
                empty = hole.difference(union_all)
                if empty.is_empty:
                    continue
                for piece in polygons_of(empty.intersection(mask)):
                    if piece.area < MIN_PATCH_AREA:
                        continue
                    if not piece.is_valid:
                        piece = piece.buffer(0)
                    if piece.is_empty or piece.area < MIN_PATCH_AREA:
                        continue
                    picked = choose_target(piece, feats, allow_nearest=True)
                    if not picked:
                        continue
                    target_idx, target = picked
                    add_patch(piece, target_idx, target)

        # 2. narrow open corridors between neighbours in the pre-Qin phases.
        # Close only after the real interior holes are filled; the extra
        # pieces are therefore genuine inter-polity gaps, not leftover holes.
        if phase["period"] in CLOSE_PERIODS:
            # Iterate: a closing bridge can seal an open blank into a hole, and
            # filling that hole can expose another narrow corridor.  Repeat
            # until neither pass adds a patch (capped to keep pathological
            # inputs bounded).
            for _pass in range(4):
                before_pass = len(patches)
                current_union = unary_union(
                    [union_all] + [as_shape(p["g"]) for p in patches]).intersection(land).buffer(0)
                closed = current_union.buffer(CLOSE_RADIUS, join_style=1).buffer(-CLOSE_RADIUS, join_style=1)
                gaps = closed.difference(current_union).intersection(mask).intersection(land)
                for piece in polygons_of(gaps):
                    if piece.area < CLOSE_MIN_AREA:
                        continue
                    # A closing piece on the outside of a single convex corner
                    # is just a rounded wobble; keep only corridors touching
                    # >= 2 polities.  This also keeps the outer frontier
                    # unchanged.
                    touching = sum(1 for _, _, g in feats
                                   if piece.boundary.intersection(g.boundary).length > 1e-4)
                    if touching < 2:
                        continue
                    picked = choose_target(piece, feats, allow_nearest=False)
                    if not picked:
                        continue
                    target_idx, target = picked
                    add_patch(piece, target_idx, target, closure=True)

                # Fill any land pocket that the new bridges just enclosed.
                patched_union = unary_union(
                    [union_all] + [as_shape(p["g"]) for p in patches]).intersection(land).buffer(0)
                for poly in polygons_of(patched_union):
                    for ring in poly.interiors:
                        hole = Polygon(ring)
                        if not hole.is_valid:
                            hole = hole.buffer(0)
                        if hole.area < MIN_PATCH_AREA:
                            continue
                        # Same island guard as the first pass, now against the
                        # union that already contains the closing bridges.
                        empty = hole.difference(patched_union)
                        if empty.is_empty:
                            continue
                        for piece in polygons_of(empty.intersection(mask)):
                            if piece.area < MIN_PATCH_AREA:
                                continue
                            if not piece.is_valid:
                                piece = piece.buffer(0)
                            if piece.is_empty or piece.area < MIN_PATCH_AREA:
                                continue
                            picked = choose_target(piece, feats, allow_nearest=True)
                            if not picked:
                                continue
                            target_idx, target = picked
                            add_patch(piece, target_idx, target)
                if len(patches) == before_pass:
                    break

        if patches:
            out.setdefault(phase["period"], {})["%s@%s" % (phase["key"], phase["f"])] = patches
            stats["phases"] += 1

    out_dir = root / "data" / "gapfix"
    out_dir.mkdir(parents=True, exist_ok=True)
    # Old per-period files are removed so a deleted period cannot linger.
    for old in out_dir.glob("*.js"):
        old.unlink()
    periods = sorted({phase["period"] for phase in phases})
    total_bytes = 0
    for period in periods:
        recs = out.get(period, {})
        payload = ("(function(){window.AtlasGapfix=window.AtlasGapfix||{};window.AtlasGapfix[" +
                   json.dumps(period) + "]=" +
                   json.dumps(recs, ensure_ascii=False, separators=(",", ":")) + ";})();\n")
        path = out_dir / (period + ".js")
        path.write_text(payload, encoding="utf-8")
        total_bytes += len(payload.encode("utf-8"))
    legacy = root / "data" / "gapfix.js"
    if legacy.exists():
        legacy.unlink()
    print("空洞修补：%d 个分期、%d 处补片，累计 %.2f 平方度；写入 %s/*.js（%d 个分期，%.2f MB），用时 %.1fs" % (
        stats["phases"], stats["patches"], stats["area"], out_dir, len(periods),
        total_bytes / 1024 / 1024, time.time() - started))
    print("按目标角色：", dict(stats["by_role"]))
    print("其中先秦开缝闭合补片：%d 处、%.2f 平方度（闭合半径 %.2f°）" % (
        stats["closure_patches"], stats["closure_area"], CLOSE_RADIUS))


if __name__ == "__main__":
    main()
