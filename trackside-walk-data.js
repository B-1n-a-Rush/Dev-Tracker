/* Lazy saved pedestrian networks. Station changes never depend on a public routing API. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TracksideWalkData=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const county='https://services2.arcgis.com/IxVN2oUE9EYLSnPE/arcgis/rest/services/Sidewalk_Line/FeatureServer/83';
// Comparison tiles retain source IDs, coordinates, access rules and way
// order. Expand only the tile requested for this project/stop pair.
function unpack(bundle){
 if(bundle.encoding!=='sidewalks-1')return bundle;
 const {nodes,ways,...meta}=bundle;
 return {...meta,data:{elements:[
  ...nodes.map(([id,lon,lat,tags])=>({type:'node',id,lon,lat,tags})),
  ...ways.map(([id,nodes,crossing,tags])=>({type:'way',id,nodes,tags:{...tags,highway:'footway',footway:crossing?'crossing':'sidewalk'}}))
 ]}};
}
function create({fetcher=globalThis.fetch,core=globalThis.TracksideWalkCore,now=()=>Date.now()}={}){
 const cache=new Map(),inventoryCache=new Map(),inflight=new Map();let catalog=null,catalogPending=null;
 async function json(url,{refresh=false}={}){const response=await fetcher(url,{signal:AbortSignal.timeout(25000),...(refresh?{cache:'reload'}:{})});if(!response.ok)throw Error('Source returned HTTP '+response.status);const data=await response.json();if(data.error||data.remark)throw Error(data.error?.message||data.remark);return data;}
 function put(map,key,value,limit){map.delete(key);map.set(key,value);while(map.size>limit)map.delete(map.keys().next().value);return value;}
 async function list(refresh=false){if(catalog&&!refresh)return catalog;if(catalogPending)return catalogPending;catalogPending=json('./walk-data/catalog.json?v=20261227-local-sidewalks',{refresh}).then(data=>{if(data.schema_version!==undefined&&data.schema_version!==1||!Array.isArray(data.snapshots))throw Error('Saved pedestrian catalog is invalid.');catalog=data;return data;}).finally(()=>{catalogPending=null;});return catalogPending;}
 function matchingSnapshot(index,center,{plannedStop=false,stationName}={}){
  if(plannedStop){
   const scoped=index.snapshots.find(snapshot=>snapshot.origins?.some(origin=>core.distance(center,origin.point)<1));
   if(scoped)return scoped;
  }
  const nearby=index.snapshots.filter(snapshot=>!snapshot.origins).map(snapshot=>({snapshot,distance:core.distance(center,snapshot.center)}))
   .filter(({snapshot,distance})=>distance<=200&&snapshot.radius_m>=1400)
   .sort((a,b)=>a.distance-b.distance)[0]?.snapshot;
  if(nearby||!stationName)return nearby;
  // Some station references moved after the path extract. Only reuse that
  // station's own saved network when the full entrance search is still inside.
  return index.snapshots.find(s=>!s.origins&&s.name===stationName&&s.radius_m>=1400&&core.distance(center,s.center)+250<=s.radius_m);
 }
 async function read(center,{refresh=false,index,plannedStop=false,stationName}={}){const entry=matchingSnapshot(index??await list(refresh),center,{plannedStop,stationName});if(!entry)throw Error('Saved pedestrian data has not been prepared for this location. No live-service request or circular substitute was used.');
  return readEntry(entry,refresh);
 }
 async function readEntry(entry,refresh=false){
  if(!/^walk-data\/[a-z0-9-]+\.json$/.test(entry.file))throw Error('Invalid saved pedestrian source path.');const key=entry.id+':'+entry.sha256;if(!refresh&&cache.has(key))return cache.get(key);const bundle=unpack(await json('./'+entry.file+(entry.provider&&entry.sha256?'?v='+entry.sha256.slice(0,12):''),{refresh}));
  if(bundle.schema_version!==1||bundle.data?.remark||!Array.isArray(bundle.data?.elements)||bundle.data.elements.length>200000||bundle.radius_m<1400||core.distance(bundle.center,entry.center)>1)throw Error('Invalid saved walking-network snapshot.');return put(cache,key,bundle,6);
 }
 // Agency extracts are only complete around their listed origins, even
 // when the catalog's nominal envelope covers a larger area.
 function comparisonEntries(index,project,stop){
  const byDistance=(a,b)=>a.distance-b.distance;
  const original=[],corridor=[],agency=[],local=[];
  for(const entry of index.snapshots){
   if(entry.data_status==='mapping_gap')continue;
   const distance=Math.max(core.distance(project,entry.center),core.distance(stop,entry.center));
   if(entry.radius_m-distance<30)continue;
   if(entry.local_bus){
    if(entry.radius_m-core.distance(stop,entry.center)>=1820)local.push({entry,distance});
    continue;
   }
   const inventory=entry.provider&&entry.provider!=='osm';
   if(inventory&&!entry.origins?.some(o=>Math.max(core.distance(project,o.point),core.distance(stop,o.point))<=1290))continue;
   (inventory?agency:entry.origins?corridor:original).push({entry,distance});
  }
  // Preserve existing results first. Never splice graphs or choose a
  // different area just because its center happens to be nearby.
  return [...original.sort(byDistance).slice(0,3),...local.sort(byDistance).slice(0,1),...corridor.sort(byDistance).slice(0,1),...agency.sort(byDistance).slice(0,2)];
 }
 async function loadEntry(entry){
  const index=await list();
  if(!index.snapshots.includes(entry))throw Error('Unknown saved walking area.');
  const key=entry.id+':'+entry.sha256;
  if(!inflight.has(key))inflight.set(key,readEntry(entry).finally(()=>inflight.delete(key)));
  return inflight.get(key);
 }
 function load(center,options={}){if(!core.valid(center))return Promise.reject(Error('Invalid analysis location.'));const key=center.join(',')+':'+Boolean(options.refresh)+':'+Boolean(options.plannedStop)+':'+(options.stationName||'');if(inflight.has(key))return inflight.get(key);const pending=read(center,options).finally(()=>inflight.delete(key));inflight.set(key,pending);return pending;}
 async function sidewalks(center){if(center[0]<-84.351||center[0]>-84.027||center[1]<33.625||center[1]>33.972)return{features:[],outside:true,truncated:false};const key=center.map(v=>v.toFixed(4)).join(',');if(inventoryCache.has(key))return inventoryCache.get(key);const features=[];let truncated=false;for(let offset=0;offset<5000;offset+=1000){const j=await json(county+'/query?'+new URLSearchParams({f:'geojson',where:'1=1',outFields:'OBJECTID,PlanimetricType',geometry:center.join(','),geometryType:'esriGeometryPoint',inSR:'4326',distance:'1300',units:'esriSRUnit_Meter',spatialRel:'esriSpatialRelIntersects',outSR:'4326',orderByFields:'OBJECTID ASC',resultOffset:String(offset),resultRecordCount:'1000',returnGeometry:'true'}));if(!Array.isArray(j.features))throw Error('Sidewalk inventory did not return features.');features.push(...j.features);if(!j.exceededTransferLimit&&j.features.length<1000)break;if(offset===4000)truncated=true;}return put(inventoryCache,key,{features,truncated,outside:false,retrieved_at:new Date(now()).toISOString(),source_url:county},4);}
 return{load,loadEntry,comparisonEntries,sidewalks,list,matchingSnapshot,get cacheSize(){return cache.size;}};
}
return{create,county,unpack};
});
