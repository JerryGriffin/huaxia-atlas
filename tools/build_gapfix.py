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
        for poly in polygons_of(union_all):
            for ring in poly.interiors:
                hole = Polygon(ring)
                if not hole.is_valid:
                    hole = hole.buffer(0)
                if hole.area < MIN_PATCH_AREA:
                    continue
                for piece in polygons_of(hole.intersection(mask)):
                    if piece.area < MIN_PATCH_AREA or not piece.is_valid:
                        if not piece.is_valid:
                            piece = piece.buffer(0)
                        if piece.is_empty or piece.area < MIN_PATCH_AREA:
                            continue
                    adj = []
                    for idx, f, g in feats:
                        shared = piece.boundary.intersection(g.boundary).length
                        if shared > 1e-4:
                            adj.append((shared, idx, f, g))
                    if not adj:
                        nearest = sorted(((piece.distance(g), idx, f) for idx, f, g in feats), key=lambda x: x[0])
                        if nearest and nearest[0][0] < 0.5:
                            idx, f = nearest[0][1], nearest[0][2]
                            adj.append((1e-6, idx, f, None))
                        else:
                            continue
                    max_all = max(x[0] for x in adj)
                    selected = [x for x in adj if x[2]["r"] in ROLES]
                    if selected and max(x[0] for x in selected) >= SEL_THRESHOLD * max_all:
                        pool = selected
                    else:
                        pool = adj
                    pool.sort(key=lambda x: (-x[0], ROLE_PRIORITY.get(x[2]["r"], 9), x[2]["n"]))
                    shared, idx, target, _ = pool[0]
                    js = patch_js(piece)
                    if not js:
                        continue
                    patches.append({"i": idx, "n": target["n"], "r": target["r"], "g": js})
                    stats["patches"] += 1
                    stats["area"] += piece.area
                    stats["by_role"][target["r"]] += 1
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


if __name__ == "__main__":
    main()
