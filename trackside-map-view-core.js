/* Portable public map settings only. No records, notes, credentials or storage snapshots. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.TracksideMapViewCore=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';const parameter='view',maxLength=12000,maxPayloadBytes=8500,compressedPrefix='z1.';
function object(v){if(!v||typeof v!=='object'||Array.isArray(v))throw Error('This map view is invalid.');return v;}
function text(v,max=120,fallback=''){if(v===undefined)return fallback;if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f]/.test(v))throw Error('A map-view value is invalid or too long.');return v;}
function choice(v,values,fallback){const s=v===undefined?fallback:v;if(!values.includes(s))throw Error('This map view contains an unsupported option.');return s;}
function bool(v,fallback=false){if(v===undefined)return fallback;if(typeof v!=='boolean')throw Error('A map-view switch is invalid.');return v;}
function number(v,min,max){if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error('A map-view location or distance is invalid.');return v;}
function point(v){if(!Array.isArray(v)||v.length!==2)throw Error('A map-view point is invalid.');return[number(v[0],-85,85),number(v[1],-180,180)];}
function ref(value){const v=object(value),id=text(v.id,40),name=text(v.name,120);if(!id&&!name)throw Error('A route reference is missing.');if(id&&!/^\d+$/.test(id))throw Error('A route ID is invalid.');return id?{id,name}:{name};}
function refKey(r){return r.id?'id:'+r.id:'name:'+r.name;}
function study(value){if(value==null)return null;const v=object(value);if(v.type==='buffer')return{type:'buffer',center:point(v.center),radiusMeters:number(v.radiusMeters,160.9344,16093.44)};if(v.type!=='polygon'||!Array.isArray(v.points)||v.points.length<3||v.points.length>120)throw Error('Share a study polygon with 3–120 points.');return{type:'polygon',points:v.points.map(p=>{const q=object(p);const a=point([q.lat,q.lng]);return{lat:a[0],lng:a[1]};})};}
function place(value){
 const v=object(value);
 const title=text(v.title,300).trim();
 if(!title)throw Error('The shared map location has no name.');
 const out={title,center:point(v.center)};
 if(v.parcel!=null){
  const p=object(v.parcel);
  const sourceId=choice(p.sourceId,['fulton','dekalb','clayton']);
  const parcelId=text(p.parcelId,100).trim();
  if(!parcelId||!Number.isSafeInteger(p.objectId)||p.objectId<0)throw Error('The shared map parcel reference is invalid.');
  out.parcel={sourceId,objectId:p.objectId,parcelId};
 }
 if(v.nearby!=null){
  const n=object(v.nearby);
  out.nearby={radiusMeters:choice(n.radiusMeters,[160.9344,402.336,804.672,1609.344]),includeCompleted:bool(n.includeCompleted),includeLongRange:bool(n.includeLongRange)};
 }
 return out;
}
function statusFilter(value){
 const stages=['Planning','Construction','Complete','Postponed','Canceled'];
 const selected=value===undefined||value==='all'?[]:text(value,32).split(',');
 if(selected.some(stage=>!stages.includes(stage)))throw Error('This map view contains an unsupported option.');
 return stages.filter(stage=>selected.includes(stage)).join(',')||'all';
}
function normalize(value){const v=object(value);if(v.v!==1)throw Error('This map link uses an unsupported version.');const f=object(v.filters||{}),l=object(v.layers||{}),b=object(v.bus||{}),s=object(v.sr2t||{});if(!Array.isArray(v.map)||v.map.length!==3)throw Error('The map position is missing.');const routes=l.routes||[];if(!Array.isArray(routes)||routes.length>80)throw Error('This map view contains too many routes.');const seen=new Set(),visible=routes.map(ref).filter(r=>{const k=refKey(r);if(seen.has(k))return false;seen.add(k);return true;});
 const out={v:1,map:[...point(v.map.slice(0,2)),number(v.map[2],0,20)],workspace:choice(v.workspace,['explore','layers','analyze','coordinate'],'explore'),cluster:bool(v.cluster,true),filters:{q:text(f.q,160),status:statusFilter(f.status),station:text(f.station,80,'all'),type:text(f.type,80,'all'),corridor:f.corridor==null?null:{kind:choice(f.corridor.kind,['rail','rapid','service'],'rapid'),route:ref(f.corridor.route)},radius:choice(f.radius,['0.25','0.5','1'],'0.5'),units:choice(f.units,['all','1-99','100-249','250-499','500-999','1000-plus','unknown'],'all'),verified:choice(f.verified,['all','30','90','365','older','unknown'],'all'),county:choice(f.county,['all','Fulton County','DeKalb County','Clayton County','Unknown'],'all'),city:typeof f.city==='string'&&/^(13\d{5}|unincorporated)$/.test(f.city)?f.city:'all',news:choice(f.news,['all','30','90'],'all'),recent:bool(f.recent),dri:bool(f.dri)},layers:{projects:bool(l.projects,true),boundaries:bool(l.boundaries,true),cities:bool(l.cities),parcels:bool(l.parcels),rail:bool(l.rail,true),stations:bool(l.stations,true),infrastructure:bool(l.infrastructure),bus:bool(l.bus),stops:bool(l.stops),sr2t:bool(l.sr2t),routes:visible},bus:{search:text(b.search,120),network:text(b.network,80)},sr2t:{search:text(s.search,120),status:choice(s.status,['','Planning','Construction','Complete','Unknown'],''),jurisdiction:text(s.jurisdiction,80)},study:study(v.study),selection:null};
 const mapRouteId=text(b.routeId,160).trim();
 if(mapRouteId){
  out.bus.routeId=mapRouteId;
  out.bus.search='';
 }
 const localBusRoute=text(f.localBusRoute,160),secondLocalBusRoute=text(f.secondLocalBusRoute,160);
 if(localBusRoute)out.filters.localBusRoute=localBusRoute;
 if(secondLocalBusRoute){
  if(!localBusRoute||localBusRoute===secondLocalBusRoute||out.filters.corridor)throw Error('Choose two distinct local bus routes, or a local bus route and a corridor.');
  out.filters.secondLocalBusRoute=secondLocalBusRoute;
 }
 if(localBusRoute&&(out.filters.corridor||secondLocalBusRoute))out.filters.routeMatchMode=choice(f.routeMatchMode,['either','both'],secondLocalBusRoute?'either':'both');
 if(bool(f.routeContext)&&(localBusRoute||out.filters.corridor))out.filters.routeContext=true;
 const cityFocus=text(f.cityFocus,14);
 if(cityFocus){
  if(!/^(13\d{5}|unincorporated)$/.test(cityFocus)||out.filters.city!=='all')throw Error('Choose one city view or city filter.');
  out.filters.cityFocus=cityFocus;
 }
 const stationFocus=text(f.stationFocus,80);
 if(stationFocus)out.filters.stationFocus=stationFocus;
 const reach=text(f.reach,12);
 if(reach){
  if(!/^\d+$/.test(reach))throw Error('The selected Reach zone is invalid.');
  out.filters.reach=reach;
  out.filters.reachContext=bool(f.reachContext,true);
 }
 if(out.study&&bool(f.studyContext))out.filters.studyContext=true;
 const i=object(v.infrastructure||{});
 const q=text(i.search,160),dates=choice(i.dates,['','missing','start','finish','both','both-known','start-only','finish-only','invalid','manual','changed','current','under-construction','estimated-current','permit-current','permit-upcoming','starts-next-90','upcoming','timing-unknown','timing-review','overdue','completion-conflict','schedule-conflict','inactive','completed'],'');
 // Only public controls belong in the link. Revalidate them against the
 // receiver's inventory after it loads, including the dynamic municipalities.
 const infra={};
 for(const key of ['program','municipality','category','jurisdiction']){
  const value=text(i[key],160);
  if(value)infra[key]=value;
 }
 for(const key of ['start','finish']){
  const value=text(i[key],10);
  if(!value)continue;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||
     new Date(value).toISOString().slice(0,10)!==value)throw Error('Invalid comparison date.');
  infra[key]=value;
 }
 if(i.alignment){
  const a=object(i.alignment);
  infra.alignment={kind:choice(a.kind,['rail','rapid'],'rapid'),route:ref(a.route)};
 }
 const distance=choice(i.distance,['30.48','76.2','152.4','402.336','804.672'],'76.2');
 if(distance!=='76.2')infra.distance=distance;
 for(const key of ['includeComplete','includeLongRange','includePossible','overlapOnly','panel']){
  if(bool(i[key]))infra[key]=true;
 }
 if(!bool(i.permits,true))infra.permits=false;
 if(q||dates||Object.keys(infra).length)out.infrastructure={search:q,dates,...infra};
 if((out.filters.station!=='all'&&(stationFocus||out.filters.corridor))||(stationFocus&&out.filters.corridor))throw Error('Choose a station or corridor, rather than conflicting geographic filters.');
 if(v.selection){const q=object(v.selection),type=choice(q.type,['project','station','route','sr2t','infrastructure','study','local-bus','bus-stop','reach'],'project');out.selection=type==='route'?{type,kind:choice(q.kind,['rail','rapid','service'],'rapid'),route:ref(q.route)}:type==='study'?{type}:type==='bus-stop'?{type,id:text(q.id,160),routeId:text(q.routeId,160)}:{type,id:text(q.id,200)};if(type!=='route'&&type!=='study'&&!out.selection.id)throw Error('The selected item is missing.');}
 if(out.selection?.type==='bus-stop'&&(!out.selection.id.trim()||!out.selection.routeId.trim()))throw Error('The bus stop and served route are required.');
 if(out.selection?.type==='local-bus'&&out.selection.id!==out.filters.localBusRoute)throw Error('The bus route for this overview is missing.');
 if(out.selection?.type==='reach'&&out.selection.id!==reach)throw Error('The selected Reach zone is missing.');
 if(out.selection?.type==='study'&&!out.study)throw Error('The selected study area is missing.');
 if(v.place!=null)out.place=place(v.place);
 if(out.layers.stops)out.layers.bus=true;
 return out;
}
const defaultView=normalize({v:1,map:[0,0,0]});

function compactView(state){
 const {filters,layers,bus,sr2t,...view}=state;
 if(view.workspace===defaultView.workspace)delete view.workspace;
 if(view.cluster===defaultView.cluster)delete view.cluster;
 if(view.study===null)delete view.study;
 if(view.selection===null)delete view.selection;
 for(const [key,section] of Object.entries({filters,layers,bus,sr2t})){
  const changes=Object.entries(section).filter(([name,value])=>
   value!==defaultView[key][name]&&(name!=='routes'||value.length>0));
  if(changes.length)view[key]=Object.fromEntries(changes);
 }
 return view;
}

function serialize(view){
 const bytes=new TextEncoder().encode(JSON.stringify(view));
 if(bytes.length>maxPayloadBytes)throw Error('This view is too large for a portable link. Use fewer study-area points.');
 return bytes;
}
function encodeBytes(bytes){
 let binary='';
 for(const byte of bytes)binary+=String.fromCharCode(byte);
 return btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
function decodeBytes(value){
 if(!value||value.length>maxLength||!/^[A-Za-z0-9_-]+$/.test(value))throw Error('This shared map link is invalid or too large.');
 try{return Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));}
 catch{throw Error('This shared map link could not be read.');}
}
function deserialize(bytes){
 let view;
 try{view=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
 catch{throw Error('This shared map link could not be read.');}
 return normalize(view);
}
function encode(value){return encodeBytes(serialize(normalize(value)));}
function decode(value){
 if(typeof value!=='string')throw Error('This shared map link is invalid.');
 return deserialize(decodeBytes(value));
}

async function decompress(value){
 const bytes=decodeBytes(value);
 if(typeof DecompressionStream!=='function')throw Error('This browser cannot open compressed map links.');
 const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
 const unpacked=new Uint8Array(maxPayloadBytes);
 let length=0;
 try{
  for(;;){
   const chunk=await reader.read();
   if(chunk.done)break;
   if(length+chunk.value.length>unpacked.length)throw Error('This shared map link is too large.');
   unpacked.set(chunk.value,length);
   length+=chunk.value.length;
  }
 }catch(error){
  void reader.cancel().catch(()=>{});
  if(error.message==='This shared map link is too large.')throw error;
  throw Error('This shared map link could not be read.');
 }
 return deserialize(unpacked.subarray(0,length));
}
async function buildUrl(base,value){
 const u=new URL(base);
 if(!['http:','https:','file:'].includes(u.protocol))throw Error('Unsupported tracker address.');
 u.search='';
 u.hash='';
 let encoded;
 if(typeof CompressionStream==='function'&&typeof DecompressionStream==='function'){
  const bytes=serialize(compactView(normalize(value)));
  const stream=new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  encoded=compressedPrefix+encodeBytes(new Uint8Array(await new Response(stream).arrayBuffer()));
 }else encoded=encode(value);
 u.searchParams.set(parameter,encoded);
 return u.href;
}
async function readUrl(value){
 const values=new URL(value).searchParams.getAll(parameter);
 if(!values.length)return null;
 if(values.length!==1)throw Error('This link contains conflicting map views.');
 const [encoded]=values;
 if(encoded.length>maxLength)throw Error('This shared map link is too large.');
 return encoded.startsWith(compressedPrefix)?decompress(encoded.slice(compressedPrefix.length)):decode(encoded);
}
return Object.freeze({normalize,encode,decode,buildUrl,readUrl,refKey,parameter,maxLength});
});
