// Resilience for public agency downloads only. Never cache staff edits, user state or review baselines.
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.TracksideInfrastructureCache=api;
})(globalThis,()=>{
'use strict';
const key=s=>JSON.stringify([s.id,s.url,s.locationsUrl,s.where,s.outFields]);
let database;
function connect(){
 if(!database)database=new Promise((resolve,reject)=>{
  const request=indexedDB.open('tracker-public-infrastructure-v1',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('sources');
  request.onsuccess=()=>resolve(request.result);
  request.onerror=request.onblocked=()=>reject(Error('Storage unavailable'));
 });
 return database;
}
async function access(source,entry){
 // Browsers may block storage or evict a site. Neither should block the map.
 const task=connect().then(db=>new Promise((resolve,reject)=>{
  const tx=db.transaction('sources',entry?'readwrite':'readonly');
  const store=tx.objectStore('sources'),request=store.get(key(source));
  request.onsuccess=()=>{
   if(entry&&(!request.result||request.result.at<entry.at))store.put(entry,key(source));
  };
  tx.oncomplete=()=>resolve(request.result);
  tx.onabort=()=>reject(tx.error);
 })).catch(()=>null);
 let timer;
 try{return await Promise.race([task,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1800);})]);}
 finally{clearTimeout(timer);}
}
function usable(source,value){
 const rows=value?.features;
 if(value?.truncated||!Array.isArray(rows))return false;
 if(!rows.length)return ['utility-permit','traffic-permit'].includes(source.kind);
 if(!rows.every(f=>f?.properties&&typeof f.properties==='object'))return false;
 return source.kind!=='fulton'||rows.some(f=>f.geometry);
}
function fultonCopy(copy,join){
 if(copy?.version!==1||copy.source!=='fulton-tsplost'||!Array.isArray(copy.projects)||!Array.isArray(copy.points))return null;
 const features=join(copy.projects,copy.points);
 return {at:copy.at,value:{features,truncated:false,notes:[
  'Saved Fulton County project records and representative points. Dates and phases may have changed.',
  features.filter(f=>!f.geometry).length+' unmapped or area-wide records excluded from proximity counts.'
 ]}};
}
function latest(source,copies){
 return copies.filter(c=>Number.isFinite(Date.parse(c?.at))&&usable(source,c.value))
  .sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))[0];
}
async function retrieve(source,read,delay=()=>new Promise(resolve=>setTimeout(resolve,800))){
 for(let attempt=0;attempt<2;attempt++){
  try{
   const value=await read(source);
   if(!Array.isArray(value?.features)||!value.features.length&&!['utility-permit','traffic-permit'].includes(source.kind))throw Error('Empty inventory');
   if(source.kind==='fulton'&&!usable(source,value))throw Error('Incomplete Fulton records or locations');
   return value;
  }catch(error){
   if(attempt||source.kind==='atlanta')throw error;
   await delay();
  }
 }
}
async function prepare(sources,results,memory,at,loadFulton,storage=access){
 await Promise.all(sources.map(async(source,i)=>{
  // Atlanta's release-managed inventory has its own review cycle.
  if(source.kind==='atlanta')return;
  const result=results[i];
  if(result.status==='fulfilled'){
   if(usable(source,result.value))await storage(source,{at,value:result.value});
   return;
  }
  const prior=memory.get(source.id);
  const [disk,bundled]=await Promise.all([storage(source),source.kind==='fulton'?loadFulton().catch(()=>null):null]);
  const best=latest(source,[prior,disk,bundled]);
  if(best)memory.set(source.id,best);
 }));
}
function warning(results){
 return results.filter(r=>!r.ok||r.truncated).map(r=>{
  const name=r.source?.name||r.source?.id||'Infrastructure source';
  if(r.ok)return name+' is incomplete.';
  if(!r.cached)return name+' unavailable.';
  const time=Date.parse(r.lastSuccess);
  const date=Number.isFinite(time)?new Date(time).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'America/New_York'}):'';
  return name+' unavailable. Showing '+(r.truncated?'partial ':'')+'records '+(date?'saved '+date:'from a saved copy (date unknown)')+'.';
 }).join(' ');
}
// Saved records are useful on the map, but must not overwrite shared staff findings.
function currentFindings(findings,rows,results){
 const stale=new Set(results.filter(r=>r.cached).map(r=>r.source.id));
 if(!stale.size)return findings;
 const exclude=new Set(rows.filter(r=>stale.has(r.source?.id)||stale.has(r.identitySourceId)).map(r=>r.id));
 return findings.filter(f=>!exclude.has(f.project_id));
}
return {retrieve,prepare,warning,latest,fultonCopy,currentFindings};
});
