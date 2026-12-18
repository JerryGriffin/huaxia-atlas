#!/usr/bin/env python3
"""Reconstruct Northern Song 1073-1104 polity and circuit outlines from Hartwell v5.

Why: the polity outlines in `data/polities/beisong.js` for phase
`s_beisong_b1` came from Historical Basemaps' coarse world snapshot, and the
23/24 Song circuits were hand-drawn approximations.  Both produce visible
straight boundary runs and disagree with real prefecture geography.  Hartwell
GIS v5 (doi:10.7910/DVN/29302) publishes a real 1080 prefecture layer with
`H_SUP_PROV` (Song / Liao / XiXia / Dali) and `H_CHINPROV` (circuit) fields.
The Chinese Historical GIS V6 time-series prefectures already in the project
are kept as the annual layer; this script only replaces the coarse phase-level
polity and circuit outlines.

Rules:
  * Song / Liao polity polygons are the union of Hartwell 1080 prefectures
    grouped by `H_SUP_PROV`; interior holes formed by missing prefectures are
    closed only after the circuit union is built.  Circuit gaps are then closed
    by `tools/build_region_fills.py` using the longest-shared-boundary rule.
  * XiXia / Dali use the Hartwell 1080 national polygons for those regimes.
  * Song circuits come from `H_CHINPROV`; Hartwell's `Liangzhe` records are
    grouped as 两浙路.  Liao circuits come from `H_CHINPROV`.
  * No synthetic/Voronoi polygons are generated and no names are invented.
  * The result is still a static 1080 slice used for 1073-1104; it is not a
    year-by-year survey.  Every output feature keeps its existing role, colour
    and identity; only phase-level geometry/anchor and region lists change.

Usage:
  py tools/build_hartwell_territories.py .            # rewrite data/polities/beisong.js
  py tools/build_hartwell_territories.py . --dry-run  # report only
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from collections import defaultdict
from pathlib import Path

from shapely.geometry import MultiPolygon, Polygon
from shapely.ops import unary_union
from shapely.validation import make_valid

TARGET_PERIOD = "beisong"
TARGET_PHASE = "s_beisong_b1"
TARGET_YEAR = 1080
MIN_PART = 0.001          # square degrees (~10 km^2); drops sub-pixel islets
DIGITS = 4                # consistent with build_region_fills.py output
POLITY_NAMES = {"Song Dynasty": "宋", "Liao Dynasty": "辽", "XiXia": "西夏", "Dali": "大理"}

REGION_MAP = {
    "京畿路": "京畿路",
    "京東東路": "京东东路",
    "京東西路": "京东西路",
    "京西南路": "京西南路",
    "京西北路": "京西北路",
    "河北東路": "河北东路",
    "河北西路": "河北西路",
    "河東路": "河东路",
    "永興路": "永兴军路",
    "秦鳳路": "秦凤路",
    "淮南東路": "淮南东路",
    "淮南西路": "淮南西路",
    "江南東路": "江南东路",
    "江南西路": "江南西路",
    "荊湖北路": "荆湖北路",
    "荊湖南路": "荆湖南路",
    "福建路": "福建路",
    "成都府路": "成都府路",
    "梓州路": "梓州路",
    "利州路": "利州路",
    "夔州路": "夔州路",
    "廣南東路": "广南东路",
    "廣南西路": "广南西路",
    "東京道": "东京道",
    "上京道": "上京道",
    "中京道": "中京道",
    "南京道": "南京道",
    "西京道": "西京道",
    "倒塌嶺節度司": "倒塌岭节度司",
}
SONG_ORDER = [
    "京畿路", "京东东路", "京东西路", "京西南路", "京西北路",
    "河北东路", "河北西路", "河东路", "永兴军路", "秦凤路",
    "淮南东路", "淮南西路", "两浙路", "江南东路", "江南西路",
    "荆湖北路", "荆湖南路", "福建路", "成都府路", "梓州路",
    "利州路", "夔州路", "广南东路", "广南西路",
]
LIAO_ORDER = ["上京道", "东京道", "中京道", "南京道", "西京道", "倒塌岭节度司"]


def circuit_name(props):
    sup = props.get("H_SUP_PROV")
    chin = (props.get("H_CHINPROV") or "").strip()
    prov = (props.get("H_PROVINCE") or "").strip()
    if sup == "Song Dynasty" and prov == "Liangzhe" and chin not in REGION_MAP:
        return "两浙路"
    if chin in REGION_MAP:
        return REGION_MAP[chin]
    raise SystemExit("未知 Hartwell 高级政区名：%r (%s / %s)" % (chin, sup, prov))


def clean_parts(g, min_part=MIN_PART):
    if g is None or g.is_empty:
        return None
    if not g.is_valid:
        g = make_valid(g)
    parts = []
    for p in (g.geoms if hasattr(g, "geoms") else [g]):
        if p.geom_type != "Polygon" or p.area < min_part:
            continue
        parts.append(p)
    return unary_union(parts) if parts else None


def close_holes(g, min_part=MIN_PART):
    """Fill interior holes; each part keeps only its exterior ring."""
    if g is None or g.is_empty:
        return None
    if not g.is_valid:
        g = make_valid(g)
    out = []
    for p in (g.geoms if hasattr(g, "geoms") else [g]):
        if p.geom_type != "Polygon" or p.area < min_part:
            continue
        q = Polygon(p.exterior)
        if not q.is_valid:
            q = make_valid(q)
        if q.geom_type == "Polygon" and q.area >= min_part:
            out.append(q)
        elif hasattr(q, "geoms"):
            out.extend(x for x in q.geoms if x.geom_type == "Polygon" and x.area >= min_part)
    return unary_union(out) if out else None


def ring(coords, digits=DIGITS):
    out = []
    for x, y in coords:
        q = [round(float(x), digits), round(float(y), digits)]
        if not out or out[-1] != q:
            out.append(q)
    if len(out) >= 2 and out[0] == out[-1]:
        out.pop()
    if len(out) < 3:
        return None
    out.append(out[0][:])
    return out


def to_g(g, min_part=MIN_PART):
    if g is None or g.is_empty:
        return None
    if not g.is_valid:
        g = make_valid(g)
    parts = [p for p in (g.geoms if hasattr(g, "geoms") else [g]) if p.geom_type == "Polygon"]
    polys = []
    for p in parts:
        if p.area < min_part:
            continue
        ext = ring(p.exterior.coords)
        if ext is None:
            continue
        holes = []
        for hole in p.interiors:
            hr = ring(hole.coords)
            if hr is not None:
                holes.append(hr)
        try:
            q = Polygon(ext, holes)
        except Exception:
            continue
        if q.is_empty or q.area < min_part or not q.is_valid:
            continue
        polys.append([ext] + holes)
    if not polys:
        return None
    if len(polys) == 1:
        return {"t": "Polygon", "c": polys[0]}
    return {"t": "MultiPolygon", "c": polys}


def anchor_of(g):
    if g is None or g.is_empty:
        return None
    parts = [p for p in (g.geoms if hasattr(g, "geoms") else [g]) if p.geom_type == "Polygon"]
    if not parts:
        return None
    largest = max(parts, key=lambda p: p.area)
    p = largest.representative_point()
    return [round(float(p.x), 3), round(float(p.y), 3)]


def polygon_area(g):
    return float(g.area) if g is not None and not g.is_empty else 0.0


def load_hartwell(root):
    sys.argv = [sys.argv[0], str(root)]
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import build_hartwell_fills as hwfill
    return hwfill.load_hartwell(TARGET_YEAR)


def build(root):
    root = Path(root).resolve()
    rows = load_hartwell(root)
    if not rows:
        raise SystemExit("Hartwell 1080 源为空：缺少 .build/external/hartwell1080_p.shp 或其属性")

    regions_raw = defaultdict(lambda: defaultdict(list))
    for item in rows:
        props = item["props"]
        sup = props.get("H_SUP_PROV")
        if sup not in ("Song Dynasty", "Liao Dynasty"):
            continue
        name = circuit_name(props)
        regions_raw[sup][name].append(item["g"])

    region_geoms = {}
    for sup in ("Song Dynasty", "Liao Dynasty"):
        for name, gs in regions_raw[sup].items():
            u = unary_union(gs)
            u = clean_parts(u)
            if u is None:
                raise SystemExit("空政区：%s / %s" % (sup, name))
            region_geoms[(sup, name)] = u

    # Polities: unions of their Hartwell circuits, then close interior holes.
    polities = {}
    for sup, name in POLITY_NAMES.items():
        if sup in ("Song Dynasty", "Liao Dynasty"):
            gs = [region_geoms[(sup, rn)] for rn in regions_raw[sup]]
            u = unary_union(gs)
        else:
            target = [x["g"] for x in rows if x["props"].get("H_SUP_PROV") == sup]
            if not target:
                raise SystemExit("Hartwell 1080 缺少政权：" + name)
            u = unary_union(target)
        u = close_holes(u)
        if u is None:
            raise SystemExit("政权几何为空：" + name)
        polities[name] = u

    # Regions: assign the four polities' circuits, keep source holes for
    # build_region_fills.py to absorb by shared boundary length.
    song_regions = [SONG_ORDER.index(n) if n in SONG_ORDER else len(SONG_ORDER) for n in regions_raw["Song Dynasty"]]
    liao_regions = [LIAO_ORDER.index(n) if n in LIAO_ORDER else len(LIAO_ORDER) for n in regions_raw["Liao Dynasty"]]
    if len(song_regions) != len(SONG_ORDER):
        missing = sorted(set(SONG_ORDER) - set(regions_raw["Song Dynasty"]))
        raise SystemExit("北宋路数与预期不符，缺少：%s" % missing)
    if len(liao_regions) != len(LIAO_ORDER):
        missing = sorted(set(LIAO_ORDER) - set(regions_raw["Liao Dynasty"]))
        raise SystemExit("辽道数与预期不符，缺少：%s" % missing)

    region_entries = []
    for name in SONG_ORDER:
        g = region_geoms[("Song Dynasty", name)]
        region_entries.append({"n": name, "k": "路", "a": anchor_of(g), "g": to_g(g), "_raw": g})
    for name in LIAO_ORDER:
        g = region_geoms[("Liao Dynasty", name)]
        k = "节度司" if name == "倒塌岭节度司" else "道"
        region_entries.append({"n": name, "k": k, "a": anchor_of(g), "g": to_g(g), "_raw": g})

    path = root / "data" / "polities" / (TARGET_PERIOD + ".js")
    text = path.read_text(encoding="utf-8")
    m = re.search(r'window\.AtlasData\.polities\["' + TARGET_PERIOD + r'"\]=(.*?);\r?\n\}\)\(\);\s*$', text, re.S)
    if not m:
        raise SystemExit("无法解析 " + str(path))
    data = json.loads(m.group(1))
    phase = next((p for p in data.get("phases", []) if p.get("key") == TARGET_PHASE), None)
    if phase is None:
        raise SystemExit("未找到阶段：" + TARGET_PHASE)

    before = {}
    for po in phase.get("po", []):
        if po.get("n") in polities:
            before[po["n"]] = polygon_area(
                __import__("shapely.geometry", fromlist=["shape"]).shape(
                    {"type": po["g"]["t"], "coordinates": po["g"]["c"]}
                )
            )
            g = polities[po["n"]]
            po["g"] = to_g(g)
            po["a"] = anchor_of(g)

    # Sanity: the four rebuilt polities must not overlap each other.
    names = list(polities)
    for i in range(len(names)):
        for j in range(i + 1, len(names)):
            a, b = names[i], names[j]
            ov = polities[a].intersection(polities[b]).area
            if ov > 0.001:
                raise SystemExit("重构政权面重叠：%s ∩ %s = %.4f 平方度" % (a, b, ov))

    phase["rg"] = [{k: v for k, v in r.items() if k != "_raw"} for r in region_entries]
    phase["note"] = (
        "府州政区：北宋诸路与辽五京道（1073—1104；政权与路界由 Hartwell GIS v5 1080 年切片府州面并合重构，非逐年实测）"
    )

    report = {
        "period": TARGET_PERIOD,
        "phase": TARGET_PHASE,
        "hartwell_year": TARGET_YEAR,
        "source": "Hartwell GIS v5 (doi:10.7910/DVN/29302) 1080 prefecture layer + CHGIS V6 annual prefectures",
        "before_area": before,
        "after_area": {k: round(polygon_area(v), 3) for k, v in polities.items()},
        "regions": [
            {"n": r["n"], "k": r["k"], "area": round(polygon_area(r["_raw"]), 3),
             "parts": len(r["_raw"].geoms) if hasattr(r["_raw"], "geoms") else 1}
            for r in region_entries
        ],
    }
    return path, text, m, data, report


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("root", nargs="?", default=".")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    root = Path(args.root).resolve()
    path, old_text, m, data, report = build(root)
    if not args.dry_run:
        payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        prefix = old_text[:m.start(1)]
        suffix = old_text[m.end(1):]
        path.write_text(prefix + payload + suffix, encoding="utf-8")
        out_dir = root / ".build"
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "hartwell-territory-report.json").write_text(
            json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8"
        )
    print("Hartwell territory rebuild (%s / %s, slice %d)" % (
        report["period"], report["phase"], report["hartwell_year"]))
    for name in ("宋", "辽", "西夏", "大理"):
        print("  %s: area %.2f -> %.2f sq deg" % (
            name, report["before_area"].get(name, 0.0), report["after_area"].get(name, 0.0)))
    print("  regions: %d (%d Song + %d Liao)" % (
        len(report["regions"]),
        sum(1 for r in report["regions"] if r["k"] == "路"),
        sum(1 for r in report["regions"] if r["k"] in ("道", "节度司")),
    ))
    if args.dry_run:
        print("  dry-run: no file written")
    else:
        print("  wrote", path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
