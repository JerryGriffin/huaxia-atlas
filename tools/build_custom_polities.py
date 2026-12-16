# -*- coding: utf-8 -*-
"""
Build custom polity snapshots for:
  - Western Zhou (world_bc1000)
  - Spring and Autumn (world_bc500)
  - Early Warring States (world_bc500; legacy fallback, later replaced by
    tools/build_preqin_polities.py)
  - Contemporary China's neighbourhood (world_2010)

Inputs (not bundled): .build/hbm/world_bc1000.geojson, world_bc500.geojson, world_2010.geojson
Requires: shapely + numpy in .build/pylib (or on PYTHONPATH)
Output: .build/out/custom_polities.json
"""
import json
import os
import sys

root = sys.argv[1]
sys.path.insert(0, os.path.join(root, '.build', 'pylib'))
from shapely.geometry import shape, box, Polygon
from shapely.ops import unary_union

B = os.path.join(root, '.build')
CLIP = box(25, -18, 175, 78)


def load_hbm(year):
    return json.load(open(os.path.join(B, 'hbm', 'world_%s.geojson' % year), encoding='utf-8-sig'))['features']


def geom_of(g, simplify=0.06, clip=CLIP, area_min=0.03):
    g = g.intersection(clip)
    if g.is_empty:
        return None
    g = g.simplify(simplify, preserve_topology=True)
    try:
        g = g.buffer(0)
    except Exception:
        pass
    if g.is_empty:
        return None
    if g.geom_type == 'Polygon':
        polys = [g]
    elif g.geom_type == 'MultiPolygon':
        polys = [p for p in g.geoms if p.area >= area_min]
    elif g.geom_type == 'GeometryCollection':
        polys = [p for p in g.geoms if p.geom_type == 'Polygon' and p.area >= area_min]
    else:
        return None
    if not polys:
        return None
    parts = []
    for p in polys:
        ring = [[round(x, 3), round(y, 3)] for x, y in p.exterior.coords]
        parts.append([ring])
    return {'t': 'Polygon' if len(parts) == 1 else 'MultiPolygon',
            'c': parts[0] if len(parts) == 1 else parts}


def center_of(g):
    if g.is_empty:
        return None
    if g.geom_type == 'MultiPolygon':
        g = max(g.geoms, key=lambda z: z.area)
    p = g.representative_point()
    return [round(p.x, 2), round(p.y, 2)]


def make_fc(features):
    return {'polities': features, 'regions': []}


def build_early(year, prefix, neighbor_map):
    feats = load_hbm(year)
    out = []
    for f in feats:
        nm = f['properties'].get('NAME') or ''
        if not nm:
            continue
        g = shape(f['geometry'])
        if g.is_empty:
            continue
        if nm in prefix:
            title, role, tint = prefix[nm]
            gg = geom_of(g, 0.045)
            if gg:
                out.append({'n': title, 'r': role, 't': tint, 'a': center_of(g), 'g': gg})
        elif nm in neighbor_map:
            gg = geom_of(g, 0.09, area_min=0.08)
            if gg:
                out.append({'n': neighbor_map[nm], 'r': 'neighbor', 't': None, 'a': center_of(g), 'g': gg})
    return make_fc(out)


def merge_main(fc, title):
    parts, anchor, base = [], None, None
    for p in fc['polities']:
        if p['n'] == title and p['r'] == 'main':
            g = p['g']
            parts += [g['c']] if g['t'] == 'Polygon' else g['c']
            if anchor is None:
                anchor, base = p.get('a'), p
    if parts and base:
        base['g'] = {'t': 'MultiPolygon', 'c': parts}
        base['a'] = anchor or base.get('a')
        fc['polities'] = [base] + [p for p in fc['polities'] if not (p['n'] == title and p['r'] == 'main')]
    return fc


early_neighbors = {
    'Late Jomon culture': '绳文日本', 'Yayoi': '弥生日本', 'Ainu': '阿伊努',
    'Proto-Altaic pastoralists': '北亚游牧诸部', 'Paleo-Siberian hunter-gatherers': '北亚猎牧诸部',
    'Austronesians': '南岛诸族', 'Burmese': '滇缅诸部', 'Austro-Asiatic rice cultures': '百越先民',
    'Tibetans': '羌戎诸部', 'Paleo-Koreans': '古朝鲜诸部', 'Karasuk culture': '卡拉苏克文化',
    'Arctic marine mammal hunters': '北极猎民', 'Wu': '吴越诸部', 'Zhoa': '东土诸部',
}

res = {}

# Western Zhou: combine the Sinic (华夏) and Zhoa (周) polygons into one main feature.
res['xizhou'] = build_early('bc1000', {
    'Sinic': ('西周', 'main', '#9a6335'),
    'Zhoa': ('西周', 'main', '#9a6335'),
    'Wu': ('吴越诸部', 'neighbor', None),
    'Tibetans': ('羌戎诸部', 'neighbor', None),
    'Paleo-Koreans': ('古朝鲜诸部', 'neighbor', None),
}, early_neighbors)
merge_main(res['xizhou'], '西周')

# Spring and Autumn
res['chunqiu'] = build_early('bc500', {'Zhou states': ('东周王室', 'main', '#8b6a3e')}, early_neighbors)
# Early Warring States (-475..-404); a legacy single-polygon fallback.
# tools/build_preqin_polities.py replaces it with per-state territory phases.
res['zhanguo_pre'] = build_early('bc500', {'Zhou states': ('战国初期 · 诸侯', 'main', '#8b6a3e')}, early_neighbors)

# Contemporary neighbourhood (world_2010)
cn_names = {
    'Japan': '日本', "Korea, Democratic People's Republic of": '朝鲜', 'Korea, Republic of': '韩国',
    'Mongolia': '蒙古', 'Vietnam': '越南', 'Laos': '老挝', 'Cambodia': '柬埔寨', 'Thailand': '泰国',
    'Burma': '缅甸', 'India': '印度', 'Nepal': '尼泊尔', 'Bhutan': '不丹', 'Bangladesh': '孟加拉国',
    'Pakistan': '巴基斯坦', 'Afghanistan': '阿富汗', 'Kazakhstan': '哈萨克斯坦',
    'Kyrgyzstan': '吉尔吉斯斯坦', 'Tajikistan': '塔吉克斯坦', 'Uzbekistan': '乌兹别克斯坦',
    'Turkmenistan': '土库曼斯坦', 'Iran': '伊朗', 'Iraq': '伊拉克', 'Turkey': '土耳其',
    'Syria': '叙利亚', 'Saudi Arabia': '沙特阿拉伯', 'Oman': '阿曼', 'Yemen': '也门',
    'United Arab Emirates': '阿联酋', 'Qatar': '卡塔尔', 'Kuwait': '科威特', 'Sri Lanka': '斯里兰卡',
    'Philippines': '菲律宾', 'Malaysia': '马来西亚', 'Indonesia': '印度尼西亚', 'Brunei': '文莱',
    'Russia': '俄罗斯', 'Australia': '澳大利亚', 'Papua New Guinea': '巴布亚新几内亚',
    'Egypt': '埃及', 'Sudan': '苏丹', 'Ethiopia': '埃塞俄比亚', 'Somalia': '索马里',
    'Kenya': '肯尼亚', 'Tanzania, United Republic of': '坦桑尼亚', 'Ukraine': '乌克兰',
    'Georgia': '格鲁吉亚', 'Armenia': '亚美尼亚', 'Azerbaijan': '阿塞拜疆', 'Israel': '以色列',
    'Jordan': '约旦', 'Lebanon': '黎巴嫩', 'Cyprus': '塞浦路斯',
}
fixed_anchor = {
    '日本': [138.4, 36.6], '朝鲜': [127.0, 40.0], '韩国': [127.8, 36.4], '蒙古': [103.0, 46.6],
    '越南': [105.8, 21.3], '老挝': [103.6, 18.6], '柬埔寨': [104.9, 12.8], '泰国': [101.2, 15.6],
    '缅甸': [96.0, 21.2], '印度': [79.0, 22.5], '尼泊尔': [84.0, 28.3], '不丹': [90.4, 27.5],
    '孟加拉国': [90.3, 23.8], '巴基斯坦': [69.5, 30.0], '阿富汗': [66.0, 34.0],
    '哈萨克斯坦': [67.0, 48.0], '吉尔吉斯斯坦': [74.5, 41.5], '塔吉克斯坦': [71.0, 38.8],
    '乌兹别克斯坦': [63.5, 42.0], '土库曼斯坦': [59.5, 39.0], '伊朗': [54.0, 32.2],
    '伊拉克': [44.0, 33.0], '土耳其': [35.0, 39.0], '沙特阿拉伯': [45.0, 24.0],
    '阿曼': [56.5, 21.0], '也门': [47.0, 15.5], '阿联酋': [54.2, 24.0],
    '斯里兰卡': [80.7, 7.8], '菲律宾': [122.0, 12.5], '马来西亚': [102.2, 4.2],
    '印度尼西亚': [118.0, -2.5], '文莱': [114.6, 4.6], '俄罗斯': [100.0, 61.0],
    '乌克兰': [31.0, 49.0], '埃及': [30.0, 26.0], '澳大利亚': [134.0, -25.0],
}
prc = []
for f in load_hbm(2010):
    nm = f['properties'].get('NAME') or ''
    g = shape(f['geometry'])
    if nm == 'China':
        gg = geom_of(g, 0.03)
        if gg:
            prc.append({'n': '中华人民共和国', 'r': 'main', 't': '#c13b2e', 'a': [104.0, 35.0], 'g': gg})
    elif nm in cn_names:
        gg = geom_of(g, 0.05, area_min=0.05)
        if gg:
            title = cn_names[nm]
            prc.append({'n': title, 'r': 'neighbor', 't': None,
                        'a': fixed_anchor.get(title) or center_of(g), 'g': gg})
res['prc'] = make_fc(prc)

out_path = os.path.join(B, 'out', 'custom_polities.json')
os.makedirs(os.path.dirname(out_path), exist_ok=True)
json.dump(res, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False)
for k, v in res.items():
    print(k, 'polities', len(v['polities']))
print('wrote', out_path, os.path.getsize(out_path))
