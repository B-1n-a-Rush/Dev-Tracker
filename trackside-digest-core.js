/* Public-record snapshots only. This module never reads administrative history. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./trackside-land-core.js'):root.TracksideLandCore,typeof module==='object'&&module.exports?require('./trackside-bus-core.js'):root.TracksideBusCore,typeof module==='object'&&module.exports?require('./trackside-bus-proximity.js'):root.TracksideBusProximity);if(typeof module==='object'&&module.exports)module.exports=api;else root.TracksideDigestCore=api;})(typeof globalThis!=='undefined'?globalThis:this,(G,Bus,proximity)=>{
'use strict';
const storageKey='trackside-change-digest-v1',savedWatchId='following-saved-projects-v1',customLimit=12,limit=customLimit+1,maxBytes=3500000;
const labels={name:'Name',status:'Status',source_status:'Source wording',units:'Residential units',hotel:'Hotel rooms',retail:'Retail sq ft',commercial:'Commercial sq ft',medical:'Medical sq ft',type:'Project type',subtypes:'Uses',source:'Source link',verified:'Source verification date',location:'Published location',phase:'Phase',start:'Construction start',finish:'Construction finish',certainty:'Date certainty',improvements:'Improvements',article:'Article',publisher:'Publisher',published:'Publication date',projectId:'Project ID',projectName:'Project',documents:'Plans / photos',stops:'Linked stops',windows:'Published timing',agency:'Responsible agency',jurisdiction:'Jurisdiction',basis:'Screening basis',category:'Infrastructure type',timing:'Schedule basis',members:'Projects in comparison',reach_boundary:'Reach boundary revision',reach_connections:'Designated transfer references',reach_relation:'Reach zone relationship'};
const txt=(x,max=400)=>String(x??'').trim().slice(0,max),stable=v=>Bus.fingerprint(v),http=v=>G.http(v),iso=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?v:'';
function point(lng,lat){return lng!==null&&lat!==null&&lng!==''&&lat!==''&&Number.isFinite(Number(lng))&&Number.isFinite(Number(lat))?{type:'Point',coordinates:[Number(lng),Number(lat)]}:null;}
function validateGeometry(g){let count=0;function position(p){if(!Array.isArray(p)||p.length!==2||p.some(x=>!Number.isFinite(x))||p[0]<-90||p[0]>-80||p[1]<30||p[1]>37||++count>500)throw Error('Use a study area in the MARTA region, with no more than 500 vertices.');return [...p];}if(g?.type==='Point')return{type:'Point',coordinates:position(g.coordinates)};if(g?.type==='Polygon'&&g.coordinates?.length===1){const ring=g.coordinates[0].map(position);if(ring.length<4||JSON.stringify(ring[0])!==JSON.stringify(ring.at(-1)))throw Error('A study polygon needs a closed ring with at least three corners.');const area=ring.slice(1).reduce((sum,p,i)=>sum+ring[i][0]*p[1]-p[0]*ring[i][1],0);if(Math.abs(area)<1e-12)throw Error('The study polygon has no usable area.');return{type:'Polygon',coordinates:[ring]};}throw Error('Draw a buffer or polygon in Study area first.');}
function scope(s){if(!s||!['projects','station','route','bus','area','reach'].includes(s.type))throw Error('Unsupported watch type.');if(s.type==='projects'){const ids=[...new Set((s.ids||[]).map(x=>txt(x,160)))];if(!ids.length||ids.length>500||ids.some(x=>!x))throw Error('Choose 1–500 published project IDs.');return{type:s.type,ids:ids.sort()};}if(s.type==='reach'){const key=txt(s.key,3);if(!/^30[1-9]$|^31[012]$/.test(key)||String(s.key)!==key)throw Error('Choose a Reach zone.');return{type:'reach',key,includeBoundary:s.includeBoundary===true,radius:s.includeBoundary===true?402.336:0,projectsOnly:true};}const projectWatch=s.projectsOnly===true&&['station','route'].includes(s.type)?{projectsOnly:true}:{};const stops=s.type==='bus'&&s.basis==='stops';const radius=Number(s.radius??(stops?proximity.radiusMeters:804.672));if(!Number.isFinite(radius)||radius<0||radius>(s.type==='area'?16093.44:1609.344))throw Error('Invalid watch distance.');if(['route','bus'].includes(s.type)){if(!txt(s.key,200))throw Error('Choose a route.');return{type:s.type,key:txt(s.key,200),radius,...projectWatch,...(stops?{basis:'stops'}:{})};}return{type:s.type,geometry:validateGeometry(s.geometry),radius:s.geometry.type==='Polygon'?0:radius,...projectWatch};}
function sourceOptional(type){return type==='station'||type==='route';}
function sameArea(first,second){
 const {projectsOnly:left,...a}=first;
 const {projectsOnly:right,...b}=second;
 return stable(a)===stable(b);
}
function record(type,id,title,values,extra={}){return{key:type+':'+id,type,id:String(id),title:txt(title),url:http(extra.url),updatedAt:iso(extra.updatedAt),createdAt:iso(extra.createdAt),values,...extra};}
function project(r){const m=r.metadata||{},g=point(r.longitude,r.latitude),values={name:txt(r.name),status:txt(r.status),source_status:txt(r.source_status),units:r.residential_units??null,hotel:m.hotel_units??null,retail:m.retail_space_sq_ft??null,commercial:m.commercial_space_sq_ft??null,medical:m.medical_space_sq_ft??null,type:txt(r.project_type),subtypes:r.subtypes||[],source:http(r.source_url),verified:txt(m.last_verified_at),location:g?.coordinates||null};return record('project',r.id,r.name,values,{geometry:g,url:http(r.source_url),updatedAt:iso(r.updated_at),createdAt:iso(r.created_at)});}
function reach(zone,connections,url){return record('reach',zone.id,zone.id+' · '+zone.properties.name,{name:zone.properties.name,reach_boundary:zone.properties.boundary_revision,reach_connections:connections},{url:http(url)});}
function news(a,p){return record('news',a.id,a.title,{article:txt(a.title,500),publisher:txt(a.publisher),published:iso(a.published_at),projectId:p.id,projectName:p.title},{geometry:p.geometry,url:http(a.url),createdAt:iso(a.reviewed_at)});}
function infrastructure(r){const loc=Bus.location(r),windows=Bus.phases(r),url=http(r.projectUrl||r.source?.viewer||r.source?.url);return record('infrastructure',r.id,r.name,{name:txt(r.name),status:txt(r.sourceStatus),agency:txt(r.agency),jurisdiction:txt(r.jurisdiction),category:txt(r.category),windows:windows.map(w=>({phase:w.name,start:w.start??'',finish:w.finish??'',scope:w.timing_scope,certainty:w.certainty})),source:url,basis:loc.confidence+' · '+loc.basis,timing:txt(r.scheduleType),location:loc.geometry?stable(loc.geometry):null},{geometry:loc.geometry,windows,complete:r.complete,url,group:'infra:'+(r.identitySourceId||r.source.id)});}
function site(r,fingerprint){const p=r.profile,stops=(p.stops||[]).filter(s=>s.match_status==='matched'&&s.network_fingerprint===fingerprint&&s.coordinates?.length===2&&s.coordinates.every(Number.isFinite)),geometry=stops.length?{type:'MultiPoint',coordinates:stops.map(s=>s.coordinates)}:null;return record('sr2t',r.site_id,p.name,{name:txt(p.name),status:txt(p.status),phase:txt(p.phase),jurisdiction:txt(p.jurisdiction),start:p.start_date||'',finish:p.finish_date||'',certainty:p.date_certainty||'Unknown',improvements:p.improvements||[],documents:p.documents||[],source:http(p.source_url),verified:p.verified_date||'',stops:stops.map(s=>({number:s.number,stop_id:s.stop_id})),location:geometry?stable(geometry):null},{geometry,url:http(p.source_url),updatedAt:iso(r.updated_at)});}
function schedule(r,route){return record('schedule',r.route_id,route.name,{name:route.name,phase:txt(r.phase),start:r.construction_start||'',finish:r.construction_finish||'',source:http(r.source_url),verified:r.checked_at||''},{geometry:route.geometry,url:http(r.source_url),updatedAt:iso(r.updated_at),windows:Bus.phases({start:r.construction_start,finish:r.construction_finish,scheduleType:'Published construction phase',date_certainty:'estimated'})});}
function box(g){if(!g)return null;if(g.type==='GeometryCollection'){const boxes=g.geometries.map(box).filter(Boolean);return boxes.length?[Math.min(...boxes.map(b=>b[0])),Math.min(...boxes.map(b=>b[1])),Math.max(...boxes.map(b=>b[2])),Math.max(...boxes.map(b=>b[3]))]:null;}let b=[Infinity,Infinity,-Infinity,-Infinity];function walk(p){if(typeof p?.[0]==='number'){b=[Math.min(b[0],p[0]),Math.min(b[1],p[1]),Math.max(b[2],p[0]),Math.max(b[3],p[1])];}else for(const q of p||[])walk(q);}walk(g.coordinates);return b.every(Number.isFinite)?b:null;}
function near(g,ref,radius){const a=box(g),b=box(ref);if(!a||!b)return false;const dy=radius/110000,dx=dy/.6;if(a[0]-dx>b[2]||a[2]+dx<b[0]||a[1]-dy>b[3]||a[3]+dy<b[1])return false;return G.geometryDistance(g,ref)<=radius+.01;}
function inside(s,r,geometry,stops){
 if(stops&&['project','news'].includes(r.type)){
  const point=r.geometry?.type==='Point'&&proximity.projectPoint(...r.geometry.coordinates);
  return !!proximity.nearestStop(point,stops,s.radius);
 }
 if(s.type==='projects')return (r.type==='project'&&s.ids.includes(r.id))||(r.type==='news'&&s.ids.includes(r.values.projectId));if(r.type==='schedule'&&['route','bus'].includes(s.type))return s.type==='route'&&s.key==='rapid:'+r.id;return near(r.geometry,geometry,s.radius);}
function cleanRecord(r){if(!['project','infrastructure','sr2t','schedule','overlap','news','reach'].includes(r.type)||!txt(r.id,240))throw Error('Invalid digest record.');const values={};for(const k of Object.keys(labels))if(r.values?.[k]!==undefined){const v=r.values[k];if(JSON.stringify(v).length>16000)throw Error('A record is too large.');values[k]=structuredClone(v);}const out={key:r.type+':'+txt(r.id,240),type:r.type,id:txt(r.id,240),title:txt(r.title),url:http(r.url),updatedAt:iso(r.updatedAt),createdAt:iso(r.createdAt),values};if(r.type==='overlap')out.sourceGroups=(r.sourceGroups||[]).filter(k=>/^(schedules|infra:[a-zA-Z0-9_-]+)$/.test(k)).slice(0,2);return out;}
function overlapRecords(records,now=Date.now()){
 const rows=records.filter(r=>!r.complete&&(r.type==='infrastructure'||r.type==='schedule')),end=now+5*366*86400000,eligible=rows.map(r=>({...r,windows:(r.windows||[]).filter(w=>w.kind==='complete'&&w.timing_scope==='construction'&&w.last>=now&&w.first<=end)})).filter(r=>r.windows.length).sort((a,b)=>a.key.localeCompare(b.key));
 if(eligible.length>250)return{items:[],ok:false,error:'More than 250 dated construction records: narrow the watch to compare simultaneous windows.'};const items=[];
 for(let i=0;i<eligible.length;i++)for(let j=i+1;j<eligible.length;j++){const a=eligible[i],b=eligible[j];for(const x of a.windows)for(const y of b.windows){const first=Math.max(x.first,y.first),last=Math.min(x.last,y.last);if(first>last||last<now)continue;const id=[a.key,b.key].sort().join('|')+'|'+x.id+'|'+y.id;items.push(record('overlap',id,a.title+' + '+b.title,{members:[a.key,b.key],start:new Date(first).toISOString().slice(0,10),finish:new Date(last).toISOString().slice(0,10),certainty:x.certainty==='confirmed'&&y.certainty==='confirmed'?'Confirmed source dates · potential interaction':'Estimated / uncertain dates · potential interaction',basis:'Same watched route or area; physical overlap and service interruption are not established.'},{sourceGroups:[...new Set([a.sourceGroup,b.sourceGroup].filter(Boolean))]}));}}
 return{items,ok:true,error:''};
}
async function snapshot(w,data,yieldUI=async()=>{}){const s=scope(w.scope),geometry=['route','bus','reach'].includes(s.type)?data.geometry:s.geometry,signature=['projects','reach'].includes(s.type)?stable(s):stable({s,geometry});if(s.type!=='projects'&&!box(geometry))throw Error('This route has no usable geometry in the current published network. Its previous baseline is retained.');const groups={},matched=[],warnings=[],departures=[];
 // Preserve legacy alignment watches and their signatures. New stop watches
 // use the same projection and inclusive distance as the route overview.
 const stops=s.basis==='stops'&&geometry?.type==='MultiPoint'
  ?geometry.coordinates.map(p=>({point:proximity.projectPoint(...p)})).filter(s=>s.point):null;
 if(s.basis==='stops'&&!stops?.length)throw Error('No usable served stops. The previous watch baseline was retained.');
 const projectMatches=Array.isArray(data.projectMatchIds)?new Set(data.projectMatchIds):null;
 const priorIds=new Set((w.baseline?.projects?.items||[]).map(r=>r.id));
 let n=0;
 for(const [name,g]of Object.entries(data.groups)){if((s.projectsOnly&&name!=='projects'&&!(s.type==='reach'&&name==='reach'))||(s.type==='projects'&&!['projects','news'].includes(name)))continue;if(!g.ok){groups[name]={ok:false,error:g.error||'Source unavailable',at:g.at||data.at};continue;}const items=[];for(const r of g.items||[]){const matches=s.type==='reach'&&name==='reach'?r.id===s.key:s.projectsOnly&&projectMatches?projectMatches.has(r.id):inside(s,r,geometry,stops);if(matches){items.push(cleanRecord(r));if(!s.projectsOnly)matched.push({...r,sourceGroup:name});}else if(s.projectsOnly&&name==='projects'&&r.geometry&&priorIds.has(r.id)){departures.push(cleanRecord(r));}if(++n%30===0)await yieldUI();}groups[name]={ok:true,items,at:g.at||data.at};}
 if(s.type!=='projects'&&!s.projectsOnly){const dependencies=Object.entries(groups).filter(([k])=>k.startsWith('infra:')||k==='schedules'),failed=new Set(dependencies.filter(([,g])=>!g.ok).map(([k])=>k)),overlaps=overlapRecords(matched,data.now??Date.now());if(!dependencies.length){groups.overlaps={ok:false,error:'No construction sources were checked.',at:data.at};}else if(overlaps.ok){const held=(w.baseline?.overlaps?.items||[]).filter(r=>failed.size&&(!r.sourceGroups?.length||r.sourceGroups.some(k=>failed.has(k))));const all=new Map([...held,...overlaps.items].map(r=>[r.key,r]));groups.overlaps={ok:true,items:[...all.values()],at:data.at,partial:failed.size>0,error:failed.size?'Only available construction sources were compared; baselines involving unavailable sources are retained.':''};}else groups.overlaps={...overlaps,at:data.at};}
 const alternative=sourceOptional(s.type)?scope({...s,projectsOnly:!s.projectsOnly}):null;
 return{at:data.at,signature,groups,warnings,departures,...(s.projectsOnly?{reviewGeometry:geometry}:{}),
  ...(alternative?{alternateSourceSignature:stable({s:alternative,geometry})}:{})};
}
// Only offer complete new groups for the same watch area. A failed or
// partial check must never become the user's first comparison point.
function missingSources(w,current){
 if(!current?.groups||current.error||current.incomplete||!w.signature||w.signature!==current.signature)return [];
 return Object.keys(current.groups).filter(name=>{
  const group=current.groups[name];
  return group.ok&&!group.partial&&!w.baseline?.[name];
 });
}
function startMissingSources(latest,requests){
 const next=structuredClone(latest);
 let updated=0;
 for(const {watch,current,groups} of requests){
  const stored=next.find(w=>w.id===watch.id);
  if(!stored||stored.signature!==watch.signature||stored.createdAt!==watch.createdAt||
     stable(stored.scope)!==stable(watch.scope)||current.signature!==stored.signature)
   throw Error('A watch changed. Check for updates before adding sources.');
  const keys=missingSources(stored,current).filter(key=>groups.includes(key));
  if(!keys.length)continue;
  stored.baseline??={};
  for(const key of keys){
   const group=current.groups[key];
   stored.baseline[key]={at:group.at,items:group.items.map(cleanRecord)};
  }
  // changes() suppresses new overlaps involving an unstarted feed.
  // Seed just those pairs so enabling a feed creates no false updates.
  const prior=stored.baseline.overlaps,overlaps=current.groups.overlaps;
  if(prior&&overlaps?.ok&&!keys.includes('overlaps')){
   const existing=new Set(prior.items.map(record=>record.key));
   for(const record of overlaps.items){
    if(!existing.has(record.key)&&record.sourceGroups?.some(k=>keys.includes(k))&&
       record.sourceGroups.every(k=>stored.baseline[k]))prior.items.push(cleanRecord(record));
   }
  }
  updated++;
 }
 return {watches:next,updated};
}
function preserveSourceBaselines(w,current){
 if(!current.alternateSourceSignature||w.signature!==current.alternateSourceSignature)return w;
 const baseline={...w.baseline};
 for(const [name,group] of Object.entries(current.groups)){
  if(group.ok&&!baseline[name])baseline[name]={at:group.at,items:group.items.map(cleanRecord)};
 }
 return {...w,baseline,signature:current.signature};
}
function changes(w,current){if(w.signature&&w.signature!==current.signature)return{coverageChanged:true,items:[],missing:0,initial:[],errors:[]};const result=[],initial=[],errors=[];let missing=0;for(const [group,g]of Object.entries(current.groups)){if(!g.ok){errors.push({group,error:g.error});continue;}const old=w.baseline?.[group];if(!old){initial.push(group);continue;}const before=new Map(old.items.map(r=>[r.key,r])),after=new Set();for(const r of g.items){after.add(r.key);const a=before.get(r.key);if(!a){if(group==='overlaps'&&r.sourceGroups?.some(k=>!w.baseline?.[k]))continue;result.push({key:group+'|'+r.key,group,record:r,kind:r.type==='news'?'new-coverage':r.type==='overlap'?'new-overlap':r.createdAt&&Date.parse(r.createdAt)>Date.parse(old.at)?'new-record':'new-in-watch',fields:[],checkedAt:g.at,baselineAt:old.at});continue;}const fields=Object.keys(labels).filter(k=>JSON.stringify(a.values[k]??null)!==JSON.stringify(r.values[k]??null)).map(k=>({key:k,label:labels[k],before:a.values[k]??null,after:r.values[k]??null}));if(fields.length)result.push({key:group+'|'+r.key,group,record:r,kind:'updated',fields,checkedAt:g.at,baselineAt:old.at});}for(const r of group==='projects'?current.departures||[]:[]){if(!before.has(r.key)||after.has(r.key))continue;after.add(r.key);result.push({key:group+'|'+r.key,group,record:r,kind:'left-area',fields:[],checkedAt:g.at,baselineAt:old.at});}missing+=[...before.keys()].filter(k=>!after.has(k)).length;}return{coverageChanged:false,items:result,initial,errors,missing};}
function reviewed(w,current,keys=null){if(w.scope.projectsOnly&&!current.groups.projects?.ok)throw Error('The published project check did not finish. Your baseline was retained.');if(w.signature&&w.signature!==current.signature&&keys)throw Error('Review the changed watch coverage first.');const out=structuredClone(w);out.baseline=w.signature&&w.signature!==current.signature?{}:out.baseline||{};for(const[group,g]of Object.entries(current.groups))if(g.ok){if(!keys){const items=g.items.map(cleanRecord);if(w.scope.projectsOnly&&group==='projects'&&w.signature===current.signature){const observed=new Set([...items,...(current.departures||[])].map(r=>r.key));for(const prior of out.baseline[group]?.items||[])if(!observed.has(prior.key))items.push(prior);}out.baseline[group]={at:g.at,items};continue;}const prior=out.baseline[group];if(!prior)continue;const selected=new Set(keys),items=new Map(prior.items.map(r=>[r.key,r]));for(const r of g.items)if(selected.has(group+'|'+r.key))items.set(r.key,cleanRecord(r));if(group==='projects')for(const r of current.departures||[])if(selected.has(group+'|'+r.key))items.delete(r.key);out.baseline[group]={at:prior.at,items:[...items.values()]};}out.signature=current.signature;out.reviewedAt=new Date().toISOString();return out;}

// The weekly view is an index of pending comparisons, never part of a review baseline.
const dayMs=86400000;
function weekOf(today){
 const start=today-((new Date(today).getUTCDay()+6)%7)*dayMs;
 return {start,end:start+7*dayMs};
}
function observationId(change,watchId){
 return stable([watchId,change.key,change.kind,change.fields.length?change.fields:change.record.values]);
}
function observeUpdates(watchUpdates,previous,today){
 const seen=new Map();
 for(const {watch,delta} of watchUpdates){
  for(const change of delta?.items||[]){
   const id=observationId(change,watch.id),prior=previous.get(id);
   change.observedDay=Number.isFinite(prior)&&prior>0&&prior<=today?prior:today;
   seen.set(id,change.observedDay);
  }
 }
 // Keep dates through partial and failed checks, without keeping any watch contents.
 if(watchUpdates.some(({delta})=>!delta||delta.coverageChanged||delta.errors.length||delta.initial.length)){
  for(const [key,value] of previous)if(!seen.has(key))seen.set(key,value);
 }
 return seen;
}
function isScheduleChange(change){
 return ['infrastructure','sr2t','schedule'].includes(change.record.type)&&
  change.fields.some(f=>['start','finish','windows','timing','certainty'].includes(f.key));
}
function isUpcoming(change,today){
 const {type,values:v}=change.record;
 if(!['schedule','infrastructure','sr2t'].includes(type)||change.kind==='left-area')return false;
 if([v.status,v.phase].some(x=>/\b(?:complete|completed|closed|closeout|cancelled|canceled|postponed|deferred|suspended|on hold)\b/i.test(x||'')))return false;
 const windows=type==='infrastructure'?(v.windows||[]):[{start:v.start,finish:v.finish,scope:'construction'}];
 return Array.isArray(windows)&&windows.some(w=>{
  if(!['construction','permit'].includes(w?.scope))return false;
  const start=G.dateRange(w.start),end=G.dateRange(w.finish);
  return !!start&&start.first>today&&start.last<today+91*dayMs&&(!end||end.last>=start.first);
 });
}
function matchesUpdate(change,filter,today){
 switch(filter){
 case 'all':return true;
 case 'schedule-change':return isScheduleChange(change);
 case 'new-infrastructure':return change.record.type==='infrastructure'&&['new-record','new-in-watch'].includes(change.kind);
 case 'upcoming':return isUpcoming(change,today);
 default:return change.record.type===filter;
 }
}
function weeklySummary(entries,today){
 const {start,end}=weekOf(today);
 const recent=entries.filter(({change:c})=>c.observedDay>=start&&c.observedDay<end);
 return {start,end,updates:recent.length,watches:new Set(recent.flatMap(e=>e.watches.map(w=>w.id))).size,
  schedules:recent.filter(e=>isScheduleChange(e.change)).length,
  upcoming:recent.filter(e=>isUpcoming(e.change,today)).length};
}
function projectFieldUpdate(change){
 return change.group==='projects'&&change.record.type==='project'&&change.kind==='updated'&&change.fields.length>0;
}
function fieldTransition(field){
 return JSON.stringify([field.key,field.before,field.after]);
}
function groupUpdates(watchUpdates){
 const cards=[],fields=new Map();
 for(const {watch,delta} of watchUpdates){
  for(const change of delta?.items||[]){
   if(!projectFieldUpdate(change)){
    cards.push({change,watches:[watch]});
    continue;
   }
   for(const field of change.fields){
    const key=JSON.stringify([change.key,fieldTransition(field)]);
    if(!fields.has(key))fields.set(key,{change,field,watches:[]});
    const update=fields.get(key);
    update.watches.push(watch);
    if(Date.parse(change.checkedAt)>Date.parse(update.change.checkedAt))update.change=change;
   }
  }
 }
 const byWatchSet=new Map();
 for(const {change,field,watches} of fields.values()){
  const key=JSON.stringify([change.key,watches.map(w=>w.id)]);
  if(!byWatchSet.has(key))byWatchSet.set(key,{change:{...change,fields:[]},watches});
  const group=byWatchSet.get(key);
  group.change.fields.push(field);
  if(Date.parse(change.checkedAt)>Date.parse(group.change.checkedAt)){
   group.change={...change,fields:group.change.fields};
  }
 }
 cards.push(...byWatchSet.values());
 return cards.sort((a,b)=>Date.parse(b.change.checkedAt)-Date.parse(a.change.checkedAt)||a.change.record.title.localeCompare(b.change.record.title));
}
function reviewUpdateCard(watches,snapshots,card){
 const {change}=card;
 const ids=new Set(card.watches.map(w=>w.id));
 const stale=()=>Error('This update changed since it was displayed. Check for updates before reviewing it.');
 if(!ids.size||[...ids].some(id=>!watches.some(w=>w.id===id)))throw stale();
 const selective=projectFieldUpdate(change);
 const expected=new Set(change.fields.map(fieldTransition));
 const at=new Date().toISOString();
 return watches.map(w=>{
  if(!ids.has(w.id))return w;
  const current=snapshots.get(w.id);
  if(!current||current.error)throw stale();
  const observed=changes(w,current).items.find(item=>item.key===change.key&&item.kind===change.kind);
  if(!observed)throw stale();
  if(!selective){
   if(JSON.stringify(observed.record.values)!==JSON.stringify(change.record.values)||observed.fields.length!==expected.size||observed.fields.some(field=>!expected.has(fieldTransition(field))))throw stale();
   return reviewed(w,current,[change.key]);
  }
  const exact=observed.fields.filter(field=>expected.has(fieldTransition(field)));
  if(exact.length!==expected.size)throw stale();
  const next=structuredClone(w);
  const saved=next.baseline.projects.items.find(record=>record.key===observed.record.key);
  if(!saved)throw stale();
  for(const field of exact){
   if(Object.hasOwn(observed.record.values,field.key))saved.values[field.key]=structuredClone(observed.record.values[field.key]);
   else delete saved.values[field.key];
   if(field.key==='name')saved.title=observed.record.title;
   if(field.key==='source')saved.url=observed.record.url;
  }
  next.reviewedAt=at;
  return next;
 });
}
function watch(w){if(!w||!txt(w.id,100)||!txt(w.name,100)||!iso(w.createdAt))throw Error('Invalid saved watch.');if(w.id===savedWatchId&&w.scope?.type!=='projects')throw Error('The saved-project watch must contain project IDs.');const baseline={};for(const[k,g]of Object.entries(w.baseline||{})){if(!/^(projects|news|sr2t|schedules|overlaps|reach|infra:[a-zA-Z0-9_-]+)$/.test(k)||!iso(g.at)||!Array.isArray(g.items)||g.items.length>8000)throw Error('Invalid saved watch baseline.');const items=g.items.map(cleanRecord);if(new Set(items.map(i=>i.key)).size!==items.length)throw Error('Duplicate saved records.');baseline[k]={at:g.at,items};}return{id:txt(w.id,100),name:txt(w.name,100),scope:scope(w.scope),createdAt:w.createdAt,reviewedAt:iso(w.reviewedAt),signature:txt(w.signature,100),baseline};}
function parse(source){if(new TextEncoder().encode(source).length>maxBytes)throw Error('Watch backup is too large.');let raw;try{raw=JSON.parse(source);}catch{throw Error('Saved watches could not be read. They have been left unchanged.');}if(raw?.version!==1||!Array.isArray(raw.watches)||raw.watches.length>limit)throw Error('Unsupported or oversized watch backup.');const rows=raw.watches.map(watch);if(rows.filter(w=>w.id!==savedWatchId).length>customLimit)throw Error('Too many custom watches.');if(new Set(rows.map(w=>w.id)).size!==rows.length)throw Error('Duplicate watch identifiers.');return rows;}
function write(storage,watches){const clean=watches.map(watch);if(clean.filter(w=>w.id!==savedWatchId).length>customLimit)throw Error('Too many custom watches.');if(clean.length>limit)throw Error('You can keep up to '+limit+' watches.');if(new Set(clean.map(w=>w.id)).size!==clean.length)throw Error('Duplicate watch identifiers.');const json=JSON.stringify({version:1,watches:clean});if(new TextEncoder().encode(json).length>maxBytes)throw Error('Watch snapshots are too large. Remove a broad watch or export a backup first.');try{storage.setItem(storageKey,json);}catch{throw Error('Browser storage is unavailable or full. Your previous watches and review state were not replaced.');}return clean;}
function read(storage){const s=storage.getItem(storageKey);return s?parse(s):[];}
// Update automatic saved-project membership without acknowledging any retained record.
// Missing first baselines remain pending; no cached/local project values are substituted.
function syncBookmarks(input,ids,published=[],at=new Date().toISOString()){
 const desired=scopeIds(ids),wanted=new Set(desired),old=input.find(w=>w.id===savedWatchId),before=new Map((old?.baseline?.projects?.items||[]).filter(r=>wanted.has(r.id)).map(r=>[r.id,cleanRecord(r)])),fresh=new Map(published.filter(r=>r.type==='project'&&wanted.has(r.id)).map(r=>[r.id,cleanRecord(r)]));
 for(const id of desired)if(!before.has(id)&&fresh.has(id))before.set(id,fresh.get(id));
 const pending=desired.filter(id=>!before.has(id)),known=desired.filter(id=>before.has(id));let next=input.filter(w=>w.id!==savedWatchId);
 if(known.length){const s=scope({type:'projects',ids:known}),group={id:savedWatchId,name:old?.name||'Saved projects',scope:s,createdAt:old?.createdAt||at,reviewedAt:old?.reviewedAt||at,signature:stable(s),baseline:{...(old?.baseline?.news?{news:{at:old.baseline.news.at,items:old.baseline.news.items.filter(r=>wanted.has(r.values.projectId))}}:{}),projects:{at:old?.baseline?.projects?.at||at,items:known.map(id=>before.get(id))}}};const index=input.findIndex(w=>w.id===savedWatchId);if(index<0)next.push(group);else next.splice(index,0,group);}
 return{watches:next,pending,changed:JSON.stringify(next)!==JSON.stringify(input)};
}
function scopeIds(ids){const result=[...new Set((ids||[]).map(x=>txt(x,160)).filter(Boolean))].sort();if(result.length>500)throw Error('Automatic following supports up to 500 saved projects. Existing watches were retained.');return result;}
return{storageKey,savedWatchId,customLimit,limit,maxBytes,labels,scope,sourceOptional,sameArea,preserveSourceBaselines,project,reach,news,infrastructure,site,schedule,near,snapshot,changes,reviewed,groupUpdates,reviewUpdateCard,watch,read,write,parse,stable,cleanRecord,syncBookmarks,
 observeUpdates,isScheduleChange,matchesUpdate,weeklySummary,missingSources,startMissingSources};
});
