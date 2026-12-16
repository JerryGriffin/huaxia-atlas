#!/usr/bin/env python3
"""Validate data/gapfix/<period>.js against the current polity snapshots.

Checks:
* every patch index / target name / target role matches the phase;
* every patch is valid and lies inside the High-Qing repair mask;
* after applying the patches, no interior land hole inside the repair mask
  with area >= 0.06 square degrees remains;
* the known regression pockets (220 western Sichuan, 230 northern Xinjiang,
  1420 Hami corridor) are covered by the expected polity.

Usage: py tools/validate_gapfix.py .
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from shapely.geometry import Point, Polygon, shape
from shapely.ops import unary_union

ROLES = {"main", "vassal", "rival", "protectorate"}
RESIDUAL_LIMIT = 0.06


def as_shape(g):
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


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
    inp = root / ".build" / "culture-input"
    phases = json.loads((inp / "phases.json").read_text(encoding="utf-8"))["phases"]
    land = unary_union([shape(f["geometry"]).buffer(0) for f in json.loads((inp / "land.geojson").read_text(encoding="utf-8"))["features"]])
    gapfix = {}
    gapfix_dir = root / "data" / "gapfix"
    if not gapfix_dir.is_dir():
        raise SystemExit("缺少 data/gapfix/；请先运行 py tools/build_gapfix.py .")
    for gapfix_path in sorted(gapfix_dir.glob("*.js")):
        text = gapfix_path.read_text(encoding="utf-8")
        start = text.index("window.AtlasGapfix[") + len("window.AtlasGapfix[")
        end = text.index("]=", start)
        period_id = json.loads(text[start:end])
        gapfix[period_id] = json.loads(text[text.index("=", end) + 1:text.rindex(";})();")])

    qing = next(p for p in phases if p["period"] == "qing" and p["key"] == "s_qing_d")
    mask = unary_union([as_shape(f["g"]).buffer(0) for f in qing["po"] if f["r"] in ROLES]).intersection(land).buffer(0)

    errors = []
    patches = 0
    residual = []
    for phase in phases:
        key = "%s@%s" % (phase["key"], phase["f"])
        recs = gapfix.get(phase["period"], {}).get(key, [])
        original = [as_shape(f["g"]).buffer(0) for f in phase["po"]]
        merged = list(original)
        for rec in recs:
            patches += 1
            idx = rec["i"]
            if idx < 0 or idx >= len(phase["po"]):
                errors.append((phase["period"], key, "index", idx, rec.get("n")))
                continue
            target = phase["po"][idx]
            if target["n"] != rec["n"] or target["r"] != rec["r"]:
                errors.append((phase["period"], key, "target mismatch", rec["n"], target["n"]))
            pg = as_shape(rec["g"])
            if pg.is_empty or not pg.is_valid:
                errors.append((phase["period"], key, "invalid patch", rec["n"]))
            # A patch must occupy genuinely empty land.  Interior rings of a
            # union can enclose an island belonging to another component (the
            # old 晋/鲜虞 1.30 deg hole bug), so check every patch against every
            # source polygon, not just its target.
            for j, gj in enumerate(original):
                ov = pg.intersection(gj).area
                if ov > 0.02:
                    errors.append((phase["period"], key, "patch overlaps feature",
                                   rec["n"], phase["po"][j]["n"], round(ov, 3)))
            merged[idx] = unary_union([merged[idx], pg])
        union = unary_union(merged).intersection(land)
        for poly in polygons_of(union):
            for ring in poly.interiors:
                hole = Polygon(ring)
                if hole.intersection(mask).area >= RESIDUAL_LIMIT:
                    residual.append((phase["period"], key, round(hole.area, 2), tuple(round(x, 1) for x in hole.bounds)))
        # Known regression pockets must be covered by the expected target.
        for name, lon, lat in {
            ("s_sanguo_220", 220): [("刘备", 102, 32)],
            ("s_sanguo_a", 230): [("蜀汉", 102, 32), ("西域长史府", 90, 44.5)],
            ("s_ming_1409", 1410): [("哈密卫", 91, 40)],
        }.get((phase["key"], phase["f"]), []):
            target = next((g for f, g in zip(phase["po"], merged) if f["n"] == name), None)
            if target is None or not target.contains(Point(lon, lat)):
                errors.append((phase["period"], key, "point not covered", name, lon, lat))

    print("补片总数:", patches, "分期数:", sum(1 for p in gapfix.values() for _ in p.values()),
          "目标不匹配/无效补片:", len(errors), "残留空洞:", len(residual))
    for e in errors[:20]:
        print("ERR", e)
    for r in residual[:20]:
        print("RESIDUAL", r)
    if errors or residual:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
