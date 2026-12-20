// Install validated corridor snapshots only. Rail and project snapshots remain untouched.
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
const C=require('../trackside-walk-core.js');
const dir=process.argv[2],root=path.join(__dirname,'..');
const json=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const catalogFile=path.join(root,'walk-data/catalog.json'),catalog=json(catalogFile);
const dekalb=json(path.join(dir,'county-snapshots.json')),atlanta=json(path.join(dir,'atlanta-snapshots.json'));
const clayton=json(path.join(dir,'clayton-snapshots.json'));
const county=[...dekalb,...atlanta,...clayton],osm=json(path.join(dir,'corridor-snapshots.json'));
const items=[],seen=new Set(),files=new Map();
for(const item of [...county,...osm]){
 if(!/^(?:walk|county|atlanta|clayton)-(?:buford|candler|metropolitan|campbellton|cleveland|southlake)-\d\d$/.test(item.id)||item.file!=='walk-data/'+item.id+'.json')throw Error('Unexpected area');
 const raw=fs.readFileSync(path.join(dir,item.file));
 if(crypto.createHash('sha256').update(raw).digest('hex')!==item.sha256)throw Error('Snapshot changed');
 const bundle=JSON.parse(raw),g=C.build(bundle.data);
 item.origins=item.origins.filter(origin=>{
  const hit=C.nearest(g,origin.point,100);
  const key=origin.point.join(',');
  if(seen.has(key)){
   if(hit)throw Error('Conflicting coverage for '+key);
   return false;
  }
  if(!hit&&item.provider&&item.provider!=='osm')throw Error('Missing county connection');
  seen.add(key);
  origin.nearby_proxy_m=hit?.distance??null;
  return true;
 });
 if(!item.origins.length)continue;
 if(!item.provider)item.provider='osm';
 items.push(item);
 files.set(item.file,raw);
}
const stops=jsonStops();
function jsonStops(){return JSON.parse(fs.readFileSync(path.join(root,'trackside-planned-stops.js'),'utf8').split(' = ')[1].trim().replace(/;$/,'' )).flatMap(plan=>plan.stops)}
if(!stops.every(stop=>seen.has([stop.lng,stop.lat].join(','))))throw Error('Uncovered stop area');
const refreshed=/^(?:walk|county|atlanta|clayton)-(?:buford|candler|metropolitan|campbellton|cleveland|southlake)-\d\d$/;
catalog.snapshots=[...catalog.snapshots.filter(x=>!refreshed.test(x.id)),...items];
catalog.listed_origin_count=seen.size;
catalog.license='See individual source terms. OpenStreetMap snapshots use ODbL 1.0.';
catalog.attribution='© OpenStreetMap contributors, DeKalb County GIS, City of Atlanta and Clayton County';
catalog.prepared_at=new Date().toISOString();
catalog.corridor_extract=json(path.join(dir,'source.json'));
for(const [name,list] of [['county_source',dekalb],['atlanta_source',atlanta],['clayton_source',clayton]]){
 if(!list.length)continue;
 const {source_url:url,attribution,license,retrieved_at}=list[0];
 catalog[name]={url,attribution,license,retrieved_at};
}
console.log(items.length+' corridor maps, '+seen.size+' stop points, '+items.flatMap(i=>i.origins).filter(o=>o.nearby_proxy_m!==null).length+' starts');
if(process.argv.includes('--write')){
 for(const [file,raw] of files)fs.writeFileSync(path.join(root,file),raw);
 fs.writeFileSync(catalogFile,JSON.stringify(catalog,null,2)+'\n');
}
