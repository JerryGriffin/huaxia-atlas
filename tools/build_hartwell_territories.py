#!/usr/bin/env python3
"""Rebuild all Northern Song phases (960-1126) from Hartwell v5 1080 prefectures.

v1.29 replaced only the 1073-1104 phase's coarse Historical-Basemaps polity
outlines and hand-drawn circuits.  v1.30 extends that to every Northern Song
phase: the 960-1072 and 1105-1126 phases now also use real Hartwell 1080
prefecture polygons as their geometry base, with ownership and Song-circuit
assignment taken from a versioned mapping JSON (derived from the previous
phase outlines/regions with documented overrides).  The result removes the
long straight boundary runs that Historical Basemaps' coarse outlines had.

Rules:
  * geometry always comes from Hartwell GIS v5 (doi:10.7910/DVN/29302) 1080
    prefecture polygons; no synthetic/Voronoi polygon is generated;
  * `tools/beisong_hartwell_mapping.json` records, for every Song prefecture,
    its owner polity and Song circuit in each non-1080 phase.  It is a
    static, auditable assignment table, not runtime data;
  * Liao/Jin ownership uses Hartwell circuits: phases 0-4 (960-1115) all
    Liao; 1116-1125 Jin = 上京道 + 东京道, Liao = the other four circuits;
    1126 Jin = all former Liao circuits;
  * XiXia and Dali use the Hartwell 1080 regime polygons; before 1038 the
    Tangut protectorate uses the previous 980 Tangut outline clipped against
    the new Song/Liao geometry;
  * 1105-1126 Song adds the 1105 河湟 delta stored in the mapping JSON;
  * interior holes of polity unions are closed; circuit/region holes are left
    for `tools/build_region_fills.py` (v1.26 rule), which must be run after
    this script;
  * output is still a static 1080 prefecture geometry basis.  It is not a
    year-by-year surveyed boundary and is not claimed as one.

Usage:
  py tools/build_hartwell_territories.py .            # rewrite data/polities/beisong.js
  py tools/build_hartwell_territories.py . --dry-run
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

from shapely.geometry import Point, Polygon, shape
from shapely.ops import unary_union
from shapely.validation import make_valid

TARGET_PERIOD = "beisong"
TARGET_YEAR = 1080
MIN_PART = 0.001
DIGITS = 4
MAPPING_FILE = Path(__file__).resolve().with_name("beisong_hartwell_mapping.json")

REGION_MAP = {
    "京畿路": "京畿路", "京東東路": "京东东路", "京東西路": "京东西路",
    "京西南路": "京西南路", "京西北路": "京西北路", "河北東路": "河北东路",
    "河北西路": "河北西路", "河東路": "河东路", "永興路": "永兴军路",
    "秦鳳路": "秦凤路", "淮南東路": "淮南东路", "淮南西路": "淮南西路",
    "江南東路": "江南东路", "江南西路": "江南西路", "荊湖北路": "荆湖北路",
    "荊湖南路": "荆湖南路", "福建路": "福建路", "成都府路": "成都府路",
    "梓州路": "梓州路", "利州路": "利州路", "夔州路": "夔州路",
    "廣南東路": "广南东路", "廣南西路": "广南西路", "東京道": "东京道",
    "上京道": "上京道", "中京道": "中京道", "南京道": "南京道",
    "西京道": "西京道", "倒塌嶺節度司": "倒塌岭节度司",
}
SONG_ORDER = [
    "京畿路", "京东东路", "京东西路", "京西南路", "京西北路",
    "河北东路", "河北西路", "河东路", "永兴军路", "秦凤路",
    "淮南东路", "淮南西路", "两浙路", "江南东路", "江南西路",
    "荆湖北路", "荆湖南路", "福建路", "成都府路", "梓州路",
    "利州路", "夔州路", "广南东路", "广南西路",
]
LIAO_ORDER = ["上京道", "东京道", "中京道", "南京道", "西京道", "倒塌岭节度司"]
PHASE_KEYS = [
    "s_beisong_a0", "s_beisong_a", "s_beisong_a2", "s_beisong_a3",
    "s_beisong_a4", "s_beisong_a5", "s_beisong_b0", "s_beisong_b",
    "s_beisong_b1", "s_beisong_b2", "s_beisong_c", "s_beisong_d",
]


def circuit_name(props):
    sup = props.get("H_SUP_PROV")
    chin = (props.get("H_CHINPROV") or "").strip()
    prov = (props.get("H_PROVINCE") or "").strip()
    if sup == "Song Dynasty" and prov == "Liangzhe" and chin not in REGION_MAP:
        return "两浙路"
    if chin in REGION_MAP:
        return REGION_MAP[chin]
    raise SystemExit("未知 Hartwell 高级政区名：%r (%s / %s)" % (chin, sup, prov))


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


def clean_parts(g, min_part=MIN_PART):
    if g is None or g.is_empty:
        return None
    if not g.is_valid:
        try:
            g = make_valid(g)
        except Exception:
            g = g.buffer(0)
    ps = [p for p in parts(g) if p.area >= min_part]
    return unary_union(ps) if ps else None


def close_holes(g, min_part=MIN_PART):
    """Fill interior holes; keep each part's exterior ring only."""
    if g is None or g.is_empty:
        return None
    if not g.is_valid:
        try:
            g = make_valid(g)
        except Exception:
            g = g.buffer(0)
    out = []
    for p in parts(g):
        if p.area < min_part:
            continue
        q = Polygon(p.exterior)
        if not q.is_valid:
            q = make_valid(q)
        for sub in parts(q):
            if sub.area >= min_part:
                out.append(Polygon(sub.exterior))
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
    polys = []
    for p in parts(g):
        if p.area < min_part:
            continue
        ext = ring(p.exterior.coords)
        if ext is None:
            continue
        holes = [hr for h in p.interiors if (hr := ring(h.coords)) is not None]
        try:
            q = Polygon(ext, holes)
        except Exception:
            continue
        if q.is_empty or q.area < min_part or not q.is_valid:
            continue
        polys.append([ext] + holes)
    if not polys:
        return None
    return {"t": "Polygon", "c": polys[0]} if len(polys) == 1 else {"t": "MultiPolygon", "c": polys}


def geom_of_g(g):
    if not g:
        return None
    if g.get("t") == "Polygon":
        return shape({"type": "Polygon", "coordinates": g["c"]})
    if g.get("t") == "MultiPolygon":
        return shape({"type": "MultiPolygon", "coordinates": g["c"]})
    return None


def anchor_of(g):
    if g is None or g.is_empty:
        return None
    ps = [p for p in parts(g) if p.area > 0]
    if not ps:
        return None
    p = max(ps, key=lambda q: q.area).representative_point()
    return [round(float(p.x), 3), round(float(p.y), 3)]


def area_of(g):
    return float(g.area) if g is not None and not g.is_empty else 0.0


def load_hartwell(root):
    sys.argv = [sys.argv[0], str(root)]
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import build_hartwell_fills as hwfill
    return hwfill.load_hartwell(TARGET_YEAR)


def build(root):
    root = Path(root).resolve()
    mapping = json.loads(MAPPING_FILE.read_text(encoding="utf-8"))
    rows = load_hartwell(root)
    song_rows = []
    liao_rows = []
    xixia = None
    dali = None
    for r in rows:
        props = r["props"]
        sup = props.get("H_SUP_PROV")
        code = str(props.get("CODE") or "")
        item = {
            "code": code,
            "name": props.get("H_CHIN_DPR") or props.get("H_CHIN_PRF") or props.get("H_CHINPROV") or "",
            "circuit": circuit_name(props) if sup in ("Song Dynasty", "Liao Dynasty") else "",
            "g": r["g"],
        }
        if sup == "Song Dynasty":
            song_rows.append(item)
        elif sup == "Liao Dynasty":
            liao_rows.append(item)
        elif sup == "XiXia":
            xixia = r["g"]
        elif sup == "Dali":
            dali = r["g"]
    if len(song_rows) != 301 or len(liao_rows) != 101 or xixia is None or dali is None:
        raise SystemExit("Hartwell 1080 源特征数与预期不符：宋=%d 辽=%d 西夏=%s 大理=%s" % (
            len(song_rows), len(liao_rows), xixia is not None, dali is not None))

    song_by_circuit = defaultdict(list)
    liao_by_circuit = defaultdict(list)
    for x in song_rows:
        song_by_circuit[x["circuit"]].append(x["g"])
    for x in liao_rows:
        liao_by_circuit[x["circuit"]].append(x["g"])
    missing_song = [n for n in SONG_ORDER if n not in song_by_circuit]
    missing_liao = [n for n in LIAO_ORDER if n not in liao_by_circuit]
    if missing_song or missing_liao:
        raise SystemExit("Hartwell 路/道组缺失：宋%s 辽%s" % (missing_song, missing_liao))

    tangut_base = close_holes(geom_of_g(mapping.get("tangut_base")))
    hehuang_delta = close_holes(geom_of_g(mapping.get("hehuang_delta")))
    if tangut_base is None or hehuang_delta is None:
        raise SystemExit("mapping JSON 缺少 tangut_base / hehuang_delta")

    # Raw circuit geometries (holes left for build_region_fills.py).
    song_circuit_geoms = {n: clean_parts(unary_union(song_by_circuit[n])) for n in SONG_ORDER}
    liao_circuit_geoms = {n: clean_parts(unary_union(liao_by_circuit[n])) for n in LIAO_ORDER}

    path = root / "data" / "polities" / "beisong.js"
    text = path.read_text(encoding="utf-8")
    m = re.search(r'window\.AtlasData\.polities\["beisong"\]=(.*?);\r?\n\}\)\(\);\s*$', text, re.S)
    if not m:
        raise SystemExit("无法解析 " + str(path))
    data = json.loads(m.group(1))
    phases_by_key = {p.get("key"): p for p in data.get("phases", [])}
    if len(phases_by_key) != len(PHASE_KEYS) or any(k not in phases_by_key for k in PHASE_KEYS):
        raise SystemExit("beisong 阶段键与预期不符：" + ", ".join(sorted(phases_by_key)))

    report = {"hartwell_year": TARGET_YEAR, "phases": [], "overlaps": []}
    for key in PHASE_KEYS:
        ph = phases_by_key[key]
        f, u = int(ph["f"]), int(ph["u"])
        old_pol = {}
        for po in ph.get("po", []):
            if po.get("r") == "neighbor":
                continue
            g = geom_of_g(po.get("g"))
            if g is not None:
                old_pol[po.get("n", "")] = g
        new_pol = {}
        region_entries = []
        region_parent = {}

        if key == "s_beisong_b1":
            # 1073-1104: full Hartwell polities and Hartwell circuits (v1.29 rules).
            for name, gs in (("宋", song_rows), ("辽", liao_rows)):
                new_pol[name] = close_holes(unary_union([x["g"] for x in gs]))
            new_pol["西夏"] = close_holes(xixia)
            new_pol["大理"] = close_holes(dali)
            for name in SONG_ORDER:
                region_entries.append({"n": name, "k": "路", "g": song_circuit_geoms[name]})
                region_parent[name] = "宋"
            for name in LIAO_ORDER:
                k = "节度司" if name == "倒塌岭节度司" else "道"
                region_entries.append({"n": name, "k": k, "g": liao_circuit_geoms[name]})
                region_parent[name] = "辽"
        else:
            entry = mapping.get("phases", {}).get(key)
            if entry is None:
                raise SystemExit("mapping JSON 缺少阶段：" + key)
            song_map = entry.get("song", {})
            owners = defaultdict(list)
            song_region_geoms = defaultdict(list)
            for x in song_rows:
                pair = song_map.get(x["code"])
                if not pair:
                    raise SystemExit("mapping JSON 缺少宋府州 %s (%s)" % (x["code"], x["name"]))
                owner, rname = pair[0], pair[1]
                if owner:
                    owners[owner].append(x["g"])
                if owner == "宋":
                    if not rname:
                        raise SystemExit("mapping JSON 缺少宋路段 %s (%s / %s)" % (x["code"], x["name"], key))
                    song_region_geoms[rname].append(x["g"])

            # Song polity (plus the 1105-1126 河湟 delta).
            song_parts = list(owners.get("宋", []))
            if f >= 1105:
                song_parts.append(hehuang_delta)
            new_pol["宋"] = close_holes(unary_union(song_parts))

            # Rival states of 960-978.
            for name, gs in owners.items():
                if name in ("宋", "辽", "金", "西夏", "大理", "党项（定难军）"):
                    continue
                if not gs:
                    continue
                new_pol[name] = close_holes(unary_union(gs))

            if f <= 1115:
                new_pol["辽"] = close_holes(unary_union([x["g"] for x in liao_rows]))
                if "辽" in old_pol:
                    pass
            elif f <= 1125:
                jin_geoms = [x["g"] for x in liao_rows if x["circuit"] in ("上京道", "东京道")]
                liao_geoms = [x["g"] for x in liao_rows if x["circuit"] not in ("上京道", "东京道")]
                new_pol["金"] = close_holes(unary_union(jin_geoms))
                new_pol["辽"] = close_holes(unary_union(liao_geoms))
            else:  # 1126
                new_pol["金"] = close_holes(unary_union([x["g"] for x in liao_rows]))

            if "西夏" in old_pol:
                new_pol["西夏"] = close_holes(xixia)
                if f >= 1105:
                    # 河湟 delta touches the Hartwell XiXia edge by ~0.011 sq deg.
                    new_pol["西夏"] = clean_parts(new_pol["西夏"].difference(new_pol["宋"]))
            if "大理" in old_pol:
                new_pol["大理"] = close_holes(dali)

            # Resolve the small source overlap between Liao and Jin circuits.
            if "辽" in new_pol and "金" in new_pol:
                new_pol["辽"] = clean_parts(new_pol["辽"].difference(new_pol["金"]))
                # The Liao regions are clipped later by build_region_fills.

            if "党项（定难军）" in old_pol:
                cut = [g for n, g in new_pol.items() if n != "党项（定难军）" and g is not None]
                g = tangut_base.difference(unary_union(cut))
                g = clean_parts(g)
                new_pol["党项（定难军）"] = g

            # Regions: Song names/order come from the old phase's rg entries
            # that appear in the mapping; Liao/Jin circuits follow v1.30 rules.
            mapping_regions = {pair[1] for pair in song_map.values() if pair[0] == "宋" and pair[1]}
            old_song_entries = [r for r in ph.get("rg", []) if r.get("n") in mapping_regions]
            seen = set()
            for r in old_song_entries:
                n = r["n"]
                if n in seen:
                    continue
                seen.add(n)
                g = clean_parts(unary_union(song_region_geoms[n]))
                region_entries.append({"n": n, "k": r.get("k", "路"), "g": g})
                region_parent[n] = "宋"
            for n in sorted(mapping_regions - seen):
                region_entries.append({"n": n, "k": "路", "g": clean_parts(unary_union(song_region_geoms[n]))})
                region_parent[n] = "宋"

            if f <= 1115:
                for n in LIAO_ORDER:
                    k = "节度司" if n == "倒塌岭节度司" else "道"
                    region_entries.append({"n": n, "k": k, "g": liao_circuit_geoms[n]})
                    region_parent[n] = "辽"
            elif f <= 1125:
                for n in ("上京道", "东京道"):
                    region_entries.append({"n": n, "k": "道", "g": liao_circuit_geoms[n]})
                    region_parent[n] = "金"
                for n in ("中京道", "南京道", "西京道", "倒塌岭节度司"):
                    k = "节度司" if n == "倒塌岭节度司" else "道"
                    region_entries.append({"n": n, "k": k, "g": liao_circuit_geoms[n]})
                    region_parent[n] = "辽"
            else:  # 1126: Jin circuit names
                jin_map = [
                    ("上京路", ["上京道"]),
                    ("东京路", ["东京道"]),
                    ("北京路", ["中京道"]),
                    ("燕京路", ["南京道"]),
                    ("西京路", ["西京道", "倒塌岭节度司"]),
                ]
                for name, circs in jin_map:
                    g = clean_parts(unary_union([liao_circuit_geoms[c] for c in circs]))
                    region_entries.append({"n": name, "k": "路", "g": g})
                    region_parent[name] = "金"

        # Remove rows for polities that no longer exist / unmet names; keep
        # all non-neighbour polities that were not rebuilt.
        rebuilt_names = set(new_pol)
        expected_old = set(old_pol)
        missing = expected_old - rebuilt_names - {"吐蕃诸部", "高昌回鹘", "归义军、甘州回鹘"}
        if missing:
            raise SystemExit("%s 缺少未重构政权：%s" % (key, sorted(missing)))

        # Overlap diagnostics before writing.
        names = sorted(new_pol)
        overlaps = []
        for i in range(len(names)):
            for j in range(i + 1, len(names)):
                a, b = names[i], names[j]
                if new_pol[a] is None or new_pol[b] is None:
                    continue
                ov = new_pol[a].intersection(new_pol[b]).area
                if ov > 0.001:
                    overlaps.append({"phase": key, "a": a, "b": b, "area": round(ov, 4)})

        # Apply geometry to po entries and replace rg.
        for po in ph.get("po", []):
            n = po.get("n", "")
            if n in new_pol and new_pol[n] is not None:
                po["g"] = to_g(new_pol[n])
                po["a"] = anchor_of(new_pol[n])
        for r in region_entries:
            g = r["g"]
            r["g"] = to_g(g)
            r["a"] = anchor_of(g)
        ph["rg"] = region_entries
        ph["note"] = (
            "府州政区：北宋与并立诸政权（960—1126；政权与路界由 Hartwell GIS v5 1080 府州面按逐年归属并合重构，非逐年实测）"
        )
        report["phases"].append({
            "key": key, "f": f, "u": u,
            "polities": {n: round(area_of(g), 3) for n, g in new_pol.items() if g is not None},
            "regions": len(region_entries),
        })
        report["overlaps"].extend(overlaps)

    # Sanity checks before returning.
    for ph in data["phases"]:
        for po in ph.get("po", []):
            if po.get("r") == "neighbor":
                continue
            if not po.get("g"):
                raise SystemExit("%s/%s 政权 %s 无几何" % (ph.get("key"), "phase", po.get("n")))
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
        path.write_text(old_text[:m.start(1)] + payload + old_text[m.end(1):], encoding="utf-8")
        out_dir = root / ".build"
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "hartwell-territory-report.json").write_text(
            json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print("Hartwell territory rebuild: %d phases (960-1126), slice %d" % (
        len(report["phases"]), TARGET_YEAR))
    for p in report["phases"]:
        pol = p["polities"]
        print("  %-14s %4d-%4d %2d regions; %s" % (
            p["key"], p["f"], p["u"], p["regions"],
            ", ".join("%s=%.1f" % (k, v) for k, v in sorted(pol.items(), key=lambda kv: -kv[1])[:6])))
    if report["overlaps"]:
        print("  overlaps >0.001 sq deg:")
        for o in report["overlaps"]:
            print("    %s %s ∩ %s = %.4f" % (o["phase"], o["a"], o["b"], o["area"]))
    else:
        print("  overlaps >0.001 sq deg: none")
    if args.dry_run:
        print("  dry-run: no file written")
    else:
        print("  wrote", path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
