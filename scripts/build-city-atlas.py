"""Build static NST diagrams from local layers. Pass a raw WorldCover crop.
ESA WorldCover 2021 v200 N06E099, GDAL -srcwin 10908 6360 972 1200,
single byte classes ordered west to east, north to south. CC BY 4.0.
"""
import json, sys, collections, tempfile
from pathlib import Path
root = Path(__file__).resolve().parents[1]/'apps/web/public/geo/nst'
out = root/'atlas'
out.mkdir(exist_ok=True)
def save(name, data):
    s=json.dumps(data, ensure_ascii=False, separators=(',',':'))
    target=out/(name+'.json')
    if target.exists() and target.read_text()==s:
        return
    with tempfile.NamedTemporaryFile(dir=out,mode='w',encoding='utf8',delete=False) as file:
        file.write(s)
    Path(file.name).replace(target)
    print(name,len(s))
def rows(name):
    return json.loads((root/(name+'.geojson')).read_text())['features']
def xy(p):
    return round((p[0]-99.909)*110130),round((8.47-p[1])*110600)
def inside(p):
    x,y=xy(p)
    return 0<=x<=8921 and 0<=y<=11060
def path(line):
    return 'M'+' '.join('%d,%d'%xy(p) for p in line)
def shapes(name):
    for f in rows(name):
        geom=f['geometry']
        lines=geom['coordinates']
        if geom['type']=='LineString': lines=[lines]
        if geom['type']=='MultiPolygon': lines=[r for poly in lines for r in poly]
        for line in lines:
            if any(map(inside,line)): yield path(line)
build=list(shapes('buildings'))+list(shapes('buildings-infill'))
save('figure',build)
roads=[f for f in rows('roads') if any(map(inside,f['geometry']['coordinates']))]
lines=[f['geometry']['coordinates'] for f in roads]
owners=collections.defaultdict(set)
points={}
edges=set()
def vertex(p):
    return points.setdefault(tuple(p),len(points))
for i,line in enumerate(lines):
    for p in line: owners[tuple(p)].add(i)
    if roads[i]['properties']['highway']=='trunk': continue
    for a,b in zip(line,line[1:]):
        if not (inside(a) and inside(b)): continue
        x,y=vertex(a),vertex(b)
        if x!=y: edges.add(tuple(sorted((x,y))))
save('walk',dict(points=list(map(xy,points)),edges=sorted(edges)))
adj=[set.union(*(owners[tuple(p)] for p in line))-{i} for i,line in enumerate(lines)]
def reach(i):
    seen=front={i}
    for _ in range(3):
        front=set().union(*(adj[j] for j in front))-seen
        seen=seen|front
    return len(seen)-1
scores=[reach(i) for i in range(len(lines))]
print('roads',len(lines),'vertices',len(points),'edges',len(edges),'max reach',max(scores),'rings',len(build))
save('syntax',[[path(line),scores[i]] for i,line in enumerate(lines)])
places=[]
for name in ('heritage','transit-stations','civic-pois'):
    for f in rows(name):
        p=f['geometry']['coordinates']
        if not inside(p):continue
        r=f['properties']
        k=r['kind']
        if name=='heritage': group='landmark'
        elif k in ('rail','bus','market'): group='node'
        elif k in ('hospital','school','clinic','pharmacy','kindergarten'):group='service'
        else:continue
        places.append([*xy(p),group,r.get('nameTh') or r.get('name') or k,r.get('nameEn') or r.get('name:en') or k])
save('base',dict(boundary=''.join(shapes('boundary')),water=''.join(shapes('waterways')),
    roads=''.join(map(path,lines)),main=''.join(path(line) for line,r in zip(lines,roads) if r['properties']['highway'] in ('primary','secondary','trunk')),places=places))
raw=Path(sys.argv[1]).read_bytes()
assert len(raw)==972*1200
# Run lengths keep the categorical raster compact without resampling it.
runs=[]
for value in raw:
    if runs and runs[-1]==value:runs[-2]+=1
    else:runs.extend([1,value])
save('green',runs)

# Summaries use raster cell centres, one representative point per footprint
# and exact shared street vertices. Only report complete 500 m squares.
cells=[[0,0,0,0] for _ in range(17*22)]
def cell(x,y):
    return cells[int(y//500)*17+int(x//500)] if 0<=x<8500 and 0<=y<11000 else None
for i,v in enumerate(raw):
    c=cell((i%972+.5)*8920.53/972,(i//972+.5)*11060/1200)
    if c is not None:
        c[0]+=v in (10,20,30)
        c[1]+=1
for name in ['buildings','buildings-infill']:
    for f in rows(name):
        g=f['geometry']
        ring=g['coordinates'][0] if g['type']=='Polygon' else g['coordinates'][0][0]
        ps=list(map(xy,ring[:-1]))
        if not ps: continue
        c=cell(*(sum(axis)/len(ps) for axis in zip(*ps)))
        if c is not None:c[2]+=1
for p,ways in owners.items():
    c=cell(*xy(p))
    if c is not None and len(ways)>1:c[3]+=1
save('cells',[[round(a*100/b),n,j] for a,b,n,j in cells])
