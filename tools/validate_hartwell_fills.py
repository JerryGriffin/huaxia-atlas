# -*- coding: utf-8 -*-
"""Offline validation of data/hartwell-fills/.

Checks the generated Hartwell GIS v5 supplement against the CHGIS source:
  * every feature is marked hartwell:1, has a valid Hartwell slice year and
    the Hartwell source label, valid non-empty geometry, b <= e, closed rings;
  * at sample years, within each high-level region, active supplements do not
    overlap active CHGIS prefecture polygons and do not overlap each other
    (same clipping rules as the browser: a child is clipped to its parent
    region of the smallest containing polygon);
  * every supplement anchor lies inside a high-level region of its phase.

Usage: py tools/validate_hartwell_fills.py .
"""
import glob
import json
import math
import os
import sys

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else '.')
from shapely.geometry import Point, Polygon, MultiPolygon
from shapely.ops import unary_union
from shapely.strtree import STRtree
from shapely.validation import make_valid

SAMPLE_BUCKET = {742: 'b9', 760: 'b9', 1080: 'b13', 1200: 'b14', 1391: 'b16'}
SAMPLE_PHASE = {742: ('tang', 's_tang_a5'), 760: ('tang', 's_tang_b0b'),
                1080: ('beisong', 's_beisong_b1'), 1200: ('nansong', 's_nansong_a'),
                1391: ('ming', 's_ming_a0')}
VALID_HY = {741, 1080, 1200, 1391}
TOL = 0.005  # square degrees, same-region intersection area


def geom(g):
    if not g:
        return None
    if g.get('t') == 'Polygon':
        r = Polygon(g['c'][0], g['c'][1:])
    elif g.get('t') == 'MultiPolygon':
        r = MultiPolygon([Polygon(c[0], c[1:]) for c in g['c']])
    else:
        return None
    if not r.is_valid:
        r = make_valid(r)
    return r


def dist(a, b):
    if not a or not b:
        return 1e9
    m = math.radians((a[1] + b[1]) / 2)
    return math.hypot((a[0] - b[0]) * math.cos(m), a[1] - b[1])


def dedupe_polys(lst):
    rank = lambda k: 0 if str(k).startswith('直隶') else (1 if k == '府' else (2 if any(ch in str(k) for ch in '州厅軍军路郡国') else 3))
    order = sorted(enumerate(lst), key=lambda it: (rank(it[1].get('k')), -(it[1]['e'] - it[1]['b']), -it[1]['b'], it[0]))
    kept = []
    for i, p in order:
        if not any(p['n'] == q['n'] and dist(p.get('xy'), q.get('xy')) <= 0.5 for q in kept):
            kept.append(p)
    return kept


def load_fills():
    out, seen = [], set()
    for path in sorted(glob.glob(os.path.join(ROOT, 'data', 'hartwell-fills', 'b*.js'))):
        s = open(path, encoding='utf-8').read()
        marker = 'window.AtlasData.hartwellFills["' + os.path.basename(path)[:-3] + '"]='
        i = s.find(marker)
        if i < 0:
            continue
        arr, _ = json.JSONDecoder().raw_decode(s, i + len(marker))
        out.extend(arr)
    uniq = []
    for f in out:
        key = json.dumps([f.get('n'), f.get('k'), f.get('b'), f.get('e'), f.get('xy'), f.get('g'), f.get('hy')],
                         sort_keys=True, ensure_ascii=False)
        if key not in seen:
            seen.add(key)
            uniq.append(f)
    return out, uniq


def smallest_region(xy, regs):
    if not xy:
        return None
    pt = Point(xy[0], xy[1])
    best = None
    ba = 1e99
    for name, g in regs:
        if g is not None and g.covers(pt) and g.area < ba:
            best = (name, g)
            ba = g.area
    return best


def main():
    inp_path = os.path.join(ROOT, '.build', 'hartwell-input', 'input.json')
    if not os.path.exists(inp_path):
        raise SystemExit('缺少 ' + inp_path)
    inp = json.load(open(inp_path, encoding='utf-8'))
    copies, fills = load_fills()
    errors = []
    if not fills:
        errors.append('没有 Hartwell 补全要素')
    for f in fills:
        if f.get('hartwell') != 1:
            errors.append('非 hartwell 标记: ' + str(f.get('n')))
        if f.get('hy') not in VALID_HY:
            errors.append('无效 hy: ' + str(f.get('n')) + ' ' + str(f.get('hy')))
        if f.get('hsrc') != 'Hartwell GIS v5':
            errors.append('缺少 Hartwell GIS v5 来源标记: ' + str(f.get('n')))
        if f.get('b', 0) > f.get('e', 0):
            errors.append('b>e: ' + str(f.get('n')))
        g = f.get('g')
        if not g or g.get('t') not in ('Polygon', 'MultiPolygon'):
            errors.append('几何类型错误: ' + str(f.get('n')))
            continue
        polys = [g['c']] if g['t'] == 'Polygon' else g['c']
        for poly in polys:
            for ring in poly:
                if len(ring) < 4 or ring[0] != ring[-1]:
                    errors.append('环未闭合/过短: ' + str(f.get('n')))
                    break
        try:
            gm = geom(g)
            if gm is None or gm.is_empty or gm.area <= 0:
                errors.append('空/零面积几何: ' + str(f.get('n')))
            elif not gm.is_valid:
                errors.append('无效几何: ' + str(f.get('n')))
        except Exception as e:
            errors.append('几何异常 ' + str(f.get('n')) + ': ' + str(e)[:80])

    phase_regs = {}
    for ph in inp['phases']:
        regs = []
        for r in ph['rg']:
            try:
                g = geom(r['g'])
                if g is not None:
                    regs.append((r.get('n') or '', g))
            except Exception:
                pass
        phase_regs[(ph['period'], ph['key'])] = regs

    print('unique Hartwell fill features: %d (bucket copies %d)' % (len(fills), len(copies)))
    for y in sorted(SAMPLE_BUCKET):
        bid = SAMPLE_BUCKET[y]
        chunk = inp['chunks'].get(bid)
        if not chunk:
            errors.append('缺少年度输入 ' + bid)
            continue
        period, key = SAMPLE_PHASE[y]
        regs = phase_regs.get((period, key), [])
        act_fills = [f for f in fills if f['b'] <= y <= f['e']]
        real = dedupe_polys([p for p in chunk['prefPolys'] if p['b'] <= y <= p['e']])

        fill_by_region = {}
        anchors_out = 0
        for f in act_fills:
            rr = smallest_region(f['xy'], regs)
            if rr is None:
                anchors_out += 1
                continue
            name, rg = rr
            try:
                fg = geom(f['g']).intersection(rg)
                if not fg.is_empty:
                    fill_by_region.setdefault(name, []).append((f, fg))
            except Exception:
                pass
        real_by_region = {}
        for p in real:
            rr = smallest_region(p.get('xy'), regs)
            if rr is None:
                continue
            name, rg = rr
            try:
                gp = geom(p['g']).intersection(rg)
                if not gp.is_empty:
                    real_by_region.setdefault(name, []).append(gp)
            except Exception:
                pass

        total_fr = 0.0
        total_ff = 0.0
        for name, fg_list in fill_by_region.items():
            rl = real_by_region.get(name, [])
            if rl:
                ru = unary_union(rl)
                for f, g in fg_list:
                    a = g.intersection(ru).area
                    if a > 1e-6:
                        total_fr += a
            # pairwise fill overlap in the same region
            for i in range(len(fg_list)):
                gi = fg_list[i][1]
                for j in range(i + 1, len(fg_list)):
                    a = gi.intersection(fg_list[j][1]).area
                    if a > 1e-6:
                        total_ff += a
        print('  %4d: active fills=%3d  real CHGIS prefPolys=%3d  same-region overlap(fill,CHGIS)=%.6f  overlap(fill,fill)=%.6f  anchors outside regions=%d' % (
            y, len(act_fills), len(real), total_fr, total_ff, anchors_out))
        if total_fr > TOL:
            errors.append('%d 年 Hartwell 补全与 CHGIS 真实府州面同区重叠 %.4f 平方度' % (y, total_fr))
        if total_ff > TOL:
            errors.append('%d 年 Hartwell 补全彼此同区重叠 %.4f 平方度' % (y, total_ff))
        if anchors_out:
            errors.append('%d 年有 %d 个 Hartwell 补全锚点不在对应阶段高级政区内' % (y, anchors_out))
        if act_fills and y in (742, 760) and len(act_fills) < 20:
            errors.append('%d 年 Hartwell 补全数量过少: %d' % (y, len(act_fills)))

    if errors:
        print('FAIL: %d 个问题' % len(errors))
        for e in errors[:20]:
            print('  -', e)
        return 1
    print('OK: Hartwell GIS v5 补全数据通过离线校验')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
