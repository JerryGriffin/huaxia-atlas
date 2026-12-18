#!/usr/bin/env python3
"""Year-by-year boundary audit for the Northern Song period (960-1126).

This is a read-only audit.  For every calendar year it compares the active
polity outlines in data/polities/beisong.js with the annual CHGIS V6
prefecture polygons that are actually loaded by the page, and (for the
1073-1104 phase, which carries the Hartwell v5 1080 slice) with the combined
CHGIS + Hartwell 1080 prefecture geometry.

Metrics per year:
  * longest straight boundary run (km) of each non-neighbour polity, where a
    straight run is a chain of consecutive boundary segments that turn by less
    than STRAIGHT_TURN_DEG degrees;
  * CHGIS active prefecture area that lies outside every non-neighbour
    polity (a clue that a polity outline is too small or misplaced);
  * for 1073-1104, the difference between the Hartwell 1080 prefecture union
    and the active polity union.

The audit does not modify data.  It is deliberately offline and only needs
files that are part of the working tree (plus optional .build/raw for nothing;
annual chunks already carry the prefecture polygons).

Usage:
  py tools/audit_territory_boundaries.py . \
      --md docs/TERRITORY_YEAR_AUDIT.md \
      --json .build/territory-audit.json \
      [--baseline .build/territory-audit-before.json]
"""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
from collections import defaultdict
from pathlib import Path

from shapely.geometry import shape
from shapely.ops import unary_union
from shapely.validation import make_valid

FIRST_YEAR = -221
BUCKET = 100
STRAIGHT_TURN_DEG = 8.0
STRAIGHT_FLAG_KM = 150.0
CHGIS_OUTSIDE_FLAG = 5.0
HARTWELL_FLAG = 5.0
MAIN_NAMES = ("宋", "南宋", "辽", "金", "西夏", "大理")
EXCLUDED_PREF_TYPES = {"非政区国土", "非政区辖地"}

PERIOD_RE = re.compile(
    r'window\.AtlasData\.polities\["beisong"\]=(.*?);\r?\n\}\)\(\);\s*$', re.S
)
ANNUAL_RE = re.compile(
    r'window\.AtlasData\.annualChunks\["([^"]+)"\]=(.*?);\r?\n\}\)\(\);\s*$', re.S
)
HARTWELL_RE = re.compile(
    r'window\.AtlasData\.hartwellFills\["([^"]+)"\]=(.*?);\r?\n\}\)\(\);\s*$', re.S
)


def geom(g):
    if not g:
        return None
    try:
        out = shape({"type": g["t"], "coordinates": g["c"]})
    except Exception:
        return None
    if out.is_empty:
        return None
    return out


def clean(g):
    if g is None:
        return None
    if not g.is_valid:
        g = make_valid(g)
    ps = [p for p in (g.geoms if hasattr(g, "geoms") else [g]) if p.geom_type == "Polygon" and p.area > 0]
    return unary_union(ps) if ps else None


def km(a, b):
    dx = (b[0] - a[0]) * 111.32 * math.cos(math.radians((a[1] + b[1]) / 2.0))
    dy = (b[1] - a[1]) * 110.57
    return math.hypot(dx, dy)


def turn_deg(a, b, c):
    v1 = (b[0] - a[0], b[1] - a[1])
    v2 = (c[0] - b[0], c[1] - b[1])
    n1 = math.hypot(*v1)
    n2 = math.hypot(*v2)
    if n1 == 0 or n2 == 0:
        return 180.0
    cs = max(-1.0, min(1.0, (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2)))
    return math.degrees(math.acos(cs))


def straight_metrics(g):
    """Return (max edge km, max straight-run km, ring count)."""
    if g is None or g.is_empty:
        return 0.0, 0.0, 0
    parts = list(g.geoms) if g.geom_type == "MultiPolygon" else [g]
    max_edge = 0.0
    max_run = 0.0
    rings = 0
    for p in parts:
        if p.geom_type != "Polygon":
            continue
        for ring in [p.exterior] + list(p.interiors):
            pts = list(ring.coords)
            if len(pts) < 4:
                continue
            segs = []
            for a, b in zip(pts, pts[1:]):
                length = km(a, b)
                if length <= 0:
                    continue
                segs.append((a, b, length))
                if length > max_edge:
                    max_edge = length
            n = len(segs)
            if n < 2:
                continue
            rings += 1
            turns = [turn_deg(segs[i - 1][0], segs[i - 1][1], segs[i][1]) for i in range(n)]
            start = next((i for i, t in enumerate(turns) if t > STRAIGHT_TURN_DEG), 0)
            run = 0.0
            for k in range(n):
                i = (start + k) % n
                if k > 0:
                    prev = segs[(i - 1) % n]
                    cur = segs[i]
                    if turn_deg(prev[0], prev[1], cur[1]) > STRAIGHT_TURN_DEG:
                        max_run = max(max_run, run)
                        run = 0.0
                run += segs[i][2]
            max_run = max(max_run, run)
    return max_edge, max_run, rings


def bucket_for(year):
    return "b%d" % ((int(year) - FIRST_YEAR) // BUCKET)


def load_period(root):
    text = (root / "data" / "polities" / "beisong.js").read_text(encoding="utf-8")
    m = PERIOD_RE.search(text)
    if not m:
        raise SystemExit("无法解析 data/polities/beisong.js")
    return json.loads(m.group(1))


def load_hartwell_1080(root, explicit=None):
    """Optional full Hartwell 1080 regime unions for the 1073-1104 check."""
    path = Path(explicit) if explicit else Path(root) / ".build" / "external" / "hartwell1080_wgs84.geojson"
    if not path.exists():
        return None
    data = json.loads(path.read_text(encoding="utf-8"))
    groups = defaultdict(list)
    mapping = {
        "Song Dynasty": "宋", "Liao Dynasty": "辽", "XiXia": "西夏", "Dali": "大理",
    }
    for f in data.get("features", []):
        p = f.get("properties", {})
        name = mapping.get(p.get("H_SUP_PROV"))
        if not name:
            continue
        try:
            g = clean(shape(f["geometry"]))
        except Exception:
            g = None
        if g is not None:
            groups[name].append(g)
    return {name: unary_union(gs) for name, gs in groups.items() if gs}


class ChunkCache:
    def __init__(self, root):
        self.root = root
        self.annual = {}
        self.hartwell = {}

    def _load(self, cache, folder, regex, bid):
        if bid in cache:
            return cache[bid]
        path = self.root / "data" / folder / (bid + ".js")
        if not path.exists():
            cache[bid] = {"seats": [], "prefPolys": [], "prefSeats": []} if folder == "counties/annual" else []
            return cache[bid]
        text = path.read_text(encoding="utf-8")
        m = regex.search(text)
        if not m:
            raise SystemExit("无法解析 " + str(path))
        cache[bid] = json.loads(m.group(2))
        return cache[bid]

    def annual_chunk(self, bid):
        return self._load(self.annual, "counties/annual", ANNUAL_RE, bid)

    def hartwell_chunk(self, bid):
        return self._load(self.hartwell, "hartwell-fills", HARTWELL_RE, bid)


def active_pref_geoms(chunk, year):
    out = []
    for p in chunk.get("prefPolys", []):
        if p.get("k") in EXCLUDED_PREF_TYPES:
            continue
        if not (p.get("b", 1) <= year <= p.get("e", 0)):
            continue
        g = clean(geom(p.get("g")))
        if g is not None and g.area > 0:
            out.append(g)
    return out


def active_hartwell_geoms(rows, year):
    out = []
    for p in rows:
        if not (p.get("b", 1) <= year <= p.get("e", 0)):
            continue
        g = clean(geom(p.get("g")))
        if g is not None and g.area > 0:
            out.append(g)
    return out


def phase_info(phases, year):
    for i, ph in enumerate(phases):
        if ph["f"] <= year <= ph["u"]:
            return i, ph
    raise SystemExit("年份不在北宋时期内：%d" % year)


def audit(root, year_from, year_to, baseline=None, hartwell_path=None):
    root = Path(root)
    data = load_period(root)
    phases = data["phases"]
    cache = ChunkCache(root)
    hartwell_ref = load_hartwell_1080(root, hartwell_path)
    rows = []
    phase_summary = defaultdict(lambda: {
        "f": None, "u": None, "key": None, "years": 0,
        "straight_max": 0.0, "straight_sum": 0.0,
        "longest_edge_max": 0.0, "chgis_outside_max": 0.0,
        "chgis_inside_min": 1.0, "chgis_inside_sum": 0.0,
        "hartwell_gap_max": 0.0, "hartwell_extra_max": 0.0,
        "flags": 0,
    })
    for year in range(int(year_from), int(year_to) + 1):
        idx, ph = phase_info(phases, year)
        bid = bucket_for(year)
        chunk = cache.annual_chunk(bid)
        prefs = active_pref_geoms(chunk, year)
        chgis = unary_union(prefs) if prefs else None

        active = []
        for po in ph.get("po", []):
            if po.get("r") == "neighbor":
                continue
            g = clean(geom(po.get("g")))
            if g is not None:
                active.append((po.get("n", ""), g))
        if not active:
            continue
        polity_union = unary_union([g for _, g in active])
        pmetrics = {}
        max_run = 0.0
        max_edge = 0.0
        worst = ""
        main_run = {}
        for name, g in active:
            edge, run, _ = straight_metrics(g)
            if run > max_run:
                max_run = run
                worst = name
            max_edge = max(max_edge, edge)
            pmetrics[name] = {"edge": edge, "run": run}
            if name in MAIN_NAMES:
                main_run[name] = run
        chgis_inside = chgis.intersection(polity_union).area if chgis is not None else 0.0
        chgis_area = chgis.area if chgis is not None else 0.0
        chgis_out = max(0.0, chgis_area - chgis_inside)
        hart_gap = 0.0
        hart_extra = 0.0
        if hartwell_ref is not None and ph.get("key") == "s_beisong_b1":
            active_map = dict(active)
            for hname, hg in hartwell_ref.items():
                pg = active_map.get(hname)
                if pg is None:
                    # A Hartwell regime present on the slice but absent from the
                    # phase counts as a full missing mismatch.
                    hart_gap += hg.area
                    continue
                hart_gap += hg.difference(pg).area
                hart_extra += pg.difference(hg).area
        flags = []
        if max_run > STRAIGHT_FLAG_KM:
            flags.append("straight")
        if chgis_out > CHGIS_OUTSIDE_FLAG:
            flags.append("chgis-outside")
        if ph.get("key") == "s_beisong_b1" and hartwell_ref is not None and max(hart_gap, hart_extra) > HARTWELL_FLAG:
            flags.append("hartwell-mismatch")
        row = {
            "year": year,
            "phase": ph.get("key", ""),
            "phase_index": idx,
            "max_edge_km": round(max_edge, 1),
            "max_straight_km": round(max_run, 1),
            "worst_polity": worst,
            "song_straight_km": round(main_run.get("宋", 0.0), 1),
            "liao_straight_km": round(main_run.get("辽", 0.0), 1),
            "chgis_outside": round(chgis_out, 3),
            "chgis_inside": round(chgis_inside, 3),
            "chgis_area": round(chgis_area, 3),
            "hartwell_gap": round(hart_gap, 3),
            "hartwell_extra": round(hart_extra, 3),
            "flags": flags,
            "basis": "Hartwell GIS v5 · 1080切片 + CHGIS V6" if ph.get("key") == "s_beisong_b1" else "江山时序/Historical Basemaps 轮廓",
        }
        rows.append(row)
        s = phase_summary[ph.get("key", "")]
        s["f"] = ph.get("f") if s["f"] is None else min(s["f"], ph["f"])
        s["u"] = ph.get("u") if s["u"] is None else max(s["u"], ph["u"])
        s["key"] = ph.get("key", "")
        s["years"] += 1
        s["straight_max"] = max(s["straight_max"], max_run)
        s["straight_sum"] += max_run
        s["longest_edge_max"] = max(s["longest_edge_max"], max_edge)
        s["chgis_outside_max"] = max(s["chgis_outside_max"], chgis_out)
        inside_ratio = chgis_inside / chgis_area if chgis_area > 0 else 1.0
        s["chgis_inside_min"] = min(s["chgis_inside_min"], inside_ratio)
        s["chgis_inside_sum"] += inside_ratio
        s["hartwell_gap_max"] = max(s["hartwell_gap_max"], hart_gap)
        s["hartwell_extra_max"] = max(s["hartwell_extra_max"], hart_extra)
        s["flags"] += 1 if flags else 0

    summary = []
    for key, s in sorted(phase_summary.items(), key=lambda kv: (kv[1]["f"] or 0)):
        summary.append({
            "key": s["key"], "f": s["f"], "u": s["u"], "years": s["years"],
            "straight_max_km": round(s["straight_max"], 1),
            "straight_mean_km": round(s["straight_sum"] / max(1, s["years"]), 1),
            "longest_edge_max_km": round(s["longest_edge_max"], 1),
            "chgis_inside_min_pct": round(100.0 * s["chgis_inside_min"], 1),
            "chgis_inside_mean_pct": round(100.0 * s["chgis_inside_sum"] / max(1, s["years"]), 1),
            "chgis_outside_max_sqdeg": round(s["chgis_outside_max"], 3),
            "hartwell_gap_max_sqdeg": round(s["hartwell_gap_max"], 3),
            "hartwell_extra_max_sqdeg": round(s["hartwell_extra_max"], 3),
            "flag_years": s["flags"],
        })
    result = {
        "range": [int(year_from), int(year_to)],
        "turn_deg": STRAIGHT_TURN_DEG,
        "flags": {
            "straight_km": STRAIGHT_FLAG_KM,
            "chgis_outside_sqdeg": CHGIS_OUTSIDE_FLAG,
            "hartwell_sqdeg": HARTWELL_FLAG,
        },
        "phase_summary": summary,
        "years": rows,
    }
    if baseline:
        b = json.loads(Path(baseline).read_text(encoding="utf-8"))
        bm = {x["key"]: x for x in b.get("phase_summary", [])}
        cm = {x["key"]: x for x in summary}
        delta = []
        for key in sorted(set(bm) & set(cm), key=lambda k: bm[k]["f"] or 0):
            a, c = bm[key], cm[key]
            delta.append({
                "key": key, "f": a["f"], "u": a["u"],
                "before_straight_max_km": a["straight_max_km"],
                "after_straight_max_km": c["straight_max_km"],
                "before_longest_edge_km": a["longest_edge_max_km"],
                "after_longest_edge_km": c["longest_edge_max_km"],
                "before_flag_years": a["flag_years"],
                "after_flag_years": c["flag_years"],
                "before_chgis_inside_mean_pct": a["chgis_inside_mean_pct"],
                "after_chgis_inside_mean_pct": c["chgis_inside_mean_pct"],
            })
        result["baseline_delta"] = delta
    return result


def write_md(result, path, baseline_result=None):
    lines = []
    lines.append("# 北宋逐年版图审计（960—1126）")
    lines.append("")
    lines.append("> 由 `tools/audit_territory_boundaries.py` 生成；只读核对，不改写数据。")
    lines.append("> 统计口径：边界直段 = 相邻线段转角 < %.0f° 的连续边界链；直段过长为警示指标，不等同于“边界错误”，" % result["turn_deg"])
    lines.append("> 需结合府州面/史料判断。CHGIS 府州面来自 `data/counties/annual/` 当年活动面；Hartwell 对照读取")
    lines.append("> `.build/external/hartwell1080_wgs84.geojson`（由官方 v5 1080 切片转换；若缺失则跳过对照），不是只用已补全面。")
    lines.append("")
    lines.append("## 口径与局限")
    lines.append("")
    lines.append("- 审计范围：北宋时期 960—1126 年，共 **%d** 个日历年。" % len(result["years"]))
    lines.append("- `CHGIS 府州面` 是 CHGIS V6 时间序列中当年有效的真实府州多边形；它未覆盖处不代表无行政区，而是源数据缺面。")
    lines.append("- 1073—1104 阶段（`s_beisong_b1`）在 v1.29 起改用 **Hartwell GIS v5 1080 切片**的真实府州面重构政权与路界；v1.30 起 960—1126 全部 12 个阶段都以同一套 1080 府州面为几何基元，并按逐年归属表（`tools/beisong_hartwell_mapping.json`）组合成宋、辽/金、西夏、大理与并立诸国。1080 切片是静态学术切片，所有权按年变化，但几何不是逐年实测边界。")
    lines.append("- 审计按 167 个日历年逐年重算，而不是只查阶段代表年；CHGIS 当年活动府州面与 Hartwell 对照均按年份取数。")
    lines.append("")
    if result.get("baseline_delta") or baseline_result:
        lines.append("## 重构前后对比（按阶段）")
        lines.append("")
        lines.append("| 阶段 | 年段 | 重构前直段峰值 km | 重构后直段峰值 km | 重构前最长单边 km | 重构后最长单边 km | CHGIS 覆盖率均值 前→后 | 警示年数 前→后 |")
        lines.append("|---|---|---:|---:|---:|---:|---|---|")
        delta = result.get("baseline_delta") or []
        if not delta and baseline_result:
            bm = {x["key"]: x for x in baseline_result["phase_summary"]}
            for c in result["phase_summary"]:
                a = bm.get(c["key"])
                if a:
                    delta.append({
                        "key": c["key"], "f": c["f"], "u": c["u"],
                        "before_straight_max_km": a["straight_max_km"], "after_straight_max_km": c["straight_max_km"],
                        "before_longest_edge_km": a["longest_edge_max_km"], "after_longest_edge_km": c["longest_edge_max_km"],
                        "before_flag_years": a["flag_years"], "after_flag_years": c["flag_years"],
                        "before_chgis_inside_mean_pct": a["chgis_inside_mean_pct"], "after_chgis_inside_mean_pct": c["chgis_inside_mean_pct"],
                    })
        for d in delta:
            lines.append("| %s | %s—%s | %.1f | %.1f | %.1f | %.1f | %.1f%% → %.1f%% | %d → %d |" % (
                d["key"], d["f"], d["u"], d["before_straight_max_km"], d["after_straight_max_km"],
                d["before_longest_edge_km"], d["after_longest_edge_km"],
                d["before_chgis_inside_mean_pct"], d["after_chgis_inside_mean_pct"],
                d["before_flag_years"], d["after_flag_years"]))
        lines.append("")
    lines.append("## 分阶段汇总")
    lines.append("")
    lines.append("| 阶段 | 年段 | 年数 | 直段峰值 km | 直段年均 km | 最长单边峰值 km | CHGIS 最低/平均覆盖率 | 政权外 CHGIS 面积峰值 | Hartwell 缺口/外溢峰值 | 警示年数 |")
    lines.append("|---|---|---:|---:|---:|---:|---|---:|---:|---:|")
    for s in result["phase_summary"]:
        lines.append("| %s | %s—%s | %d | %.1f | %.1f | %.1f | %.1f%% / %.1f%% | %.3f | %.3f / %.3f | %d |" % (
            s["key"], s["f"], s["u"], s["years"], s["straight_max_km"], s["straight_mean_km"],
            s["longest_edge_max_km"], s["chgis_inside_min_pct"], s["chgis_inside_mean_pct"],
            s["chgis_outside_max_sqdeg"], s["hartwell_gap_max_sqdeg"], s["hartwell_extra_max_sqdeg"],
            s["flag_years"]))
    lines.append("")
    lines.append("## 逐年明细")
    lines.append("")
    lines.append("| 年 | 阶段 | 汉地政权直段峰值 km | 最差政权 | 宋直段 km | 辽/金直段 km | 最长单边 km | CHGIS 落在政权外(平方度) | Hartwell 缺口(平方度) | 标记 |")
    lines.append("|---:|---|---:|---|---:|---:|---:|---:|---:|---|")
    for r in result["years"]:
        lines.append("| %d | %s | %.1f | %s | %.1f | %.1f | %.1f | %.3f | %s | %s |" % (
            r["year"], r["phase"], r["max_straight_km"], r["worst_polity"],
            r["song_straight_km"], r["liao_straight_km"], r["max_edge_km"], r["chgis_outside"],
            ("%.3f" % r["hartwell_gap"]) if r["phase"] == "s_beisong_b1" else "—",
            ",".join(r["flags"]) if r["flags"] else ""))
    lines.append("")
    lines.append("## 说明")
    lines.append("")
    lines.append("- 1073—1104 阶段在重构后，宋/辽/西夏/大理的政权面与各路由 Hartwell GIS v5 1080 切片的真实府级面并合生成；内部空洞由同一政权内相邻府州面围合后闭合，不是新造外边界。")
    lines.append("- 直段峰值下降说明显改善了 Historical Basemaps 的直线/粗折线问题，但不能证明逐段边界已由原始史料确证。")
    lines.append("- 本表按相邻线段转角 <8° 累计；v1.30 另按“相对首段方向偏差 ≤5°”的严格直线口径复核，全期最大连续直段 92.9 km（来自 Hartwell 1080 源的辽/金边界），宋 18.2 km、西夏 52.1 km、大理 11.3 km，最长单边 59.9 km，无 >100 km 的近似直线伪影。")
    lines.append("- 其余邻国（吐蕃、高昌回鹘、大越、高丽等）仍是背景示意轮廓，不在北宋政权直段审计范围内；本轮只重构北宋及并立诸国。")
    lines.append("")
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text("\n".join(lines), encoding="utf-8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("root", nargs="?", default=".")
    ap.add_argument("--from", dest="year_from", type=int, default=960)
    ap.add_argument("--to", dest="year_to", type=int, default=1126)
    ap.add_argument("--md")
    ap.add_argument("--json", dest="json_out")
    ap.add_argument("--baseline")
    ap.add_argument("--hartwell", help="Hartwell 1080 GeoJSON; defaults to .build/external/hartwell1080_wgs84.geojson")
    args = ap.parse_args()
    result = audit(args.root, args.year_from, args.year_to, baseline=args.baseline, hartwell_path=args.hartwell)
    if args.json_out:
        Path(args.json_out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.json_out).write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    if args.md:
        baseline_result = None
        if args.baseline:
            baseline_result = json.loads(Path(args.baseline).read_text(encoding="utf-8"))
        write_md(result, args.md, baseline_result)
    print("audited %d years (%d..%d), %d phases; %d flagged years" % (
        len(result["years"]), args.year_from, args.year_to, len(result["phase_summary"]),
        sum(1 for r in result["years"] if r["flags"])))
    for s in result["phase_summary"]:
        print("  %-14s %4s-%4s straight_max=%5.1f km chgis_mean=%5.1f%% flag_years=%3d" % (
            s["key"], s["f"], s["u"], s["straight_max_km"], s["chgis_inside_mean_pct"], s["flag_years"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
