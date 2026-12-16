#!/usr/bin/env python3
"""Build the per-phase cultural-sphere geometry used by the atlas.

The cultural sphere is deliberately *not* a list of every neighbouring
polity.  For each phase it is the dissolved union of the Chinese polities of
that phase (main dynasty, concurrent Chinese regimes and protectorates),
counted over their complete territories and clipped only to Natural Earth
land.  Consequently:

* the whole territory of the main dynasty, its concurrent Chinese regimes
  and its protectorates is included without a High-Qing size cap (for
  instance Ming Jiaozhi, Tang Anxi/Beiting and the full Tibetan or Nanzhao
  polygons are kept);
* Japan, Korea, Vietnam, India, etc. are never pulled into the sphere merely
  because their polities are present as neighbours in the source data;
* the sphere has one outer boundary per component (shared borders inside the
  union disappear);
* all geometry is clipped to Natural Earth land so the boundary cannot run
  out into the sea.

The hand-drawn high-level regions (rg) are kept unchanged in the polity files
for labels and hit-testing.  The browser clips their linework to the land and
to this dissolved sphere at draw time, which aligns them with the sphere and
keeps them off the sea; storing a second copy of every region line here would
balloon the payload without any visual benefit.

Only the Python standard library plus shapely is required.  Run it after
exporting the source polygons and generating the gap-repair patches:

    node tools/export_culture_inputs.js .
    python tools/build_gapfix.py .
    python tools/build_culture.py .

The output is one file per period under data/culture/<period>.js so the page
only downloads the displayed period.  Gap patches assigned to Chinese members
are included in the union; patches assigned only to neighbours stay outside it.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

from shapely import set_precision
from shapely.geometry import Polygon, shape
from shapely.ops import unary_union

ROLES = {"main", "vassal", "rival", "protectorate"}
# A few foreign kingdoms appear in the source with role "protectorate" because
# a Chinese court once granted them a nominal title, but they are not Chinese
# territory.  Keep them out of the territorial cultural sphere.
EXCLUDED_MEMBER_NAMES = {"中天竺"}
TOLERANCE = 0.01            # degrees; well below one screen pixel at country scale
MIN_COMPONENT_AREA = 0.0008 # drop sub-pixel island speckles
MIN_HOLE_AREA = 0.005       # fill hairline holes that are visually noise


def as_shape(g):
    if not g:
        return None
    if g.get("t") == "Polygon":
        return shape({"type": "Polygon", "coordinates": g["c"]})
    if g.get("t") == "MultiPolygon":
        return shape({"type": "MultiPolygon", "coordinates": g["c"]})
    return None


def polygons_of(geom):
    if geom is None or geom.is_empty:
        return []
    if geom.geom_type == "Polygon":
        return [geom]
    if geom.geom_type == "MultiPolygon":
        return list(geom.geoms)
    if geom.geom_type == "GeometryCollection":
        out = []
        for part in geom.geoms:
            out.extend(polygons_of(part))
        return out
    return []


def clean_polygonal(geom, simplify=True):
    """Merge, simplify and remove sub-pixel islands / hairline holes."""
    if geom is None or geom.is_empty:
        return None
    if simplify:
        geom = geom.simplify(TOLERANCE, preserve_topology=True)
    merged = unary_union(polygons_of(geom.buffer(0)))
    kept = []
    for poly in polygons_of(merged):
        if poly.area < MIN_COMPONENT_AREA:
            continue
        holes = [ring for ring in poly.interiors if Polygon(ring).area >= MIN_HOLE_AREA]
        kept.append(Polygon(poly.exterior, holes))
    if not kept:
        return None
    return unary_union(kept).buffer(0)


def round_coords(value, digits=3):
    if isinstance(value, (list, tuple)):
        if value and isinstance(value[0], (int, float)):
            return [round(float(x), digits) for x in value]
        return [round_coords(v, digits) for v in value]
    return value


def js_geom(geom):
    if geom is None or geom.is_empty:
        return None
    if geom.geom_type == "Polygon":
        return {"t": "Polygon", "c": round_coords([list(ring.coords) for ring in [geom.exterior] + list(geom.interiors)])}
    if geom.geom_type == "MultiPolygon":
        polys = []
        for poly in geom.geoms:
            polys.append([list(ring.coords) for ring in [poly.exterior] + list(poly.interiors)])
        return {"t": "MultiPolygon", "c": round_coords(polys)}
    return None


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
    inp = root / ".build" / "culture-input"
    land_path = inp / "land.geojson"
    phases_path = inp / "phases.json"
    if not phases_path.exists() or not land_path.exists():
        raise SystemExit("缺少 .build/culture-input；请先运行 node tools/export_culture_inputs.js .")
    land_fc = json.loads(land_path.read_text(encoding="utf-8"))
    src = json.loads(phases_path.read_text(encoding="utf-8"))
    phases = src["phases"]
    land = unary_union([shape(f["geometry"]).buffer(0) for f in land_fc["features"]])

    # Gap-repair patches (data/gapfix/<period>.js) are part of the effective
    # polity geometry the browser renders, so any patch assigned to a Chinese
    # member must also enter the dissolved cultural sphere.
    gapfix_dir = root / "data" / "gapfix"
    gapfix = {}
    if gapfix_dir.is_dir():
        for gapfix_path in sorted(gapfix_dir.glob("*.js")):
            text = gapfix_path.read_text(encoding="utf-8")
            start = text.index("window.AtlasGapfix[") + len("window.AtlasGapfix[")
            end = text.index("]=", start)
            period_id = json.loads(text[start:end])
            gapfix[period_id] = json.loads(text[text.index("=", end) + 1:text.rindex(";})();")])
        print("空洞修补补片:", sum(len(v) for p in gapfix.values() for v in p.values()), "个")

    # Taiwan, Hong Kong and Macau are absent from the PRC main polity polygon
    # in the source, but present in the modern county layer.  They are part of
    # the contemporary cultural sphere, so merge their real outlines in.
    modern_extra = []
    extra_path = inp / "modern-extra.geojson"
    if extra_path.exists():
        extra_fc = json.loads(extra_path.read_text(encoding="utf-8"))
        modern_extra = [shape(f["geometry"]).buffer(0) for f in extra_fc.get("features", [])]
        print("台湾/港澳补充轮廓:", len(modern_extra), "个")

    out = {}
    started = time.time()
    total = 0
    for phase in phases:
        period_id = phase["period"]
        phase_key = "%s@%s" % (phase["key"], phase["f"])
        selected = []
        for f in phase.get("po", []):
            if f.get("n") in EXCLUDED_MEMBER_NAMES:
                continue
            if f.get("r") in ROLES:
                g = as_shape(f.get("g"))
                if g is not None:
                    selected.append((f, g.buffer(0)))
        for patch in gapfix.get(period_id, {}).get(phase_key, []):
            if patch.get("r") in ROLES:
                g = as_shape(patch.get("g"))
                if g is not None and not g.is_empty:
                    selected.append((patch, g.buffer(0)))
        if not selected:
            continue
        unioned = unary_union([g for _, g in selected])
        if period_id == "prc" and modern_extra:
            unioned = unary_union([unioned] + modern_extra)
        unioned = unioned.intersection(land)
        culture_geom = clean_polygonal(unioned)
        if culture_geom is None:
            continue
        # Simplification can push a coastline edge a few metres outside land.
        # Trim once more without simplifying so the stored geometry is strictly
        # inside the Natural Earth land mask.
        culture_geom = clean_polygonal(culture_geom.intersection(land), simplify=False)
        if culture_geom is None:
            continue
        # Snap to the three-decimal output grid with GEOS precision reduction
        # (valid_output), otherwise plain rounding can create a self-touching
        # ring in a few dense Wudai polygons.
        culture_geom = set_precision(culture_geom, 0.001, mode="valid_output")
        if culture_geom is None or culture_geom.is_empty or not culture_geom.is_valid:
            raise SystemExit("文化圈几何无效：" + phase["period"] + " " + str(phase["key"]))

        key = phase_key
        members = []
        seen = set()
        for f, g in selected:
            name = f.get("n") or ""
            if not name or name in seen:
                continue
            # A member wholly outside the land mask contributes nothing to the
            # sphere, so it must not appear in the member chips either.  The
            # main dynasty is always retained.  (With no High-Qing cap, Ming
            # Jiaozhi and the full Tang protectorates now remain members.)
            if f.get("r") != "main":
                if g.intersection(culture_geom).area <= 0.001:
                    continue
            seen.add(name)
            members.append(name)
        out.setdefault(period_id, {})[key] = {
            "g": js_geom(culture_geom),
            "m": members,
        }
        total += 1

    out_dir = root / "data" / "culture"
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob("*.js"):
        old.unlink()
    total_bytes = 0
    for period_id in sorted({phase["period"] for phase in phases}):
        recs = out.get(period_id, {})
        payload = ("(function(){window.AtlasCulture=window.AtlasCulture||{};window.AtlasCulture[" +
                   json.dumps(period_id) + "]=" +
                   json.dumps(recs, ensure_ascii=False, separators=(",", ":")) + ";})();\n")
        path = out_dir / (period_id + ".js")
        path.write_text(payload, encoding="utf-8")
        total_bytes += len(payload.encode("utf-8"))
    legacy = root / "data" / "culture.js"
    if legacy.exists():
        legacy.unlink()
    size_mb = total_bytes / (1024 * 1024)
    print("已写入 %s/*.js：%d 个分期，%.2f MB，用时 %.1fs" % (out_dir, total, size_mb, time.time() - started))


if __name__ == "__main__":
    main()
