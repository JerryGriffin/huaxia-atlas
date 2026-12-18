#!/usr/bin/env python3
"""Year-by-year / province-by-province region coverage audit (v1.26).

Writes docs/REGION_COVERAGE_AUDIT.md from the current
`.build/culture-input/phases.json` (produced by
`node tools/export_culture_inputs.js .`).  For every phase and every polity that
has high-level region children it reports the region names, the remaining land
gap, the largest residual component, sibling overlap and overhang outside the
parent.  The baseline column (before v1.26 completion) is parsed from
`.build/region-fills-run.log` when that build log is available.

Usage: py tools/audit_region_coverage.py . docs/REGION_COVERAGE_AUDIT.md
"""
from __future__ import annotations
import json, re, sys, time
from pathlib import Path
from shapely import make_valid
from shapely.geometry import Point, shape
from shapely.ops import unary_union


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


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
    out_path = Path(sys.argv[2]) if len(sys.argv) > 2 else root / "docs" / "REGION_COVERAGE_AUDIT.md"
    inp = root / ".build" / "culture-input"
    phases = json.loads((inp / "phases.json").read_text(encoding="utf-8"))["phases"]
    land_fc = json.loads((inp / "land.geojson").read_text(encoding="utf-8"))
    land = unary_union([shape(f["geometry"]).buffer(0) for f in land_fc["features"]])
    baseline = {}
    blog = root / ".build" / "region-fills-run.log"
    if blog.exists():
        raw = blog.read_bytes()
        text = ""
        for enc in ("utf-16", "utf-8-sig", "utf-8"):
            try:
                cand = raw.decode(enc)
                if "gap_before" in cand:
                    text = cand
                    break
            except Exception:
                pass
        for line in text.splitlines():
            m = re.match(r"^(\S+) (-?\d+) (\S+) gap_before=([\d.]+) filled=([\d.]+) resid=([\d.]+)", line)
            if m:
                baseline["%s@%s" % (m.group(1), m.group(3))] = float(m.group(4))

    rows = []
    per_period = {}
    started = time.time()
    for ph in phases:
        rg_rows = ph.get("rg") or []
        if not rg_rows:
            continue
        pid, f, u = ph["period"], ph["f"], ph["u"]
        pp = per_period.setdefault(pid, {"phases": 0, "parents": 0, "regions": 0,
                                         "gap": 0.0, "max_piece": 0.0, "overlap": 0.0,
                                         "outside": 0.0, "baseline": 0.0})
        pp["phases"] += 1
        base = baseline.get("%s@%s" % (pid, ph["key"]), 0.0)
        pp["baseline"] += base
        drivable = []
        for idx, pf in enumerate(ph["po"]):
            if pf.get("r") == "neighbor":
                continue
            pg = geom_of(pf)
            if pg is not None and not pg.is_empty:
                drivable.append((idx, pf, pg))
        assigned = {}
        for rf in rg_rows:
            rg = geom_of(rf)
            if rg is None or rg.is_empty:
                continue
            a = rf.get("a")
            parent = None
            if a:
                pt = Point(a)
                ba = 1e99
                for idx, pf, pg in drivable:
                    if pg.contains(pt) and pg.area < ba:
                        ba = pg.area
                        parent = idx
                if parent is None:
                    nd = 4.5
                    for idx, pf, pg in drivable:
                        d = pg.distance(pt)
                        if d < nd:
                            nd = d
                            parent = idx
            if parent is not None:
                assigned.setdefault(parent, []).append((rf, rg))
        for pidx, items in assigned.items():
            pf = ph["po"][pidx]
            pg = clean(geom_of(pf))
            if pg is None:
                continue
            pp["parents"] += 1
            pp["regions"] += len(items)
            regs = [rg for rf, rg in items]
            used = unary_union(regs)
            overlap = max(0.0, sum(g.area for g in regs) - used.area)
            outside = sum(g.difference(pg).area for g in regs)
            gap_parts = parts(clean(pg.difference(used).intersection(land)))
            gap = sum(c.area for c in gap_parts)
            max_piece = max((c.area for c in gap_parts), default=0.0)
            pp["gap"] += gap
            pp["overlap"] += overlap
            pp["outside"] += outside
            pp["max_piece"] = max(pp["max_piece"], max_piece)
            rows.append({
                "period": pid, "f": f, "u": u, "key": ph["key"], "polity": pf.get("n", ""),
                "regions": [rf.get("n", "") for rf, rg in items], "gap": gap,
                "max_piece": max_piece, "overlap": overlap, "outside": outside,
                "baseline": base,
            })
    total = {k: sum(v[k] for v in per_period.values())
             for k in ("phases", "parents", "regions", "gap", "overlap", "outside", "baseline")}
    total["max_piece"] = max((v["max_piece"] for v in per_period.values()), default=0.0)

    lines = []
    lines.append("# 高级政区覆盖逐年逐省审计（v1.26）\n")
    lines.append("> 生成命令：`py tools/audit_region_coverage.py . docs/REGION_COVERAGE_AUDIT.md`。"
                 "数据口径：`node tools/export_culture_inputs.js .` 导出的当前 `data/polities/*.js`；"
                 "陆地掩膜为 Natural Earth。面积单位均为平方度。\n")
    lines.append("## 口径\n")
    lines.append("- 逐分期检查每一个带有高级政区（道/路/省/郡/州等）的**非邻国政权**。"
                 "政区按图面锚点归属：锚点在最小政权面内者优先，否则取 4.5° 内最近政权；与浏览器 `buildHierarchy()` 一致。")
    lines.append("- 覆盖缺口 = 政权面 − 本政权全部高级政区并集，再与陆地求交。"
                 "v1.26 由 `tools/build_region_fills.py` 把缺口并入共享边界最长的相邻政区（离岛取最近政区），"
                 "因此边界只沿用政权外缘或已有政区边界，不新建任意单元。")
    lines.append("- 基线（v1.25 缺口）取自 `tools/build_region_fills.py` 首次运行日志；当前缺口是完成后的残余数值碎片。"
                 "“残留最大片”是当前政权内最大的未覆盖碎片面积。\n")
    lines.append("## 总计\n")
    lines.append("| 有高级政区的分期 | 父政权 | 高级政区 | v1.25 基线缺口 | 当前残留缺口 | 最大残留片 | 兄弟重叠 | 越出父面 |")
    lines.append("|---|---|---|---|---|---|---|---|")
    lines.append("| %d | %d | %d | %.2f | %.4f | %.6f | %.4f | %.4f |" % (
        total["phases"], total["parents"], total["regions"], total["baseline"],
        total["gap"], total["max_piece"], total["overlap"], total["outside"]))
    lines.append("")
    lines.append("## 逐时期汇总\n")
    lines.append("| 时期 | 分期数 | 父政权 | 高级政区 | v1.25 基线缺口 | 当前残留缺口 | 最大残留片 | 兄弟重叠 | 越出父面 |")
    lines.append("|---|---|---|---|---|---|---|---|---|")
    order = [p["period"] for p in phases]
    seen = []
    for pid in order:
        if pid in per_period and pid not in seen:
            seen.append(pid)
    for pid in seen:
        v = per_period[pid]
        lines.append("| %s | %d | %d | %d | %.2f | %.4f | %.6f | %.4f | %.4f |" % (
            pid, v["phases"], v["parents"], v["regions"], v["baseline"], v["gap"],
            v["max_piece"], v["overlap"], v["outside"]))
    lines.append("")
    lines.append("## 逐分期逐政权明细\n")
    for pid in seen:
        lines.append("### %s\n" % pid)
        lines.append("| 起讫年 | 阶段 | 政权 | 政区数 | 政区 | 读数 | 残留缺口 | 最大片 | 重叠 | 越出父面 |")
        lines.append("|---|---|---|---|---|---|---|---|---|---|")
        for r in rows:
            if r["period"] != pid:
                continue
            lines.append("| %s–%s | `%s` | %s | %d | %s | %s | %.4f | %.6f | %.5f | %.5f |" % (
                r["f"], r["u"], r["key"], r["polity"], len(r["regions"]),
                "、".join(r["regions"]), "v1.26 补全" if r["baseline"] > 0.05 else "原样闭合",
                r["gap"], r["max_piece"], r["overlap"], r["outside"]))
        lines.append("")
    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("区域覆盖审计：%d 分期 / %d 父政权 / %d 政区；基线缺口 %.2f，残留 %.4f，最大片 %.6f，重叠 %.4f，越出 %.4f；用时 %.1fs -> %s" % (
        total["phases"], total["parents"], total["regions"], total["baseline"],
        total["gap"], total["max_piece"], total["overlap"], total["outside"],
        time.time() - started, out_path))


if __name__ == "__main__":
    main()
