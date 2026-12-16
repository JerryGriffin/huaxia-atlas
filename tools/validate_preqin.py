#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Validate the hand-built pre-Qin phases and their capital markers.

The Warring States phase list stores capital eras as negative (BCE) years.
Mixing positive BCE labels into those intervals used to keep every phase on
its first capital (Yong, Ying, Jinyang, Anyi, Yangdi) all the way to 221 BCE.
This regression check makes sure that:

* the pre-Qin periods still cover their expected phases;
* every capital listed for a state actually falls inside that state's
  current territory (a 0.05 degree tolerance covers the schematic polygons);
* the era-dependent capitals flip at the right phase (Xianyang, Chen,
  Shouchun, Handan, Daliang, Xinzheng, Xiangping).

Run from the project root:
    py tools/validate_preqin.py .
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
sys.path.insert(0, str(ROOT / ".build" / "pylib"))
from shapely.geometry import Point, shape  # noqa: E402

PERIODS = {
    "xizhou": 2,
    "chunqiu": 3,
    "zhanguo": 18,
}
CAPITAL_TOLERANCE = 0.05  # degrees; 0.05 is well below one label width on the map

# Capital changes that the map must display.  Keys are years and values map a
# state name to its expected capital label.
EXPECTED = [
    (-1000, {"王畿": "镐京", "秦": "西犬丘", "楚": "郢", "晋": "唐"}),
    (-770, {"秦": "平阳"}),
    (-600, {"楚": "郢", "秦": "雍", "晋": "绛", "吴": "姑苏", "越": "会稽"}),
    (-450, {"秦": "雍", "齐": "临淄", "楚": "郢", "燕": "蓟"}),
    (-260, {"秦": "咸阳", "楚": "陈", "赵": "邯郸", "魏": "大梁", "韩": "新郑"}),
    (-240, {"秦": "咸阳", "楚": "寿春"}),
    (-225, {"燕": "襄平"}),
]


def load_period(pid):
    text = (ROOT / "data" / "polities" / (pid + ".js")).read_text(encoding="utf-8")
    m = re.search(r'window\.AtlasData\.polities\["' + pid + r'"\]\s*=\s*(\{.*\});\s*\}\)\(\);', text, re.S)
    if not m:
        raise SystemExit("cannot locate polity data in data/polities/%s.js" % pid)
    return json.loads(m.group(1))


def phase_for(periods, year):
    for pid in ("xizhou", "chunqiu", "zhanguo"):
        for ph in periods[pid]["phases"]:
            if ph["f"] <= year <= ph["u"]:
                return pid, ph
    raise AssertionError("no phase for year %s" % year)


def state_geoms(ph):
    out = {}
    for f in ph.get("po", []):
        if f.get("r") == "neighbor":
            continue
        out[f["n"]] = shape({"type": f["g"]["t"], "coordinates": f["g"]["c"]}).buffer(0)
    return out


def main():
    periods = {pid: load_period(pid) for pid in PERIODS}
    problems = []
    for pid, n in PERIODS.items():
        got = len(periods[pid]["phases"])
        if got != n:
            problems.append("%s: expected %d phases, found %d" % (pid, n, got))

    # Every listed capital of an existing polity must lie on that polity.
    # The royal domain is labelled with its role ("王畿"/"王室") rather than
    # the polity name, so map those role labels back to the phase feature.
    owner_alias = {"王畿": "周王畿", "王室": "周王室"}
    for pid, data in periods.items():
        for ph in data["phases"]:
            geoms = state_geoms(ph)
            for pl in ph.get("places", []):
                owner = owner_alias.get(pl.get("t"), pl.get("t"))
                if owner not in geoms:
                    continue
                dist = geoms[owner].distance(Point(*pl["xy"]))
                if dist > CAPITAL_TOLERANCE:
                    problems.append("%s %d..%d %s capital %s is %.3f deg outside %s" % (
                        pid, ph["f"], ph["u"], pl["n"], owner, dist, owner))

    # Era-dependent capitals: make sure the later phases are not stuck on the
    # earliest (403 BCE) capital.
    for year, exp in EXPECTED:
        pid, ph = phase_for(periods, year)
        have = {pl.get("t"): pl.get("n") for pl in ph.get("places", [])}
        for state, label in exp.items():
            if have.get(state) != label:
                problems.append("year %d: expected %s capital %s, got %s" % (
                    year, state, label, have.get(state, "(none)")))

    if problems:
        print("PRE-QIN VALIDATION FAILED")
        for line in problems:
            print(" -", line)
        return 1
    total = sum(len(data["phases"]) for data in periods.values())
    print("PRE-QIN VALIDATION OK: %d phases; %d capital-year expectations; all capitals lie within %.2f deg of their states" % (
        total, len(EXPECTED), CAPITAL_TOLERANCE))
    return 0


if __name__ == "__main__":
    sys.exit(main())
