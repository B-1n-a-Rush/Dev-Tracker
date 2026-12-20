// Convert each agency's existing sidewalk inventory to an independent walking graph.
// Retain original endpoints and IDs. Never join by distance or insert crossings.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const C=require('../trackside-walk-core.js');
const dir=path.resolve(process.argv[2]);
const providers=[
 {provider:'dekalb',prefix:'county',routes:/^walk-(buford|candler)/,label:'DeKalb public sidewalk lines',
  valid:f=>f.PlanimetricType==='Public Sidewalk',
  source_url:'https://www.arcgis.com/home/item.html?id=2bb7001523734166962db77d5da37347',license:'CC BY 4.0',license_url:'https://creativecommons.org/licenses/by/4.0/',attribution:'DeKalb County GIS · Sidewalk Line Network · public sidewalks, simplified for routing'},
 {provider:'atlanta',prefix:'atlanta',routes:/^walk-(campbellton|cleveland)/,label:'Atlanta sidewalk lines',
  valid:f=>['Boulevard','Mono'].includes(f.SidewalkType),
  source_url:'https://www.arcgis.com/home/item.html?id=1a196d7e40274adaac0e3ba74fc0d6a8',license:'See City of Atlanta source terms',attribution:'City of Atlanta · Sidewalks Inventory 2021 · surveyed sidewalk lines simplified for routing'},
 {provider:'clayton',prefix:'clayton',routes:/^walk-southlake/,label:'Clayton County sidewalk lines',
  valid:f=>Number.isInteger(f.OBJECTID),
  source_url:'https://www.arcgis.com/home/item.html?id=e0f7328312e942c187bcfa4630376808',license:'See Clayton County source terms',attribution:'Clayton County Transportation and Development · SidewalksTND · 2022 sidewalk inventory simplified for routing'}
];
for(const {provider,prefix,routes,label,valid,...details} of providers){
const input=require(path.join(dir,provider+'-full.json'));
const areas=require(path.join(dir,'corridor-snapshots.json'));
const sets=areas.filter(area=>routes.test(area.id));
const output=[];
function simplify(points){
 const keep=new Set([0,points.length-1]),stack=[[0,points.length-1]];
 while(stack.length){
  const [a,b]=stack.pop();
  let max=.12,idx;
  for(let i=a+1;i<b;i++){
   const d=C.project(points[i],points[a],points[b]).distance;
   if(d>max){max=d;idx=i;}
  }
  if(idx!==undefined){keep.add(idx);stack.push([a,idx],[idx,b]);}
 }
 return [...keep].sort((a,b)=>a-b).map(i=>points[i]);
}
const ways=input.features.flatMap(f=>{
 if(!valid(f.properties))throw Error('Unknown county feature type');
 const lines=f.geometry.type==='LineString'?[f.geometry.coordinates]:f.geometry.coordinates;
 return lines.map((line,part)=>({id:f.properties.OBJECTID,part,points:simplify(line)}));
});
for(const target of sets){
 const osm=C.build(require(path.join(dir,target.file)).data);
 const origins=target.origins.filter(o=>!C.nearest(osm,o.point,100));
 if(!origins.length)continue;
 const id=target.id.replace('walk-',prefix+'-'),file='walk-data/'+id+'.json';
 const nodes=new Map,paths=[];
 function node([lon,lat],endpoint){
  const key=endpoint?JSON.stringify([lon,lat]):nodes.size;
  if(!nodes.has(key))nodes.set(key,{type:'node',id:nodes.size+1,lon,lat});
  return nodes.get(key).id;
 }
 for(const line of ways){
  if(!line.points.some(p=>origins.some(o=>C.distance(o.point,p)<1320)))continue;
  const ids=line.points.map((p,i)=>node(p,!i||i===line.points.length-1));
  if(ids.length<2)continue;
  paths.push({type:'way',id:paths.length+1,nodes:ids,tags:{highway:'footway',footway:'sidewalk',county_id:line.id,part:line.part}});
 }
 const elements=[...nodes.values(),...paths];
 if(!paths.length)continue;
 if(elements.length>200000)throw Error('Invalid area '+id);
 const data={elements},graph=C.build(data);
 const covered=[];
 for(const o of origins){
  const hit=C.nearest(graph,o.point,100);
  if(!hit){console.log(id,'No match',o.point);continue;}
  const res=C.reach(graph,{point:hit.point,edge_id:hit.edge.id,manual:true},720);
  console.log(id,o.point,Math.round(hit.distance),'m away',res.segments.length,'segments',Math.round(Math.max(...res.dist.values())),'m max');
  if(res.segments.length)covered.push({...o,nearby_proxy_m:hit.distance});
 }
 if(!covered.length)continue;
 const metadata={id,file,center:target.center,radius_m:target.radius_m,retrieved_at:input.retrieved_at,provider,...details,source_layer:input.source};
 const bytes=JSON.stringify({schema_version:1,...metadata,data});
 fs.writeFileSync(path.join(dir,file),bytes);
 output.push({...metadata,name:label+' · '+target.name,origins:covered,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),source_way_count:paths.length,data_status:'available'});
}
fs.writeFileSync(path.join(dir,prefix+'-snapshots.json'),JSON.stringify(output,null,2));
}
