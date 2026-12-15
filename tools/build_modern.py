# -*- coding: utf-8 -*-
import json, sys, os, glob, time, collections
root=sys.argv[1]; sys.path.insert(0, os.path.join(root,'.build','pylib'))
from shapely.geometry import shape, box
from shapely.ops import unary_union

B=os.path.join(root,'.build','modern')
prov_names={'11':'北京市','12':'天津市','13':'河北省','14':'山西省','15':'内蒙古自治区','21':'辽宁省','22':'吉林省','23':'黑龙江省','31':'上海市','32':'江苏省','33':'浙江省','34':'安徽省','35':'福建省','36':'江西省','37':'山东省','41':'河南省','42':'湖北省','43':'湖南省','44':'广东省','45':'广西壮族自治区','46':'海南省','50':'重庆市','51':'四川省','52':'贵州省','53':'云南省','54':'西藏自治区','61':'陕西省','62':'甘肃省','63':'青海省','64':'宁夏回族自治区','65':'新疆维吾尔自治区','71':'台湾省','81':'香港特别行政区','82':'澳门特别行政区'}
# prefecture code -> name from Province files
prefmap={}
for p in glob.glob(os.path.join(B,'Provinces','*.geojson')):
    d=json.load(open(p,encoding='utf-8-sig'))
    for f in d['features']:
        code=f['properties'].get('code'); nm=f['properties'].get('name')
        if code and nm: prefmap[code]=nm
# province outline special files
special_prov={}
for fn,code in [('HongKongSAR.geojson','810000'),('MacauSAR.geojson','820000')]:
    p=os.path.join(B,'Provinces',fn)
    if os.path.exists(p):
        d=json.load(open(p,encoding='utf-8-sig'))
        for f in d['features']:
            special_prov[code]=f

def poly_parts(geom, tol=0.003, min_area=0.000008, max_parts=6):
    if geom is None or geom.is_empty: return []
    g=geom
    if not g.is_valid: g=g.buffer(0)
    g=g.simplify(tol, preserve_topology=True)
    if g.geom_type=='Polygon': parts=[g]
    elif g.geom_type=='MultiPolygon': parts=list(g.geoms)
    elif g.geom_type=='GeometryCollection': parts=[x for x in g.geoms if x.geom_type=='Polygon']
    else: return []
    parts=[p for p in parts if p.area>=min_area]
    if not parts: return []
    parts.sort(key=lambda p:-p.area)
    out=[]
    for p in parts[:max_parts]:
        coords=[[round(x,3),round(y,3)] for x,y in p.exterior.coords]
        clean=[]
        for c in coords:
            if not clean or c!=clean[-1]: clean.append(c)
        if len(clean)>=4: out.append(clean)
    return out

def centroid(geom):
    if geom is None or geom.is_empty: return None
    g=geom
    if g.geom_type=='MultiPolygon': g=max(g.geoms,key=lambda z:z.area)
    p=g.representative_point(); return [round(p.x,3),round(p.y,3)]

# group county features by code to merge any duplicates
raw=collections.defaultdict(list); metas={}
nfiles=0
for p in sorted(glob.glob(os.path.join(B,'County_Level','*.geojson'))):
    d=json.load(open(p,encoding='utf-8-sig')); nfiles+=1
    for f in d['features']:
        pr=f['properties']; code=str(pr.get('code') or ''); nm=(pr.get('name') or '').strip()
        if not nm: continue
        raw[code].append(f['geometry']); metas[code]=nm
print('county files',nfiles,'unique codes',len(raw))
counties=[]; prefs={}; tops={}; dropped=[]
missing_pref=[]
for code,geoms in raw.items():
    nm=metas[code]
    provcode=code[:2]; prefcode=code[:4]+'00'
    prov=prov_names.get(provcode,'')
    pref=prefmap.get(prefcode) or prefmap.get(code[:6]) or ''
    # municipalities: pref name is city name; if same as province, blank out pref
    if pref==prov: pref_show=''
    else: pref_show=pref
    if not pref and code[:2] in ('11','12','31','50'):
        pref_show=''
    if not pref and code[:2] not in ('11','12','31','50'):
        missing_pref.append((code,nm,prefcode))
    try:
        from shapely.geometry import Polygon
        parts_all=[]
        for g in geoms:
            if not g: continue
            gt=g.get('type'); cs=g.get('coordinates') or []
            if gt=='Polygon':
                for ring in cs:
                    try:
                        pg=Polygon(ring)
                        if not pg.is_valid: pg=pg.buffer(0)
                        if not pg.is_empty: parts_all.append(pg)
                    except Exception: pass
            elif gt=='MultiPolygon':
                for poly in cs:
                    for ring in poly:
                        try:
                            pg=Polygon(ring)
                            if not pg.is_valid: pg=pg.buffer(0)
                            if not pg.is_empty: parts_all.append(pg)
                        except Exception: pass
        gg=unary_union(parts_all) if parts_all else None
    except Exception as e:
        gg=shape(geoms[0]); print('union fail',code,e)
    rings=poly_parts(gg, tol=0.003, min_area=0.000008, max_parts=8)
    if gg is None or not rings:
        dropped.append((code,nm,gg.area if gg else -1)); continue
    cen=centroid(shape({'type':'Polygon','coordinates':[rings[0]]}))
    counties.append({'n':nm,'p':pref_show,'top':prov,'code':code,'g':rings,'c':cen,'xy':cen})
    if pref_show:
        k=(prov,pref_show)
        if k not in prefs: prefs[k]={'n':pref_show,'top':prov,'pts':[],'g':None}
        prefs[k]['pts'].append(cen)
    if prov:
        if prov not in tops: tops[prov]={'n':prov,'pts':[],'code':provcode}
        tops[prov]['pts'].append(cen)
print('counties built',len(counties),'dropped',len(dropped),dropped[:20],'prefs',len(prefs),'missing pref names',len(missing_pref), missing_pref[:12])

# Taiwan county-level from twCounty2010
twmap={'台北市':'台北市','新北市':'新北市','桃園縣':'桃园市','台中縣':'台中市','台中市':'台中市','台南縣':'台南市','台南市':'台南市','高雄縣':'高雄市','高雄市':'高雄市','基隆市':'基隆市','新竹縣':'新竹县','新竹市':'新竹市','苗栗縣':'苗栗县','彰化縣':'彰化县','南投縣':'南投县','雲林縣':'云林县','嘉義縣':'嘉义县','嘉義市':'嘉义市','屏東縣':'屏东县','宜蘭縣':'宜兰县','花蓮縣':'花莲县','台東縣':'台东县','澎湖縣':'澎湖县','金門縣':'金门县','連江縣':'连江县'}
twp=os.path.join(B,'twCounty2010.geo.json')
if os.path.exists(twp):
    d=json.load(open(twp,encoding='utf-8-sig')); groups=collections.defaultdict(list)
    for f in d['features']:
        old=f['properties'].get('COUNTYNAME'); new=twmap.get(old)
        if new: groups[new].append(f['geometry'])
    for nm,geoms in groups.items():
        gg=unary_union([shape(g) for g in geoms])
        rings=poly_parts(gg, tol=0.004, min_area=0.0001, max_parts=8)
        if not rings: continue
        cen=centroid(shape({'type':'Polygon','coordinates':[rings[0]]}))
        counties.append({'n':nm,'p':'','top':'台湾省','code':'71','g':rings,'c':cen,'xy':cen,'tw':1})
        k=('台湾省','')
        tops.setdefault('台湾省',{'n':'台湾省','pts':[],'code':'71'}); tops['台湾省']['pts'].append(cen)
    print('Taiwan units added',len(groups))

# Prefecture shape maybe not needed; prefs points only
prefs_out=[]
for k,v in prefs.items():
    pts=v['pts']; c=[round(sum(p[0] for p in pts)/len(pts),3), round(sum(p[1] for p in pts)/len(pts),3)]
    prefs_out.append({'n':v['n'],'top':v['top'],'c':c})
# Top units compute median/largest cluster center for province label
for prov in gl if False else []: pass
top_out=[]
import statistics
for prov,v in tops.items():
    pts=v['pts']; c=[round(statistics.median(p[0] for p in pts),3), round(statistics.median(p[1] for p in pts),3)]
    # better: center of largest province polygon not available; median of county points is okay but can be skewed. Use known cap centers for some.
    top_out.append({'n':prov,'c':c})
# Use curated label anchors for province-level names
anchors={'北京市':[116.4,40.0],'天津市':[117.3,39.2],'河北省':[115.5,38.5],'山西省':[112.4,37.6],'内蒙古自治区':[111.8,43.5],'辽宁省':[122.4,41.3],'吉林省':[126.2,43.7],'黑龙江省':[127.0,47.3],'上海市':[121.4,31.1],'江苏省':[119.8,33.0],'浙江省':[120.3,29.2],'安徽省':[117.2,31.8],'福建省':[118.2,26.0],'江西省':[115.7,27.6],'山东省':[118.2,36.4],'河南省':[113.5,33.8],'湖北省':[112.2,30.9],'湖南省':[111.8,27.7],'广东省':[113.4,23.4],'广西壮族自治区':[108.8,23.8],'海南省':[109.8,19.2],'重庆市':[107.8,30.0],'四川省':[102.8,30.5],'贵州省':[106.8,26.8],'云南省':[101.5,25.0],'西藏自治区':[88.5,31.5],'陕西省':[108.9,35.2],'甘肃省':[103.5,36.8],'青海省':[96.0,35.5],'宁夏回族自治区':[106.2,37.5],'新疆维吾尔自治区':[85.5,41.5],'台湾省':[121.0,23.8],'香港特别行政区':[114.15,22.35],'澳门特别行政区':[113.55,22.18]}
for t in top_out:
    if t['n'] in anchors: t['c']=anchors[t['n']]
# Add HK / Macau special units
for code,nm,anchor in [('810000','香港特别行政区',[114.15,22.35]),('820000','澳门特别行政区',[113.55,22.18])]:
    f=special_prov.get(code)
    if f:
        gg=shape(f['geometry'])
        rings=poly_parts(gg, tol=0.002, min_area=0.00002, max_parts=4)
        if rings:
            cen=anchor
            counties.append({'n':nm,'p':'','top':nm,'code':code,'g':rings,'c':cen,'xy':cen,'sar':1})
            if nm not in [x['n'] for x in top_out]: top_out.append({'n':nm,'c':anchor})

out={'year':'modern','src':'DataV.GeoAtlas / 民政部现行区划（含台湾、香港、澳门）','counties':counties,'prefs':prefs_out,'tops':top_out}
js='(function(){\nwindow.AtlasData=window.AtlasData||{};window.AtlasData.counties=window.AtlasData.counties||{};\nwindow.AtlasData.counties["modern"]='+json.dumps(out,ensure_ascii=False,separators=(',',':'))+';window.AtlasData.countyMeta=window.AtlasData.countyMeta||{};window.AtlasData.countyMeta["modern"]='+json.dumps({'counties':len(counties),'prefs':len(prefs_out)})+';window.AtlasData.modernTops='+json.dumps(top_out,ensure_ascii=False,separators=(',',':'))+';\n})();\n'
open(os.path.join(root,'data','counties','modern.js'),'w',encoding='utf-8').write(js)
print('WROTE modern.js',round(len(js)/1024/1024,2),'MB','counties',len(counties),'prefs',len(prefs_out),'tops',len(top_out))
print('province list', [t['n'] for t in top_out])


