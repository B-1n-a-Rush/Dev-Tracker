'use strict';
// Read the same public records as the Tracker. No admin session or write credentials.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const C=require('../trackside-land-core'),D=require('../trackside-infrastructure-dates');
const Bus=require('../trackside-bus-core'),SR=require('../trackside-sr2t-core');
const catalog=require('../trackside-infrastructure-sources');
const root=path.resolve(__dirname,'..');
function bundled(name){
 const window={};
 vm.runInNewContext(fs.readFileSync(path.join(root,name+'.js'),'utf8'),{window});
 return Object.values(window)[0];
}
const config=bundled('supabase-config');
async function json(url,headers={}){
 const response=await fetch(url,{headers,signal:AbortSignal.timeout(22000)});
 if(!response.ok)throw Error('HTTP '+response.status);
 const data=await response.json();
 if(data.error||data.errorCode)throw Error('Invalid source response');
 return data;
}
async function published(query){
 const rows=await json(config.url+'/rest/v1/'+query,{apikey:config.publishableKey});
 if(!Array.isArray(rows))throw Error('Invalid public record list');
 return rows;
}
async function pages(query){
 const all=[];
 for(let offset=0;offset<6000;offset+=500){
  const rows=await published(query+'&limit=500&offset='+offset);
  all.push(...rows);if(rows.length<500)return all;
 }
 throw Error('Incomplete inventory');
}
async function geometryRows(source){
 const rows=[],params={f:'geojson',outSR:'4326',returnGeometry:'true',where:source.where||'1=1',outFields:source.outFields||'*'};
 for(let offset=0;offset<6000;){
  const data=await json(source.url+'/query?'+new URLSearchParams({...params,resultOffset:offset,resultRecordCount:250}));
  const page=data.features;
  if(!Array.isArray(page)||!page.length&&!offset)throw Error('Empty feed');
  rows.push(...page);offset+=page.length;
  if(!page.length||page.length<250&&!(data.exceededTransferLimit||data.properties?.exceededTransferLimit))return rows;
 }
 throw Error('Incomplete geometry');
}
async function inventory(){
 const warnings=[],feeds=[];
 async function attempt(name,task,backup){
  try{return await task();}catch(e){warnings.push(name+' · '+e.message+(backup?' (using saved records)':''));return backup?backup():[];}
 }
 const atl=bundled('trackside-atlanta-reviewed'),projectPages=bundled('trackside-atlanta-project-schedules'),gdot=bundled('trackside-gdot-schedules');
 const today=new Date(D.atlantaDay()).toISOString().slice(0,10);
 // Include the full regional catalog. Permits are monitored for source
 // health separately and can never serve as evidence of work on a project.
 const sources=catalog.filter(s=>!s.kind.endsWith('-permit'));
 const [maps,reviewed,network,sites,routes]=await Promise.all([
  Promise.all(sources.map(async s=>{
   if(s.kind==='atlanta')return atl.features;
   if(s.kind==='fulton')return attempt(s.id,async()=>{
    const query=url=>json(url+'?$limit=6000&$order=:id');
    const [p,l]=await Promise.all([query(s.url),query(s.locationsUrl)]);
    if(!p.length||!l.length||p.length>=6000||l.length>=6000)throw Error('Incomplete inventory');
    return C.joinFulton(p,l);
   },()=>{const saved=require('../trackside-fulton-snapshot.json');return C.joinFulton(saved.projects,saved.points);});
   return attempt(s.id,()=>geometryRows(s));
  })),
  attempt('Reviewed project dates',()=>pages('infrastructure_construction_dates?select=*&order=infrastructure_id.asc')),
  attempt('Bus network',()=>published('local_bus_network_versions?select=fingerprint,data,mode_overrides&is_active=eq.true&limit=1')),
  attempt('SR2T',()=>pages('sr2t_sites?select=site_id,profile,is_published,removed_at&is_published=eq.true&removed_at=is.null&order=site_id')),
  attempt('Capital routes',()=>pages('transit_routes?select=id,name,mode,geometry&is_published=eq.true&order=id.asc'))
 ]);
 const manual=new Map(reviewed.map(r=>[r.infrastructure_id,r])),merged=new Map(),state=[];
 for(const [i,source] of sources.entries()){
  feeds.push({source:source.id,records:maps[i].length});
  for(const f of maps[i]){
   let r=C.infrastructure(f,source);
   if(!r?.geometry)continue;
   if(source.kind==='atlanta')r=C.applyAtlantaProjectPage(r,projectPages.projects[r.sourceId]);
   if(source.kind==='gdot'){state.push(C.applyGdotSchedule(r,gdot.projects[r.sourceId],today));continue;}
   if(source.kind==='splost'&&!/resurfac|transportation|beautification|patch|greenway|trail|sidewalk|bikeway|bridge|drainage|intersection|pedestrian|safety|streetscape|utilities/i.test(r.kind))continue;
   r.id=source.group+':'+r.sourceId;
   const old=merged.get(r.id);
   if(!old)merged.set(r.id,r);
   else{
    if(D.segmentsDisagree(old,r))old.segmentConflict=true;
    if(source.kind==='sandy'&&r.geometry.type==='Point'&&old.source.id==='sandy-lines')continue;
    old.geometry={type:'GeometryCollection',geometries:[...(old.geometry.geometries||[old.geometry]),r.geometry]};
   }
  }
 }
 const rows=C.reconcileInfrastructure([...merged.values(),...state]).rows.filter(r=>!r.possibleMatches?.length&&r.geometry&&!r.studyOnly)
  .map(r=>D.apply(r,manual.get(r.id)||manual.get(r.gdotId)));
 if(!network[0]?.data)warnings.push('No active local network for priority checks');
 if(!sites.length||!routes.length)warnings.push('Incomplete transit context for priority checks');
 const active=network[0],input={projects:rows.map(({id,geometry})=>({id,geometry})),corridors:routes.filter(r=>r.geometry&&['BRT','ART','LRT'].includes(r.mode)),
  sites:[],data:active?.data,reference:bundled('trackside-bus-mode-reference'),overrides:active?.mode_overrides};
 if(active)input.sites=await attempt('SR2T positions',async()=>SR.sitesForNetwork(sites,active).map(s=>({id:s.site_id,name:s.profile.name,points:SR.mappedStops(s,active.fingerprint).map(t=>[t.latlng[1],t.latlng[0]])})));
 // Split only for the index lookup. A county-wide geometry otherwise compares
 // every vertex to every route inside the whole bounding box.
 function parts(g){
  if(g.type==='GeometryCollection')return g.geometries.flatMap(parts);
  if(g.type==='MultiLineString')return g.coordinates.flatMap(coordinates=>parts({type:'LineString',coordinates}));
  if(g.type!=='LineString'||g.coordinates.length<=24)return [g];
  const list=[];
  for(let i=0;i<g.coordinates.length-1;i+=23)list.push({type:'LineString',coordinates:g.coordinates.slice(i,i+24)});
  return list;
 }
 input.projects=input.projects.flatMap(({id,geometry})=>parts(geometry).map(shape=>({id,geometry:shape})));
 const matches=await attempt('Transit checks',async()=>Bus.reviewContext(input)),exposure=new Map();
 const keys=['routes','stops','sr2t','capital'];
 for(const m of matches){
  if(!exposure.has(m.id))exposure.set(m.id,Object.fromEntries(keys.map(k=>[k,new Set()])));
  for(const k of keys)for(const v of m[k]||[])exposure.get(m.id)[k].add(v.id);
 }
 for(const r of rows)r.near=Object.fromEntries(keys.map(k=>[k,exposure.get(r.id)?.[k].size||0]));
 return {rows,feeds,warnings,transit:{sites:input.sites.length,capital:input.corridors.length,network:!!active}};
}
module.exports={inventory};
