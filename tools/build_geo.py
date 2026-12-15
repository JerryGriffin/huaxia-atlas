# -*- coding: utf-8 -*-
import json,sys,os,time
root=sys.argv[1]; sys.path.insert(0,os.path.join(root,'.build','pylib'))
from shapely.geometry import shape, box
B=os.path.join(root,'.build','ne'); OUT=os.path.join(root,'data')
BBOX=box(20,-20,180,82)

def land():
    d=json.load(open(os.path.join(B,'ne_50m_land.geojson'),encoding='utf-8-sig'))
    parts=[]
    for f in d['features']:
        g=shape(f['geometry']).intersection(BBOX)
        if g.is_empty: continue
        g=g.simplify(0.045,preserve_topology=True)
        gs=[g] if g.geom_type=='Polygon' else ([x for x in g.geoms if x.geom_type=='Polygon'] if g.geom_type=='MultiPolygon' else [])
        for p in gs:
            if p.area<0.006: continue
            ring=[[round(x,2),round(y,2)] for x,y in p.exterior.coords]
            clean=[]
            for c in ring:
                if not clean or c!=clean[-1]: clean.append(c)
            if len(clean)>=4: parts.append(clean)
    parts.sort(key=lambda r:-abs(sum((r[i][0]*r[(i+1)%len(r)][1]-r[(i+1)%len(r)][0]*r[i][1]) for i in range(len(r)-1))))
    print('land parts',len(parts))
    return parts

def lakes():
    p=os.path.join(B,'ne_50m_lakes.geojson')
    if not os.path.exists(p): return []
    d=json.load(open(p,encoding='utf-8-sig')); parts=[]
    for f in d['features']:
        g=shape(f['geometry']).intersection(BBOX)
        if g.is_empty: continue
        g=g.simplify(0.025,preserve_topology=True)
        gs=[g] if g.geom_type=='Polygon' else ([x for x in g.geoms if x.geom_type=='Polygon'] if g.geom_type=='MultiPolygon' else [])
        for q in gs:
            if q.area<0.04: continue
            ring=[[round(x,2),round(y,2)] for x,y in q.exterior.coords]
            parts.append({'n':(f['properties'].get('name') or ''),'r':ring})
    print('lakes',len(parts)); return parts

def rivers():
    p=os.path.join(B,'ne_50m_rivers_lake_centerlines.geojson')
    if not os.path.exists(p): return []
    d=json.load(open(p,encoding='utf-8-sig')); out=[]
    for f in d['features']:
        g=shape(f['geometry']).intersection(BBOX)
        if g.is_empty: continue
        g=g.simplify(0.035,preserve_topology=True)
        lines=[]
        def add(geom):
            if geom.geom_type=='LineString':
                cs=[[round(x,2),round(y,2)] for x,y in geom.coords]
                if len(cs)>=2: lines.append(cs)
            elif geom.geom_type in ('MultiLineString','GeometryCollection'):
                for z in geom.geoms: add(z)
        add(g)
        if lines:
            pr=f['properties']; out.append({'n':(pr.get('name') or ''),'s':pr.get('scalerank') or 0,'l':lines})
    out.sort(key=lambda x:x['s'] if isinstance(x['s'],(int,float)) else 9)
    print('rivers',len(out),'lines',sum(len(x['l']) for x in out)); return out

geo={'land':land(),'lakes':lakes(),'rivers':rivers()}
js='(function(){window.AtlasGeo='+json.dumps(geo,ensure_ascii=False,separators=(',',':'))+';})();\n'
open(os.path.join(OUT,'geo.js'),'w',encoding='utf-8').write(js)
print('wrote geo.js',round(len(js)/1024/1024,2),'MB')
