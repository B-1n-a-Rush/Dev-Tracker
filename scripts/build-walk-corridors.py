"""Build grouped pedestrian graph snapshots for published planning stop areas."""
import hashlib
import json
import math
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import osmium

HERE = Path(sys.argv[1]).resolve()
TRACKER = Path(__file__).resolve().parent.parent

SOURCE = HERE / 'georgia.osm.pbf'
PROVENANCE = json.loads((HERE / 'source.json').read_text('utf-8'))
with SOURCE.open('rb') as stream:
    if hashlib.file_digest(stream, 'sha256').hexdigest() != PROVENANCE['sha256']:
        raise ValueError('Check source.json against the downloaded extract')
PLAN_PATH = TRACKER / 'trackside-planned-stops.js'
STOPS = json.loads(PLAN_PATH.read_text('utf-8').split(' = ', 1)[1].strip().removesuffix(';'))
CORRIDORS = {'Buford ART':'buford', 'Candler Road ART':'candler', 'MARTA Rapid Campbellton':'campbellton','MARTA Rapid B-Line (Southlake)':'southlake','Cleveland Ave ART':'cleveland','Metropolitan ART':'metropolitan'}
EDGE_MARGIN_METERS = 1300
GROUP_OFFSET_METERS = 760
LOCAL = len(sys.argv)>2 and sys.argv[2]=='--local'
DEST = Path(sys.argv[4]).resolve() if LOCAL else HERE
OUT = DEST / 'walk-data'
OUT.mkdir(exist_ok=True, parents=True)

with osmium.io.Reader(str(SOURCE)) as reader:
    source_timestamp = reader.header().get('osmosis_replication_timestamp') or None

def distance(a,b):
    return math.hypot((a[0]-b[0])*111195*math.cos(math.radians((a[1]+b[1])/2)), (a[1]-b[1])*111195)

def average(points):
    return [sum(p[k] for p in points)/len(points) for k in range(2)]

def groups(stops):
    group = []
    for stop in stops:
        point = [stop['lng'],stop['lat']]
        trial = [*group,point]
        center = average(trial)
        if group and any(distance(center,p)>GROUP_OFFSET_METERS for p in trial):
            yield group
            group = [point]
        else:
            group = trial
    if group:
        yield group

targets = []
for plan in STOPS:
    corridor = CORRIDORS.get(plan['routeNames'][0])
    if not corridor:
        continue
    for n, points in enumerate(groups(plan['stops']), 1):
        center = average(points)
        radius = math.ceil(max(distance(center,p) for p in points)) + EDGE_MARGIN_METERS
        radius = max(1400,radius)
        bounds = [radius/(111195*math.cos(math.radians(center[1]))),radius/111195]
        stem = f'walk-{corridor}-{n:02}'
        targets.append({
            'id':stem, 'name':plan['routeNames'][0] + ' sidewalk area ' + str(n),
            'center':center,'radius_m':radius,'file':f'walk-data/{stem}.json',
            'origins':[{'point':point} for point in points],
            '_bounds':(center[0]-bounds[0], center[1]-bounds[1], center[0]+bounds[0], center[1]+bounds[1]),
            '_nodes':{},'_ways':[],
        })

# The comparison screen uses sidewalks and crossings only. Its 1,800 m
# search must fit around each stop, including the 20 m boarding-point offset.
if LOCAL:
    network=json.loads(Path(sys.argv[3]).read_text('utf-8'))['data']
    tiles={}
    for stop in network['stops']:
        lon,lat=stop['geometry']['coordinates'][:2]
        if not (-85.3 < lon < -83.5 and 33 < lat < 34.6):
            raise ValueError('Check bus stop coordinates before preparing coverage')
        key=(math.floor(lon*20),math.floor(lat*25))
        tiles.setdefault(key,[]).append((lon,lat))
    targets=[]
    for (x,y),points in sorted(tiles.items()):
        center=[(x+.5)/20,(y+.5)/25]
        radius=math.ceil(max(distance(center,p) for p in points))+1850
        dx,dy=radius/90000,radius/111000
        stem=f'local-{abs(x)}-{y}'
        targets.append(dict(id=stem,name='Local bus sidewalk coverage',center=center,radius_m=radius,
                            file='walk-data/'+stem+'.json',origins=[],local_bus=True,provider='osm',
                            _bounds=(center[0]-dx,center[1]-dy,center[0]+dx,center[1]+dy),_nodes={},_ways=[]))
    if not targets:
        raise ValueError('No stop locations')

def allowed(tags):
    if LOCAL and (tags.get('footway') not in ('sidewalk','crossing') or tags.get('crossing')=='no'):
        return False
    foot = tags.get('foot', '')
    if foot in ('no','private','customers','destination','permit') or tags.get('foot:conditional'):
        return False
    if foot not in ('yes','designated','permissive') and (
        tags.get('access') in ('no','private','customers','destination','permit') or tags.get('access:conditional')
    ):
        return False
    if tags.get('construction') or tags.get('proposed'):
        return False
    highway = tags.get('highway')
    return highway in ('footway','pedestrian','path','steps') or (highway in ('cycleway','bridleway') and foot in ('yes','designated','permissive'))

node_tags = {}
class PedestrianWays(osmium.SimpleHandler):
    def node(self, node):
        if not node.tags or not node.location.valid():
            return
        if (LOCAL or (-84.57 < node.location.lon < -84.15 and 33.42 < node.location.lat < 34.04)) and any(k in node.tags for k in ['barrier', 'foot', 'access', 'foot:conditional', 'access:conditional','highway', 'railway']):
            node_tags[node.id] = dict(node.tags)

    def way(self, way):
        highway = way.tags.get('highway')
        if highway not in ('footway','pedestrian','path','steps','cycleway','bridleway'):
            return
        tags = dict(way.tags)
        if not allowed(tags):
            return
        points = [(node.ref, node.location.lon,node.location.lat) for node in way.nodes if node.location.valid()]
        if len(points)<2 or len(points)!=len(way.nodes):
            return
        lons = [lon for _,lon,_ in points]
        lats = [lat for _,_,lat in points]
        xmin,xmax,ymin,ymax = min(lons),max(lons),min(lats),max(lats)
        matches = [target for target in targets
                   if (lambda box: xmin<=box[2] and xmax>=box[0] and ymin<=box[3] and ymax>=box[1])(target['_bounds'])]
        if not matches:
            return
        saved_way = {'type':'way','id':way.id,'nodes':[ref for ref,_,_ in points],'tags':tags}
        for target in matches:
            target['_ways'].append(saved_way)
            for ref,lon,lat in points:
                target['_nodes'][ref] = {'type':'node','id':ref,'lon':lon,'lat':lat, **({'tags':node_tags[ref]} if ref in node_tags else {})}

print(f"Building {len(targets)} snapshots",flush=True)
started=time.monotonic()
PedestrianWays().apply_file(str(SOURCE),locations=True,idx='flex_mem')
prepared = datetime.now(timezone.utc).isoformat()
for target in targets:
    elements = list(target.pop('_nodes').values()) + target['_ways']
    snapshot = {
        'schema_version':1,'id':target['id'],'center':target['center'],'radius_m':target['radius_m'],
        'retrieved_at':PROVENANCE['retrieved_at'],'prepared_at':prepared,
        'source_url':PROVENANCE['url'],'source_file_sha256':PROVENANCE['sha256'],
        'source_timestamp':source_timestamp,
        'coverage_basis':'Mapped sidewalks and crossings from the Georgia extract. Source node IDs preserved.' if LOCAL else 'Complete mapped pedestrian ways intersecting each analysis envelope. Source node IDs preserved.',
        'data':{'elements':elements,'osm3s':{'timestamp_osm_base':source_timestamp}},
    }
    raw = json.dumps(snapshot,ensure_ascii=False,separators=(',',':')).encode('utf-8')
    if len(elements) > 200_000:
        raise ValueError('Snapshot exceeds the supported graph size: ' + target['id'])
    (DEST / target['file']).write_bytes(raw)
    target['sha256']=hashlib.sha256(raw).hexdigest()
    target['data_status']='available' if target['_ways'] else 'mapping_gap'
    target['source_way_count']=len(target.pop('_ways'))
    target['source_timestamp']=source_timestamp
    target['retrieved_at']=PROVENANCE['retrieved_at']
    target.pop('_bounds')
    print(f"{target['id']}: {len(elements)} elements, {len(raw)} bytes",flush=True)
(DEST/('local-snapshots.json' if LOCAL else 'corridor-snapshots.json')).write_text(json.dumps(targets,indent=2)+'\n','utf-8')
print(f"Prepared in {time.monotonic()-started:.1f} seconds",flush=True)
