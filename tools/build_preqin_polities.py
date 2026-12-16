#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Rebuild the pre-Qin (Western Zhou, Spring and Autumn, early Warring States)
polity layers with one polygon per major vassal state.

The starting point is the 403 BCE snapshot already present in
``data/polities/zhanguo.js`` (itself derived from the Jiangshan Atlas /
Historical Basemaps source used by the project).  From those state polygons
this script derives earlier phases by splitting, merging and clipping
(Hexi, Wu/Yue, Jin before its partition, Chu's earlier core, etc.), adds small
secondary fiefs around their recorded capitals, and removes overlaps
deterministically.

These are *schematic* historical territories, not surveyed borders.  Phase
captions intentionally use standard period terms (西周前期/晚期, 春秋初期/
中期/晚期, 战国初期).

Inputs (read at build time):
  data/polities/zhanguo.js  - 403 BCE state polygons
  data/geo.js               - Natural Earth land rings (for clipping)

Outputs (written into data/polities/):
  xizhou.js   - 2 phases, each with the royal domain and individual fiefs
  chunqiu.js  - 3 phases (early / middle / late)
  zhanguo.js  - new 475-404 BCE phase followed by the existing 403-221 phases

Requires: shapely (``.build/pylib`` or normal Python environment).
Run after a build that produced data/polities/zhanguo.js:
    py tools/build_preqin_polities.py .
"""
from __future__ import annotations

import json
import math
import os
import re
import sys
from pathlib import Path

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
sys.path.insert(0, str(ROOT / ".build" / "pylib"))
from shapely import affinity, set_precision  # noqa: E402
from shapely.geometry import Polygon, box, shape  # noqa: E402
from shapely.ops import unary_union  # noqa: E402


# ---------------------------------------------------------------------------
# basic helpers
# ---------------------------------------------------------------------------

def load_js_json(path: Path, marker: str):
    text = path.read_text(encoding="utf-8")
    m = re.search(marker, text, re.S)
    if not m:
        raise SystemExit("无法在 %s 中定位数据" % path)
    return json.loads(m.group(1))


def geom_of_js(g):
    return shape({"type": g["t"], "coordinates": g["c"]})


def js_geom(g):
    """Convert a shapely Polygon/MultiPolygon to the compact atlas format."""
    if g is None or g.is_empty:
        return None
    polys = list(g.geoms) if g.geom_type == "MultiPolygon" else [g]
    parts = []
    for p in polys:
        if p.is_empty or p.area <= 0:
            continue
        rings = []
        for ring in [p.exterior] + list(p.interiors):
            coords = [[round(float(x), 3), round(float(y), 3)] for x, y in ring.coords]
            if coords and coords[0] != coords[-1]:
                coords.append(coords[0])
            rings.append(coords)
        parts.append(rings)
    if not parts:
        return None
    return {"t": "Polygon" if len(parts) == 1 else "MultiPolygon",
            "c": parts[0] if len(parts) == 1 else parts}


def clean(g, simplify=0.025, min_area=0.02):
    if g is None or g.is_empty:
        return None
    g = g.buffer(0)
    if simplify:
        g = g.simplify(simplify, preserve_topology=True)
    g = g.intersection(LAND)
    g = g.buffer(0)
    if g.is_empty:
        return None
    parts = list(g.geoms) if g.geom_type == "MultiPolygon" else [g]
    parts = [p for p in parts if p.geom_type == "Polygon" and p.area >= min_area]
    if not parts:
        return None
    g = unary_union(parts).buffer(0)
    # Reduce to the 3-decimal output grid while keeping GEOS topology valid.
    # Plain coordinate rounding can otherwise introduce self-touching rings
    # (seen on the Wu/Yue boundary after export).
    g = set_precision(g, 0.001, mode="valid_output")
    if g.is_empty:
        return None
    parts = list(g.geoms) if g.geom_type == "MultiPolygon" else [g]
    parts = [p for p in parts if p.geom_type == "Polygon" and p.area >= min_area]
    if not parts:
        return None
    g = unary_union(parts)
    return g.buffer(0) if not g.is_valid else g


def blob(lon, lat, rx, ry, seed=0, n=48):
    """Irregular rounded polygon used only for small schematic fiefs.

    The wobble is a function of the angle, not of the vertex index, and the
    outline is sampled densely.  Raising ``n`` therefore adds real geometric
    detail without adding high-frequency zig-zags to the outline.  The old
    n=12 blobs were visibly polygonal when the map was zoomed in.
    """
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        wob = (1.0
               + 0.14 * math.sin(seed * 0.37 + 3.0 * a)
               + 0.08 * math.cos(seed * 0.23 + 5.0 * a)
               + 0.03 * math.sin(seed * 0.11 + 9.0 * a))
        pts.append((lon + rx * wob * math.cos(a), lat + ry * wob * math.sin(a)))
    return Polygon(pts)


def anchor_of(g):
    p = g.representative_point()
    return [round(p.x, 2), round(p.y, 2)]


def area_anchor(g, lon, lat):
    """Return the requested label anchor if it lies inside, otherwise a safe
    interior point on the same landmass (keeps labels off of water/gaps)."""
    from shapely.geometry import Point
    pt = Point(lon, lat)
    if g.contains(pt):
        return [lon, lat]
    return anchor_of(g)


# ---------------------------------------------------------------------------
# source polygons
# ---------------------------------------------------------------------------

zhanguo_path = ROOT / "data" / "polities" / "zhanguo.js"
zg = load_js_json(zhanguo_path, r'polities\["zhanguo"\]\s*=\s*(\{.*\});\s*\}\)\(\);')
source_phases = zg["phases"]
ph403 = next(p for p in source_phases if p["f"] == -403)
S = {f["n"]: geom_of_js(f["g"]) for f in ph403["po"] if f.get("r") != "neighbor"}
TINT = {f["n"]: f.get("t") for f in ph403["po"] if f.get("r") != "neighbor"}

geo = load_js_json(ROOT / "data" / "geo.js", r'window\.AtlasGeo\s*=\s*(\{.*\});\s*\}\)\(\);')
LAND = unary_union([Polygon(r) for r in geo["land"] if len(r) >= 4]).buffer(0)
LAND = LAND.intersection(box(70, 15, 140, 55))

qin0 = S["秦"]
chu0 = S["楚"]
qi0 = S["齐"]
lu0 = S["鲁"]
yan0 = S["燕"]
song0 = S["宋"]
zheng0 = S["郑"]
zhou0 = S["周"]
yue0 = S["越"]
zhongshan0 = S["中山"]
yiqu0 = S["义渠"]
shu0 = S["蜀"]
ba0 = S["巴"]
zhao0 = S["赵"]
han0 = S["韩"]
wei0 = S["魏"]
wei_west = wei0.intersection(box(90, 30, 110.45, 42))
wei_east = wei0.intersection(box(110.45,30,130,42))

# Hexi west of the Yellow River (held by Qin before Wei Wenhou took it in the
# 410s-400s BCE).  Wei's 403 BCE western part is compressed southward by a
# smooth scale, so its north edge follows a natural outline instead of a
# straight clipping line.
hexi = clean(affinity.scale(wei_west, xfact=0.95, yfact=0.74, origin=(108.5, 34.5)), 0.03, 0.02)
qin_wz = clean(affinity.scale(qin0, xfact=0.44, yfact=0.92, origin=(103.5, 34.3)), 0.03, 0.02)
qin_wz_late = clean(affinity.scale(qin0, xfact=0.50, yfact=0.92, origin=(103.5, 34.3)), 0.03, 0.02)

# Western Zhou royal domain: Zongzhou (Guanzhong east of Qin's western fief),
# Hexi and Chengzhou (Luoyang).  Qin's two Western Zhou phases carve their own
# western fief out of this area.
wz_main_early = clean(unary_union([qin0, hexi, zhou0]).difference(qin_wz), 0.03, 0.02)
wz_main_late = clean(unary_union([qin0, hexi, zhou0]).difference(qin_wz_late), 0.03, 0.02)

# All territory formerly under Jin's house before the partition.  The Han
# clan's southern lobe (Nanyang) is kept with Jin in the middle/late phases,
# otherwise a blank hole would appear between Qin, Jin and Chu.
jin_all = unary_union([zhao0, han0, wei_east])
han_south = clean(han0.intersection(box(110.2, 32.3, 114.0, 35.0)), 0.03, 0.02)


def jin_core(cx, cy, rx, ry, seed, with_nanyang=False):
    g = jin_all.intersection(blob(cx, cy, rx, ry, seed, n=48))
    if with_nanyang:
        g = unary_union([g, han_south])
    return clean(g, 0.035, 0.02)


jin_wz = jin_core(113.2, 37.1, 4.0, 3.0, 41, True)
jin_early = jin_core(112.0, 36.5, 2.7, 1.9, 42)
jin_mid = jin_core(112.8, 37.0, 3.6, 2.7, 43, True)
jin_late = jin_core(113.2, 37.1, 4.0, 3.0, 44, True)
qin_wz_early = unary_union([qin0, hexi])
qin_spring = unary_union([qin0, hexi])
# Spring-and-Autumn Qin must not shrink back to its early Western Zhou size.
# With the 0.44 scale inherited from qin_wz, Qin's capital Pingyang (107.3E)
# fell outside the state; the late Western Zhou scale (0.50) includes it and
# gives the early Spring-and-Autumn phase the same core as late Western Zhou.
qin_spring_early = qin_wz_late

qi_early = clean(qi0.intersection(blob(119.5, 37.0, 2.6, 1.6, 45, n=48)), 0.03, 0.02)
qi_mid = clean(qi0.intersection(blob(119.7, 37.0, 3.0, 1.8, 46, n=48)), 0.03, 0.02)
qi_late = qi0

zheng_early = clean(zheng0.buffer(0.25), 0.025, 0.02)
zheng_mid = clean(zheng0.buffer(0.08), 0.025, 0.02)
zheng_late = zheng0

zhou_early = clean(zhou0.buffer(0.12), 0.02, 0.015)
zhou_mid = zhou0
zhou_late = zhou0

# Chu shrinks toward its western core; the outer outline stays organic.
chu_early = clean(affinity.scale(chu0, xfact=0.48, yfact=0.62, origin=(111.8, 31.4)), 0.035, 0.02)
chu_mid = clean(affinity.scale(chu0, xfact=0.80, yfact=0.84, origin=(111.8, 31.4)), 0.035, 0.02)
chu_late = chu0

# Wu and Yue share a wavy boundary rather than a latitude line.
yue_s = clean(yue0.intersection(blob(120.3, 29.2, 2.6, 1.6, 31, n=48)), 0.03, 0.02)


def wu_core(cx, cy, rx, ry, seed):
    return clean(yue0.intersection(blob(cx, cy, rx, ry, seed, n=48)).difference(yue_s), 0.03, 0.02)


wu_early = wu_core(120.3, 31.3, 2.2, 1.3, 32)
wu_mid = wu_core(120.2, 31.5, 2.5, 1.5, 33)
wu_late = wu_core(120.0, 32.2, 3.8, 2.5, 34)
wu_wz = wu_core(120.4, 31.0, 1.8, 1.1, 35)
xianyu = clean(zhongshan0.buffer(-0.08), 0.03, 0.02)

chu_wz = clean(affinity.scale(chu0, xfact=0.50, yfact=0.64, origin=(111.8, 31.4)), 0.035, 0.02)
song_wz = clean(affinity.scale(song0, xfact=0.72, yfact=0.80, origin=(116.4, 34.4)), 0.03, 0.02)

# small secondary fiefs (schematic, centred on their capitals)
SMALL = {
    "卫": blob(114.55, 35.55, 0.72, 0.62, 1),
    "陈": blob(114.88, 33.73, 0.68, 0.60, 2),
    "蔡": blob(114.26, 33.28, 0.60, 0.55, 3),
    "曹": blob(115.55, 35.08, 0.50, 0.40, 4),
    "莒": blob(118.20, 35.55, 0.62, 0.48, 5),
    "邾": blob(117.00, 35.35, 0.34, 0.28, 6),
    "许": blob(113.72, 33.95, 0.36, 0.34, 7),
    "随": blob(113.40, 31.70, 0.62, 0.55, 8),
    "申": blob(112.55, 33.00, 0.62, 0.58, 9),
    "息": blob(114.74, 32.35, 0.42, 0.34, 10),
    "徐": blob(117.40, 34.20, 0.82, 0.58, 11),
}
SMALL = {k: clean(v, 0.008, 0.008) for k, v in SMALL.items()}

TINT.update({
    "周王畿": "#b08a3e", "周王室": "#b08a3e", "晋": "#b04f3e", "齐": "#2b7270",
    "鲁": "#c4516c", "燕": "#365880", "宋": "#8a5a36", "郑": "#1c7eb2",
    "秦": "#6a5a4a", "楚": "#2d6b3f", "吴": "#3f7fa6", "越": "#7c6a9e",
    "卫": "#6d8a56", "陈": "#b07a45", "蔡": "#9a6a8a", "曹": "#a78c3a",
    "莒": "#4f8f7a", "邾": "#a8624e", "许": "#7f7d5e", "随": "#5d8a80",
    "申": "#8a7a4f", "息": "#996b55", "徐": "#6c8d86", "鲜虞": "#4f8f44",
    "义渠": "#c4942b", "蜀": "#8c6239", "巴": "#52788a",
})

# label anchors (capital sites; the script keeps them inside the polygon)
ANCHORS = {
    "周王畿": (109.0, 34.55), "周王室": (112.45, 34.62),
    "晋": (112.20, 37.00), "齐": (118.35, 36.82), "鲁": (116.99, 35.60),
    "燕": (116.35, 39.90), "宋": (115.65, 34.42), "郑": (113.74, 34.38),
    "秦": (107.40, 34.52), "楚": (112.18, 30.35), "吴": (120.58, 31.30),
    "越": (119.90, 30.30), "卫": (114.65, 35.55), "陈": (114.88, 33.73),
    "蔡": (114.26, 33.28), "曹": (115.55, 35.08), "莒": (118.20, 35.55),
    "邾": (117.00, 35.35), "许": (113.72, 33.95), "随": (113.40, 31.70),
    "申": (112.55, 33.00), "息": (114.74, 32.35), "徐": (117.40, 34.20),
    "鲜虞": (114.55, 38.40), "义渠": (106.50, 36.55), "蜀": (104.40, 31.20),
    "巴": (107.10, 30.25), "中山": (114.60, 38.40),
}

# state kind shown on hover cards
KIND = {
    "周王畿": "王畿", "周王室": "王畿", "蜀": "方国", "巴": "方国",
    "义渠": "方国", "鲜虞": "方国",
}


# ---------------------------------------------------------------------------
# phase builders
# ---------------------------------------------------------------------------

def build_states(items):
    """items: (name, geom, role) -> non-overlapping features, bigger first."""
    main = []
    rest = []
    for name, geom, role in items:
        # Keep the dense small-fief outlines made by blob()/SMALL; the old
        # 0.025 pass reduced them to ~15 angular points before they ever
        # reached the final cleanup.
        g = clean(geom, 0.008, 0.008)
        if g is None or g.is_empty:
            print("  ! empty geometry skipped:", name)
            continue
        rec = {
            "n": name, "r": role, "t": TINT.get(name), "k": KIND.get(name, "诸侯国"),
            "g": g,
        }
        if role == "main":
            main.append(rec)
        else:
            rest.append(rec)
    rest.sort(key=lambda r: r["g"].area, reverse=True)
    ordered = main + rest
    # Resolve accidental overlaps deterministically: earlier (larger/main)
    # features yield to later ones.  Small fiefs therefore appear as enclaves
    # rather than being hidden under a larger neighbour.
    for i in range(len(ordered)):
        gi = ordered[i]["g"]
        for j in range(i + 1, len(ordered)):
            gj = ordered[j]["g"]
            if gi.intersects(gj):
                inter = gi.intersection(gj)
                if inter.area > 0.004:
                    gi = gi.difference(gj)
        ordered[i]["g"] = gi
    out = []
    for rec in ordered:
        # Final cleanup is deliberately finer than the intermediate passes:
        # the small fief blobs were being reduced back to ~15 angular points
        # by a 0.02 deg simplification here, undoing the denser sampling above.
        g = clean(rec["g"], 0.008, 0.008)
        if g is None or g.is_empty:
            print("  ! empty after overlap removal:", rec["n"])
            continue
        a = ANCHORS.get(rec["n"])
        rec["g"] = js_geom(g)
        rec["a"] = area_anchor(g, a[0], a[1]) if a else anchor_of(g)
        out.append(rec)
    return out


def make_phase(f, u, caption, items, places):
    po = build_states(items)
    # sort neighbours? these phases have no neighbours: all polities are
    # Chinese states or culturally affiliated peripheral polities.
    return {
        "f": f, "u": u, "key": caption, "cap": caption, "note": "",
        "places": places,
        "po": po,
        "rg": [],
    }


# capital marker helpers ----------------------------------------------------

def pl(name, kind, lon, lat):
    return {"n": name, "t": kind, "xy": [lon, lat]}


CAP = {
    "周王畿": ("镐京", "王畿", 108.77, 34.23),
    "周王室": ("洛邑", "王畿", 112.45, 34.62),
    "晋": ("绛", "晋", 111.35, 35.62),
    "齐": ("临淄", "齐", 118.35, 36.82),
    "鲁": ("曲阜", "鲁", 116.99, 35.60),
    "燕": ("蓟", "燕", 116.35, 39.90),
    "宋": ("商丘", "宋", 115.65, 34.42),
    "郑": ("新郑", "郑", 113.74, 34.40),
    "楚": ("郢", "楚", 112.18, 30.35),
    "秦": ("雍", "秦", 107.40, 34.52),
    "吴": ("姑苏", "吴", 120.58, 31.30),
    "越": ("会稽", "越", 120.58, 30.00),
    "陈": ("宛丘", "陈", 114.88, 33.73),
    "蔡": ("上蔡", "蔡", 114.26, 33.28),
    "曹": ("陶丘", "曹", 115.57, 35.07),
    "莒": ("莒", "莒", 118.20, 35.55),
    "邾": ("邹", "邾", 117.00, 35.35),
    "许": ("许", "许", 113.85, 34.03),
    "随": ("随", "随", 113.38, 31.69),
    "申": ("申", "申", 112.53, 33.00),
    "息": ("息", "息", 114.74, 32.34),
    "徐": ("徐", "徐", 117.18, 34.26),
    "蜀": ("成都", "蜀", 104.07, 30.67),
    "巴": ("江州", "巴", 106.55, 29.56),
    "鲜虞": ("鲜虞", "鲜虞", 114.55, 38.40),
    "义渠": ("义渠", "义渠", 107.20, 36.50),
    "中山": ("灵寿", "中山", 114.20, 38.25),
}


def places_for(names, overrides=None, skip=()):
    overrides = overrides or {}
    out = []
    for n in names:
        if n in skip or n not in CAP:
            continue
        label, kind, lon, lat = overrides.get(n, CAP[n])
        out.append(pl(label, kind, lon, lat))
    return out


# ---------------------------------------------------------------------------
# 西周
# ---------------------------------------------------------------------------

wz_common = [
    ("齐", qi0, "vassal"),
    ("鲁", lu0, "vassal"),
    ("燕", yan0, "vassal"),
    ("晋", jin_early, "vassal"),
    ("卫", SMALL["卫"], "vassal"),
    ("宋", song_wz, "vassal"),
    ("陈", SMALL["陈"], "vassal"),
    ("蔡", SMALL["蔡"], "vassal"),
    ("曹", SMALL["曹"], "vassal"),
    ("秦", qin_wz, "vassal"),
    ("楚", chu_wz, "vassal"),
    ("吴", wu_wz, "vassal"),
    ("越", yue_s, "vassal"),
    ("徐", SMALL["徐"], "vassal"),
    ("蜀", shu0, "rival"),
    ("巴", ba0, "rival"),
]
# 西周前期: Qin still in Longxi / Xi Dajiang; late Western Zhou reaches the
# Qian valley and the Wei river approaches but not Guanzhong.
wz_early = [("周王畿", wz_main_early, "main")]
for n, g, r in wz_common:
    if n == "秦":
        g = qin_wz
    elif n == "晋":
        g = jin_core(111.8, 36.5, 1.8, 1.6, 47)
    wz_early.append((n, g, r))

wz_late = [("周王畿", wz_main_late, "main")]
for n, g, r in wz_common:
    if n == "秦":
        g = qin_wz_late
    elif n == "晋":
        g = jin_core(111.9, 36.5, 2.1, 1.8, 48)
    wz_late.append((n, g, r))

wz_early_names = [n for n, _, _ in wz_early]
wz_late_names = [n for n, _, _ in wz_late]
xizhou_phases = [
    make_phase(-1046, -900,
               "前 1046 — 前 900 · 西周前期：武王克商，成康之治，封建诸侯",
               wz_early,
               places_for(wz_early_names,
                          overrides={"晋": ("唐", "晋", 111.72, 35.74),
                                     "秦": ("西犬丘", "秦", 105.60, 34.60),
                                     "卫": ("朝歌", "卫", 114.20, 35.61)})),
    make_phase(-899, -771,
               "前 899 — 前 771 · 西周晚期：王室衰微，共和行政，犬戎破镐京",
               wz_late,
               places_for(wz_late_names,
                          overrides={"晋": ("绛", "晋", 111.35, 35.62),
                                     "秦": ("汧", "秦", 106.90, 34.55),
                                     "卫": ("朝歌", "卫", 114.20, 35.61)})),
]

# ---------------------------------------------------------------------------
# 春秋
# ---------------------------------------------------------------------------

def chunqiu_items(main_geom, jin, qi, zheng, zhou, qin, chu, wu,
                  small_names, extra=()):
    items = [
        ("周王室", main_geom, "main"),
        ("晋", jin, "vassal"),
        ("齐", qi, "vassal"),
        ("鲁", lu0, "vassal"),
        ("燕", yan0, "vassal"),
        ("宋", song0, "vassal"),
        ("郑", zheng, "vassal"),
        ("秦", qin, "vassal"),
        ("楚", chu, "vassal"),
        ("吴", wu, "vassal"),
        ("越", yue_s, "vassal"),
    ]
    for n in small_names:
        items.append((n, SMALL[n], "vassal"))
    for n, g in extra:
        items.append((n, g, "rival"))
    return items


# 春秋初期: 770-680 BCE
cq_early_small = ["卫", "陈", "蔡", "曹", "莒", "邾", "许", "随", "申", "息", "徐"]
cq_early_extra = [("蜀", shu0), ("巴", ba0)]
cq_early_items = chunqiu_items(
    zhou_early, jin_early, qi_early, zheng_early, zhou_early,
    qin_spring_early, chu_early, wu_early, cq_early_small, cq_early_extra)

# 春秋中期: 679-546 BCE
cq_mid_small = ["卫", "陈", "蔡", "曹", "莒", "邾", "许", "随", "徐"]
cq_mid_extra = [("蜀", shu0), ("巴", ba0), ("鲜虞", xianyu), ("义渠", yiqu0)]
cq_mid_items = chunqiu_items(
    zhou_mid, jin_mid, qi_mid, zheng_mid, zhou_mid,
    qin_spring, chu_mid, wu_mid, cq_mid_small, cq_mid_extra)

# 春秋晚期: 545-476 BCE
cq_late_small = ["卫", "陈", "蔡", "曹", "莒", "邾", "许", "随", "徐"]
cq_late_extra = [("蜀", shu0), ("巴", ba0), ("鲜虞", xianyu), ("义渠", yiqu0)]
cq_late_items = chunqiu_items(
    zhou_late, jin_late, qi_late, zheng_late, zhou_late,
    qin_spring, chu_late, wu_late, cq_late_small, cq_late_extra)


def cq_places(items, phase):
    names = [n for n, _, _ in items]
    ov = {}
    if phase == "early":
        ov["晋"] = ("绛", "晋", 111.35, 35.62)
        ov["卫"] = ("朝歌", "卫", 114.20, 35.61)
        ov["秦"] = ("平阳", "秦", 107.30, 34.35)
        ov["吴"] = ("姑苏", "吴", 120.58, 31.30)
    elif phase == "mid":
        ov["卫"] = ("帝丘", "卫", 115.03, 35.76)
        ov["秦"] = ("雍", "秦", 107.40, 34.52)
        ov["吴"] = ("姑苏", "吴", 120.58, 31.30)
    else:
        ov["卫"] = ("帝丘", "卫", 115.03, 35.76)
        ov["秦"] = ("雍", "秦", 107.40, 34.52)
        ov["吴"] = ("姑苏", "吴", 120.58, 31.30)
    return places_for(names, overrides=ov,
                      skip=("徐",) if phase == "mid" else ())

chunqiu_phases = [
    make_phase(-770, -680,
               "前 770 — 前 680 · 春秋初期：平王东迁，王室衰微，郑庄小霸",
               cq_early_items, cq_places(cq_early_items, "early")),
    make_phase(-679, -546,
               "前 679 — 前 546 · 春秋中期：齐桓晋文，楚庄问鼎，弭兵会盟",
               cq_mid_items, cq_places(cq_mid_items, "mid")),
    make_phase(-545, -476,
               "前 545 — 前 476 · 春秋晚期：吴越争雄，公室衰微，田氏专齐",
               cq_late_items, cq_places(cq_late_items, "late")),
]

# ---------------------------------------------------------------------------
# 战国 (first phase 475-404 BCE; later phases are kept from the source)
# ---------------------------------------------------------------------------

zg_early_items = [
    ("秦", qin_wz_early, "main"),
    ("晋", jin_wz, "rival"),
    ("齐", qi0, "rival"),
    ("楚", chu0, "rival"),
    ("燕", yan0, "rival"),
    ("越", yue0, "rival"),
    ("宋", song0, "rival"),
    ("鲁", lu0, "rival"),
    ("郑", zheng0, "rival"),
    ("周", zhou0, "rival"),
    ("卫", SMALL["卫"], "rival"),
    ("蜀", shu0, "rival"),
    ("巴", ba0, "rival"),
    ("中山", zhongshan0, "rival"),
    ("义渠", yiqu0, "rival"),
]
zg_early_names = [n for n, _, _ in zg_early_items]
zg_early_caption = "前 475 — 前 404 · 战国初期：越灭吴，晋室犹存，田氏专齐"

zg_early_phase = make_phase(
    -475, -404, zg_early_caption, zg_early_items,
    places_for(zg_early_names, overrides={
        "秦": ("雍", "秦", 107.40, 34.52),
        "晋": ("绛", "晋", 111.35, 35.62),
        "越": ("会稽", "越", 120.58, 30.00),
        "卫": ("帝丘", "卫", 115.03, 35.76),
        "中山": ("顾", "中山", 115.00, 38.50),
    }, skip=("中山", "义渠", "蜀", "巴")) + [
        pl("灵寿", "中山", 114.20, 38.25), pl("义渠", "义渠", 107.20, 36.50),
        pl("成都", "蜀", 104.07, 30.67), pl("江州", "巴", 106.55, 29.56),
    ])

# Reuse the post-403 phases from the source, but add a per-phase capital list
# so early phases do not anachronistically label Xianyang / Handan / Daliang.
# All phase years in this dataset are negative (BCE), so every interval bound
# must use the same negative coordinate system.  Mixing positive BCE labels
# (384, 351, ...) into these tuples made every phase match the *first* capital
# in each list: Warring States maps therefore kept showing Yong instead of
# Xianyang, Ying instead of Chen/Shouchun, Jinyang instead of Handan, Anyi
# instead of Daliang and Yangdi instead of Xinzheng through 221 BCE.
ZG_CAP_BY_ERA = {
    "秦": [(-9999, -384, "雍", 107.40, 34.52), (-383, -351, "栎阳", 109.30, 34.55), (-350, 9999, "咸阳", 108.71, 34.33)],
    "楚": [(-9999, -278, "郢", 112.18, 30.35), (-277, -242, "陈", 114.88, 33.73), (-241, 9999, "寿春", 116.78, 32.57)],
    "齐": [(-9999, 9999, "临淄", 118.35, 36.82)],
    # Ji fell to Qin in 226 BCE; the rump Yan court withdrew to Liaodong,
    # where the last phases still draw a Yan polity with no Ji inside its
    # borders.  Keep the capital marker on the rump state (Xiangping) rather
    # than three degrees west, inside Qin.
    "燕": [(-9999, -226, "蓟", 116.35, 39.90), (-225, 9999, "襄平", 123.17, 41.27)],
    "赵": [(-9999, -386, "晋阳", 112.55, 37.87), (-385, 9999, "邯郸", 114.49, 36.61)],
    "魏": [(-9999, -361, "安邑", 111.20, 35.10), (-360, 9999, "大梁", 114.35, 34.79)],
    "韩": [(-9999, -375, "阳翟", 113.47, 34.15), (-374, 9999, "新郑", 113.74, 34.40)],
    "郑": [(-9999, 9999, "新郑", 113.74, 34.40)],
    "周": [(-9999, 9999, "洛邑", 112.45, 34.62)],
    "宋": [(-9999, 9999, "商丘", 115.65, 34.42)],
    "鲁": [(-9999, 9999, "曲阜", 116.99, 35.60)],
    "卫": [(-9999, 9999, "帝丘", 115.03, 35.76)],
    "越": [(-9999, 9999, "吴", 120.58, 31.30)],
    "蜀": [(-9999, 9999, "成都", 104.07, 30.67)],
    "巴": [(-9999, 9999, "江州", 106.55, 29.56)],
    "中山": [(-9999, 9999, "灵寿", 114.20, 38.25)],
    "义渠": [(-9999, 9999, "义渠", 107.20, 36.50)],
}


def zg_places_for_phase(phase, names):
    f, u = phase["f"], phase["u"]
    out = []
    order = [n for n in names if n in ZG_CAP_BY_ERA]
    for n in order:
        for lo, hi, label, lon, lat in ZG_CAP_BY_ERA[n]:
            if not (u < lo or f > hi):
                out.append(pl(label, n, lon, lat))
                break
    return out


zg_later = []
for ph in source_phases:
    if ph["f"] == -475:
        continue
    ph = json.loads(json.dumps(ph, ensure_ascii=False))
    names = [f["n"] for f in ph["po"] if f.get("r") != "neighbor"]
    # In the Warring States these are all 诸侯国 (Qin included); reserving the
    # generic “并立政权” label for genuinely concurrent dynasties later on.
    for f in ph["po"]:
        if f.get("r") != "neighbor" and not f.get("k"):
            f["k"] = "诸侯国"
    ph["places"] = zg_places_for_phase(ph, names)
    # The source's first phase (403-375) may still carry its old key label;
    # it is a proper Warring States phase and is kept as-is.
    zg_later.append(ph)

zhanguo_phases = [zg_early_phase] + zg_later


# ---------------------------------------------------------------------------
# output
# ---------------------------------------------------------------------------

def write_period(period_id, phases, extra_comment=""):
    # Basic structural checks before writing.
    for ph in phases:
        if not ph["po"]:
            raise SystemExit("empty phase: %s %s" % (period_id, ph["key"]))
        for f in ph["po"]:
            if not f.get("g"):
                raise SystemExit("missing geometry: %s %s" % (period_id, f["n"]))
            if f.get("r") not in ("main", "rival", "vassal", "protectorate", "neighbor"):
                raise SystemExit("bad role: %s %s" % (period_id, f["n"]))
    data = {"phases": phases}
    js = ("(function(){\n"
          "window.AtlasData=window.AtlasData||{};window.AtlasData.polities=window.AtlasData.polities||{};\n"
          "window.AtlasData.polities[%s]=%s;\n"
          "})();\n") % (json.dumps(period_id), json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    out = ROOT / "data" / "polities" / (period_id + ".js")
    out.write_text(js, encoding="utf-8")
    total = sum(len(p["po"]) for p in phases)
    print("%-8s %2d phase(s), %2d polity features, %.2f MB -> %s" % (
        period_id, len(phases), total, len(js) / 1024 / 1024, out))
    for ph in phases:
        print("   %5d..%5d  %2d states  %s" % (ph["f"], ph["u"], len(ph["po"]), ph["key"]))


write_period("xizhou", xizhou_phases)
write_period("chunqiu", chunqiu_phases)
write_period("zhanguo", zhanguo_phases)
