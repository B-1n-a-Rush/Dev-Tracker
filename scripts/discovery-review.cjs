'use strict';
const fs=require('node:fs'),path=require('node:path');
const A=require('../trackside-activity');
const {root,load}=require('./discover-infrastructure.cjs');
const {atomicWrite}=require('./check-infrastructure-source.cjs');
const bad=(message,status=400)=>{throw Object.assign(Error(message),{status});};
function geometry(g){
 const point=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&
  p[0]>=-85.1&&p[0]<=-83.8&&p[1]>=33.2&&p[1]<=34.4;
 const line=g?.type==='LineString',points=line?g.coordinates:[g?.coordinates];
 if(!['LineString','Point'].includes(g?.type)||!Array.isArray(points)||points.length<(line?2:1)||points.length>5000||!points.every(point))
  bad('Set an exact location or draw a continuous line within metro Atlanta.');
 for(let i=1;i<points.length;i++){
  const gap=Math.hypot((points[i][0]-points[i-1][0])*92500,(points[i][1]-points[i-1][1])*111200);
  if(gap<.1||gap>2000)bad('Remove repeated points and trace the work with points less than 2 km apart.');
 }
 return {type:g.type,coordinates:g.coordinates};
}
function store(dir=root){
 const report=path.join(dir,'latest.json'),decisions=path.join(dir,'decisions.json');
 function read(){
  const data=load(report,{checked:null,items:[],health:[]}),review=load(decisions,{});
  let reference;
  try{reference=load(path.join(dir,'locations.json'),null);}catch{ /* Keep manual review available. */ }
  const current=reference&&reference.checked===data.checked;
  const roadWarning=!current?'Street matching unavailable. Run the discovery scan to refresh locations.':
   reference.errors?.length?'Street matching unavailable in '+reference.errors.join(', ')+'.':'';
  const items=data.items.map(row=>{
   const d=review[row.id],same=d?.revision===row.revision;
   const state=row.stale?'stale':!same||d.recheck&&d.recheck<=A.today()?'pending':d.state;
   const hint=current&&!row.stale&&!row.geometry&&reference.hints?.[row.id];
   const location=hint&&hint.revision===row.revision?hint:null;
   return {...row,location,version:d?.version||0,state,changed:!!d&&!same,review:d||null};
  });
  const pilot=load(path.join(dir,'../activity/latest.json'),null);
  return {...data,items,roadWarning,roadEdition:current?reference.edition:null,pilot:pilot&&{checked:pilot.checked_at,coverage:pilot.coverage,projects:pilot.projects.length,
   findings:pilot.findings.length,warnings:pilot.warnings}};
 }
 function save({id,revision,version,state,changes={}}){
  const {items}=read(),row=items.find(r=>r.id===id);
  if(!row||revision!==row.revision||version!==row.version||row.stale)bad('Source or review changed. Refresh to check the latest record.',409);
  if(!['approved','duplicate','deferred','rejected'].includes(state))bad('Choose a review decision.');
  const result={revision,version:version+1,state,reviewed:new Date().toISOString()};
  if(state==='duplicate'){
   if(!changes.existing?.trim()||changes.existing.length>250)bad('Select the matching project.');
   result.existing=changes.existing.trim();
  }
  if(state==='deferred'||state==='approved'){
   if(!A.validDate(changes.recheck)||changes.recheck<=A.today()||changes.recheck>A.add(A.today(),30))bad('Set a recheck in the next 30 days.');
   result.recheck=changes.recheck;
  }
  if(state==='approved'){
   const {url,verified,distinct,limits,start='',finish='',category}=changes;
   if(!A.safeUrl(url)||verified!==true||typeof limits!=='string'||limits.trim().length<5||limits.length>300)bad('Confirm the official source and describe the verified location.');
   if(row.suspended&&url===row.url)bad('The notice mentions a change. Verify against a newer notice.');
   if(row.matches?.length&&distinct!==true)bad('Resolve possible matches before approving.');
   if(start&&!A.validDate(start)||finish&&!A.validDate(finish)||start&&finish&&start>finish||finish&&finish<A.today())bad('Check the work dates or leave uncertain dates blank.');
   if(!['Utilities','Sidewalks','Trails & paths','Roads & bridges','Signals & safety','Bikeways','Streetscape','Other'].includes(category))bad('Choose a project type.');
   Object.assign(result,{geometry:geometry(changes.geometry),url,limits:limits.trim(),category,start,finish});
  }
  const all=load(decisions,{});
  all[id]=result;fs.mkdirSync(dir,{recursive:true});atomicWrite(decisions,JSON.stringify(all));
  return read();
 }
 return {read,save};
}
module.exports={store,geometry};
