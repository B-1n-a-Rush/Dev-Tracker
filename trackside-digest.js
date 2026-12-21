/* Browser-local watches of canonical published data. No emails or automated edits. */
(function(){
'use strict';
const C=window.TracksideDigestCore,G=window.TracksideLandCore,Bus=window.TracksideBusCore,A=window.TracksideLand,api=window.tracksideSupabase;
if(!C||!G||!Bus||!api||!A||typeof map==='undefined')return;
const $=id=>document.getElementById(id),N=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;},P=t=>N('p','land-note',t),B=(text,fn)=>{const e=N('button','land-button',text);e.type='button';e.addEventListener('click',fn);return e;},safeLink=(text,url)=>{const a=N('a','land-link',text);a.href=G.http(url);a.target='_blank';a.rel='noopener noreferrer';return a;},tick=()=>new Promise(r=>setTimeout(r,0)),date=x=>x?new Date(x).toLocaleString():'Not checked';
const dialog=N('dialog','coord-dialog digest-dialog');dialog.id='changeDigest';dialog.setAttribute('aria-labelledby','digestTitle');
dialog.innerHTML='<div class="digest-head"><div><h2 id="digestTitle">Your change digest</h2><p>Published updates since your last review.</p></div><button id="digestClose" class="land-button digest-close" type="button" aria-label="Close change digest">×</button></div><div class="digest-scroll"><div class="digest-actions"><button id="digestAdd" class="land-button" type="button">Add a watch</button><button id="digestSaved" class="land-button" type="button">Watch saved projects</button><button id="digestCheck" class="land-button" type="button">Check live sources</button><button id="digestExport" class="land-button" type="button">Export watches</button><button id="digestImport" class="land-button" type="button">Import watches</button></div><p id="digestMessage" class="digest-message" role="status"></p><div id="digestFormHost" hidden></div><div class="digest-grid"><aside><h3>Your watches</h3><div id="digestWatches" class="digest-watches"></div></aside><section id="digestResults" class="digest-results" aria-label="Changes for selected watch"></section></div><details class="digest-private-note"><summary>How Following works</summary><p>Watches and review history stay in this browser. Export a backup to move them. Following compares published records and approved news between checks and sends no email.</p></details></div>';
document.body.append(dialog);
let watches=[],watchUpdates=[],allUpdates=[],storageError='',selection='',busy=false,generation=0,lastFocus=null,formDirty=false,routeCatalog=[],busNetwork=null,busOptions=[],formSeed=null,filter='all',page=1,followingTab='updates',followingPanels={},savedSyncPromise=null,savedSyncAgain=false;
const results=new Map(),routeMap=new Map(),recordMap=new Map();
let outlineWatchId=null;
const launch=B('Change digest',()=>open());launch.id='digestOpen';launch.classList.add('digest-launch');const badge=N('span','digest-badge');badge.hidden=true;launch.append(badge);
function selectedAreaWatch(seed){
 const scope=C.scope(seed);
 return watches.find(w=>C.stable(w.scope)===C.stable(scope))||watches.find(w=>C.sameArea(w.scope,scope));
}
function context(id,text,target,configurable=false){
 const button=B(text,()=>{
  try{
   const seed=target();
   const existing=configurable&&selectedAreaWatch(seed);
   open(existing?{...seed,projectsOnly:existing.scope.projectsOnly}:seed,{quick:!!existing});
  }catch(e){say(e.message,true);}
 });
 button.classList.add('digest-context-button');
 const host=$(id);
 if(!host)return button;
 window.TracksideOverviewActions.add(host,'follow',button);
 return button;
}
context('stationDetail','Follow this area',()=>{const s=selectedStation();if(!s)throw Error('Select a station first.');return{type:'station',projectsOnly:true,name:s[0]+' Station',geometry:{type:'Point',coordinates:[s[2],s[1]]},radius:stationBufferRadiusMeters};},true);
context('corridorDetail','Follow this area',()=>{const c=selectedCorridor();if(!c)throw Error('Select a route first.');return{type:'route',projectsOnly:true,key:window.TracksideCoordinationCore.routeKey({...c.route,kind:c.kind}),name:c.name,radius:corridorBufferRadiusMeters};},true);
context('studyAreaDetail','Watch this study area',()=>{if(!studyAreaGeometry)throw Error('Draw a study buffer or polygon first.');const s=studyAreaGeometry;if(s.type==='buffer')return{type:'area',name:'My study buffer',geometry:{type:'Point',coordinates:[s.center[1],s.center[0]]},radius:s.radiusMeters};const ring=s.points.map(p=>[p.lng,p.lat]);ring.push([...ring[0]]);return{type:'area',name:'My study area',geometry:{type:'Polygon',coordinates:[ring]},radius:0};});
const busWatch=B('Watch this bus route',()=>{const line=$('busRoute')?.value;if(!line)return;const close=$('closeLocalBusWorkspace');close?.click();if($('localBusWorkspace')?.open)return;open({type:'bus',key:'bus:'+line,name:window.TracksideLocalBus?.network?.data.routes.find(r=>r.line_id===line)?.line_name,basis:'stops',radius:window.TracksideBusProximity.radiusMeters});});
$('busFit')?.after(busWatch);
function savedIds(){return (typeof projects!=='undefined'?projects:[]).filter(p=>p.saved).map(p=>p.id);}
function say(text,error=false){$('digestMessage').textContent=text;$('digestMessage').dataset.error=String(error);}
function read(){try{watches=C.read(localStorage);storageError='';}catch(e){storageError=e.message;watches=[];return;}clearRemovedWatchOutline();}
function commit(next){const saved=C.write(localStorage,next);watches=saved;storageError='';clearRemovedWatchOutline();window.dispatchEvent(new Event('trackside:watches-updated'));}
function mayLeave(){return !formDirty||confirm('Discard the unsaved watch settings?');}
function hideForm(){formDirty=false;formSeed=null;$('digestFormHost').hidden=true;$('digestFormHost').replaceChildren();}
function close(){if(!mayLeave())return;generation++;busy=false;hideForm();dialog.close();lastFocus?.focus?.();}
$('digestClose').addEventListener('click',close);dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
async function open(seed=null,options={}){if(!mayLeave())return;hideForm();lastFocus=document.activeElement;if(!dialog.open)dialog.showModal();read();if(options.tab)selectFollowingTab(options.tab,true);if(storageError){say(storageError,true);render();return;}const opening=generation;await syncSavedProjects();if(!dialog.open||generation!==opening)return;render();if(seed){if(options.quick)await followArea(seed);else await form(seed);return;}if(followingTab==='updates'&&watches.length&&options.refresh!==false)await check(false);else if(!watches.length)say('Save a project or add a watch to establish a baseline. Future published changes will appear in Updates.');}
function routeChoices(){return [...routeCatalog.map(r=>({key:'rapid:'+r.id,name:r.name,geometry:r.geometry,remoteId:r.id,mode:TracksideTransitCatalog.mode(r),kind:TracksideTransitCatalog.existing(r)?'service':'rapid'})),...(typeof railLines==='undefined'?[]:railLines.map(r=>({...r,key:window.TracksideCoordinationCore.routeKey({...r,kind:'rail'}),geometry:window.TracksideCoordinationCore.routeGeometry(r),kind:'rail',mode:'MARTA rail'})))];}
async function ensureRoutes(){const rows=await api.listDigestRoutes();routeCatalog=rows;for(const key of routeMap.keys())if(!key.startsWith('bus:'))routeMap.delete(key);for(const r of routeChoices())routeMap.set(r.key,r);return routeChoices();}
async function ensureBus(){const catalog=await api.listLocalBusNetworks(),meta=catalog.find(n=>n.is_active);if(!meta)throw Error('No active local bus network is available.');const shared=window.TracksideLocalBus?.network;if(busNetwork?.fingerprint!==meta.fingerprint)busNetwork=shared?.fingerprint===meta.fingerprint?shared:await api.getLocalBusNetwork(meta.fingerprint);busNetwork={...busNetwork,...meta,data:busNetwork.data};busOptions=Bus.routes(busNetwork.data,window.TRACKSIDE_BUS_MODE_REFERENCE,busNetwork.mode_overrides).filter(r=>r.mode==='local_bus');for(const key of routeMap.keys())if(key.startsWith('bus:'))routeMap.delete(key);const stopSets=new Map(window.TracksideBusProximity.fromImportedNetwork(busNetwork,window.TRACKSIDE_BUS_MODE_REFERENCE).map(route=>[route.id,route.stops]));
 for(const r of busOptions){const parts=busNetwork.data.directions.filter(d=>d.line_id===r.line_id).flatMap(d=>d.geometry?.type==='LineString'?[d.geometry.coordinates]:d.geometry?.type==='MultiLineString'?d.geometry.coordinates:[]);const stops=[...(stopSets.get(r.line_id)||[])].map(s=>[s.longitude,s.latitude]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 routeMap.set('bus:'+r.line_id,{stopGeometry:stops.length?{type:'MultiPoint',coordinates:stops}:null,key:'bus:'+r.line_id,name:r.line_name,mode:'Local bus',geometry:{type:'MultiLineString',coordinates:parts},kind:'bus'});}return busOptions;}
async function sources(targets,force){
 const spatial=targets.some(w=>w.scope.type!=='projects'&&!w.scope.projectsOnly),at=new Date().toISOString(),groups={};recordMap.clear();
 const tasks={projects:api.listDigestProjects()};
 if(targets.some(w=>!w.scope.projectsOnly))tasks.news=window.TracksideNews.load(force);
 if(spatial||targets.some(w=>w.scope.type==='route'))tasks.routes=ensureRoutes();
 if(spatial){tasks.sr2t=api.listSR2TSites(false);const old=A.loadedAt&&new Date(A.loadedAt).toISOString(),reload=force||!A.loadedAt||Date.now()-Date.parse(A.loadedAt)>300000;tasks.infrastructure=A.loadInfrastructure(reload).then(()=>{if(reload&&old&&old===(A.loadedAt&&new Date(A.loadedAt).toISOString()))throw Error('Infrastructure sources could not be refreshed. Previous baseline retained.');});if(targets.some(w=>w.scope.type==='bus'))tasks.bus=ensureBus();}
 const names=Object.keys(tasks),settled=await Promise.allSettled(Object.values(tasks)),out=Object.fromEntries(names.map((k,i)=>[k,settled[i]]));
 for(const [key,result]of Object.entries(out))if(result.status==='rejected'&&!['projects','sr2t','news'].includes(key))groups['infra:availability_'+key]={ok:false,error:key+': '+result.reason.message,at};
 groups.projects=out.projects.status==='fulfilled'?{ok:true,items:out.projects.value.map(C.project),at}:{ok:false,error:out.projects.reason.message,at};
 if(targets.some(w=>w.scope.type==='reach')){
  const service=window.TracksideReach;
  groups.reach=service?{ok:true,at,items:service.list().map(zone=>C.reach(zone,service.transfers(zone).map(t=>
    t.name+' · '+t.service+' · '+t.stops.map(stop=>stop.join(', ')).join(' / ')),service.service.source))}:
    {ok:false,error:'Reach zone data is unavailable. Previous baselines were retained.',at};
 }
 const byProject=new Map((groups.projects.items||[]).map(p=>[p.id,p]));
 if(out.news)groups.news=out.news.status==='fulfilled'&&groups.projects.ok?{ok:true,items:out.news.value.filter(a=>byProject.has(String(a.project_id))).map(a=>C.news(a,byProject.get(String(a.project_id)))),at}:{ok:false,error:out.news.status==='rejected'?out.news.reason.message:'Published project locations unavailable; coverage baseline retained.',at};
 if(spatial){
  if(out.routes.status==='fulfilled'){try{const schedules=await api.listDigestSchedules(routeCatalog.filter(r=>!TracksideTransitCatalog.existing(r)).map(r=>r.id));groups.schedules={ok:true,items:schedules.map(r=>C.schedule(r,routeCatalog.find(x=>String(x.id)===String(r.route_id)))),at:new Date().toISOString()};}catch(e){groups.schedules={ok:false,error:e.message,at};}}else groups.schedules={ok:false,error:'Published transit routes are unavailable.',at};
  if(out.sr2t.status==='fulfilled'){try{const sites=out.sr2t.value,meta=sites.length?(await api.listLocalBusNetworks()).find(n=>n.is_active):null;if(sites.length&&!meta)throw Error('No active stop reference is available for published SR2T locations.');groups.sr2t={ok:true,items:sites.map(r=>C.site(r,meta?.fingerprint)),at};}catch(e){groups.sr2t={ok:false,error:e.message,at};}}else groups.sr2t={ok:false,error:out.sr2t.reason.message,at};
  const coverage=A.sourceResults||[];for(const r of coverage){ const rows=(A.infrastructureRows||[]).filter(row=>(row.identitySourceId||row.source.id)===r.source.id&&!G.isImportedRapidTransit(row)&&!row.possibleMatches?.length&&!row.longRange);groups['infra:'+r.source.id]={ok:out.infrastructure?.status==='fulfilled'&&r.ok&&!r.truncated,error:out.infrastructure?.status==='rejected'?'Infrastructure refresh failed; previous baseline retained.':r.truncated?'Source is capped; review baseline retained.':r.error||'',items:rows.map(C.infrastructure),at:A.loadedAt?new Date(A.loadedAt).toISOString():at};}
  if(!coverage.length)groups['infra:unavailable']={ok:false,error:'Official infrastructure coverage is unavailable.',at};
 }
 for(const g of Object.values(groups))for(const r of g.items||[])recordMap.set(r.key,r);
 const ownRoutes=new Map(routeMap);return{at:new Date().toISOString(),groups,out,geometryFor(w){if(w.scope.type==='reach'){const zone=window.TracksideReach?.get(w.scope.key);if(!zone)throw Error('This Reach zone is unavailable. Its previous baseline was retained.');return zone.geometry;}if(w.scope.type==='route'&&out.routes?.status==='rejected')throw Error('Published route geometry could not be refreshed; baseline retained.');if(w.scope.type==='bus'&&out.bus?.status==='rejected')throw Error('The local bus network could not be refreshed; baseline retained.');const route=ownRoutes.get(w.scope.key);
 if(w.scope.basis==='stops'&&!route?.stopGeometry)throw Error('No published stops for this route. Your previous baseline was retained.');
 return w.scope.basis==='stops'?route.stopGeometry:route?.geometry;}};
}
let worker=null,workerUnavailable=false,workerId=0;const jobs=new Map();
function getWorker(){if(workerUnavailable||typeof Worker==='undefined')return null;if(worker)return worker;try{worker=new Worker('./trackside-digest-worker.js?v=20261218-permits');worker.onmessage=e=>{const job=jobs.get(e.data.id);if(!job)return;clearTimeout(job.timer);jobs.delete(e.data.id);if(e.data.error)job.reject(Error(e.data.error));else job.resolve(e.data.result);};worker.onerror=()=>{workerUnavailable=true;worker?.terminate();worker=null;for(const job of jobs.values()){clearTimeout(job.timer);job.resolve(null);}jobs.clear();};return worker;}catch{workerUnavailable=true;return null;}}
function areaProjectMatchIds(w,geometry,items){
 const scope=w.scope;
 if(scope.type==='station'){
  const [lng,lat]=scope.geometry.coordinates;
  return items.filter(r=>r.geometry&&map.distance([lat,lng],[r.geometry.coordinates[1],r.geometry.coordinates[0]])<=scope.radius).map(r=>r.id);
 }
 const parts=geometry?.type==='LineString'?[geometry.coordinates]:geometry?.type==='MultiLineString'?geometry.coordinates:[];
 const corridor={route:{lines:parts.map(line=>line.map(([lng,lat])=>[lat,lng]))}};
 return items.filter(r=>r.geometry&&projectCorridorDistance({lat:r.geometry.coordinates[1],lng:r.geometry.coordinates[0]},corridor)<=scope.radius).map(r=>r.id);
}
async function build(w,data){const input={at:data.at,groups:data.groups,geometry:data.geometryFor(w)};
 if(w.scope.type==='reach'&&input.groups.projects?.ok){
  const items=input.groups.projects.items.map(r=>{
   const hit=window.TracksideReachCore.classify(r.geometry,input.geometry);
   if(!hit||(hit.relation==='near'&&!w.scope.includeBoundary))return r;
   const relationship={inside:'Inside mapped zone',boundary:'At zone boundary',near:'Within ¼ mile outside'}[hit.relation];
   return {...r,values:{...r.values,reach_relation:relationship}};
  });
  input.projectMatchIds=items.filter(r=>r.values.reach_relation).map(r=>r.id);
  input.groups={...input.groups,projects:{...input.groups.projects,items}};
 }else if(w.scope.projectsOnly&&input.groups.projects?.ok)input.projectMatchIds=areaProjectMatchIds(w,input.geometry,input.groups.projects.items);
 const active=getWorker();if(active){const result=await new Promise((resolve,reject)=>{const id=++workerId,timer=setTimeout(()=>{jobs.delete(id);reject(Error('The comparison exceeded its time limit. Narrow the watch; its baseline was retained.'));},45000);jobs.set(id,{resolve,reject,timer});try{active.postMessage({id,watch:w,data:input});}catch{clearTimeout(timer);jobs.delete(id);resolve(null);}});if(result)return result;}return C.snapshot(w,input,tick);}
async function check(force=true,targets=watches){if(busy||!targets.length)return;const run=++generation;busy=true;render();say(targets.every(w=>w.scope.projectsOnly)?'Checking published projects in your followed areas…':'Checking published projects, approved coverage, route schedules, SR2T sites and connected infrastructure sources…');try{await window.tracksideAppReady;if(run!==generation)return;const data=await sources(targets,force);for(const w of targets){if(run!==generation)return;try{const current=await build(w,data);if(run!==generation)return;results.set(w.id,current);}catch(e){if(run!==generation)return;results.set(w.id,{error:e.message});}await tick();}if(run===generation)say('Check finished. Opening this digest has not marked any changes as reviewed.');}catch(e){
 if(run===generation){
  // Retain pending updates, but never offer a new baseline from a stale check.
  for(const w of targets){
   const prior=results.get(w.id);
   if(prior)results.set(w.id,{...prior,incomplete:true});
  }
  say('Check failed: '+e.message+'. Stored baselines were retained.',true);
 }
}finally{if(run===generation){busy=false;render();}}}
async function followArea(seed){
 if(busy)return;
 const scope=C.scope(seed),same=w=>scope.type==='bus'?w.scope.type==='bus'&&w.scope.key===scope.key:C.stable(w.scope)===C.stable(scope);
 const duplicate=watches.find(same);
 filter='all';page=1;selectFollowingTab('updates',true);
 if(duplicate){selection=duplicate.id;render();await check(false,[duplicate]);return;}
 const run=++generation;
 busy=true;render();say('Checking the published projects in this area…');
 try{
  await window.tracksideAppReady;
  if(run!==generation)return;
  if(watches.filter(w=>w.id!==C.savedWatchId).length>=C.customLimit)throw Error('This browser supports '+C.customLimit+' custom watches, plus automatic saved projects.');
  const w={id:crypto.randomUUID(),name:seed.name,scope,createdAt:new Date().toISOString(),baseline:{}};
  const current=await build(w,await sources([w],false));
  if(run!==generation)return;
  if(!current.groups.projects?.ok)throw Error('Published projects could not be checked. Retry to start following this area.');
  const latest=C.read(localStorage),existing=latest.find(same);
  if(existing){
   watches=latest;selection=existing.id;results.delete(existing.id);
   say('You already follow this area. Check for updates to compare it with your saved baseline.');
   return;
  }
  commit([...latest,C.reviewed(w,current)]);
  results.set(w.id,current);selection=w.id;
  const count=current.groups.projects.items.length;
  say('Area followed. '+count+' current project'+(count===1?' forms':'s form')+' your starting baseline.');
 }catch(e){if(run===generation)say(e.message,true);}
 finally{if(run===generation){busy=false;render();}}
}
function startMissing(requests){
 if(busy||storageError)return;
 try{
  const next=C.startMissingSources(C.read(localStorage),requests);
  if(next.updated)commit(next.watches);
  else read();
  render();
  say(next.updated?'Started tracking new sources for '+next.updated+(next.updated===1?' watch.':' watches.')+' Pending updates are unchanged.':'These sources are already being tracked.');
 }catch(error){say(error.message,true);}
}
function sourceTitle(key){
 const names={projects:'Development',news:'Approved news',sr2t:'Safe Routes to Transit',schedules:'Route schedules',reach:'Reach zones',overlaps:'Schedule overlaps'};
 return names[key]||(A.sourceResults||[]).find(r=>'infra:'+r.source.id===key)?.source.name||key;
}
function offerMissingSources(root,targets){
 if(busy||storageError)return;
 const ready=[];
 for(const watch of targets){
  const current=results.get(watch.id),groups=C.missingSources(watch,current);
  if(groups.length)ready.push({watch,current,groups});
 }
 if(!ready.length)return;
 const box=N('section','digest-new-sources');
 const details=N('details');
 details.append(N('summary','',ready.length===1?'New sources for '+ready[0].watch.name:'New sources for '+ready.length+' watches'));
 const list=N('ul');
 for(const {watch,groups} of ready){
  const row=N('li');
  row.append(N('strong','',watch.name),N('span','',groups.map(sourceTitle).join(' · ')));
  list.append(row);
 }
 details.append(list);
 const start=B(ready.length===1?'Start tracking new sources':'Start tracking for all '+ready.length+' watches',()=>startMissing(ready));
 box.append(details,P('Use the latest complete check as the starting point for new sources only. Pending updates and review history stay unchanged.'),start);
 root.append(box);
}
function selectedWatch(){return watches.find(w=>w.id===selection);}
function delta(w){const r=results.get(w.id);return r&&!r.error?C.changes(w,r):null;}
const observationKey='trackside-following-observed-v1';
let observations=new Map(),observationWarning=false;
function firstSeen(){
 if(storageError||busy)return;
 const today=window.TracksideInfrastructureDates.atlantaDay();
 try{
  const saved=localStorage.getItem(observationKey);
  if(saved)observations=new Map(JSON.parse(saved));
  observations=C.observeUpdates(watchUpdates,observations,today);
  const json=JSON.stringify([...observations]);
  if(json.length>240000)throw Error('Too many pending comparisons');
  if(saved!==json&&watches.length)localStorage.setItem(observationKey,json);
  else if(!watches.length&&saved)localStorage.removeItem(observationKey);
  observationWarning=false;
 }catch{
  observations=C.observeUpdates(watchUpdates,observations,today);
  observationWarning=true;
 }
}
function render(){
 for(const id of ['digestAdd','digestSaved','digestCheck','digestImport'])$(id).disabled=busy||!!storageError||id==='digestCheck'&&!watches.length;$('digestExport').disabled=!watches.length||!!storageError;$('digestImport').disabled=busy;
 const list=$('digestWatches');list.replaceChildren();
 if(selection&&!selectedWatch())selection='';
 watchUpdates=watches.map(watch=>({watch,delta:delta(watch)}));
 firstSeen();
 allUpdates=C.groupUpdates(watchUpdates);
 allUpdates.sort((a,b)=>(b.change.observedDay||0)-(a.change.observedDay||0));
 if(!watches.length)list.append(P('No watches yet. Save a project, or choose Add a watch to follow a station, route or drawn study area.'));
 else list.append(watchButton('','All watches','All pending updates',allUpdates.length));
 for(const {watch:w,delta:d} of watchUpdates){
  const count=d?.items.length||0;
  const summary=scopeLabel(w.scope)+' · '+(results.get(w.id)?count+' '+(count===1?'update':'updates'):'check needed');
  list.append(watchButton(w.id,w.name,summary,d?count:null));
 }
 badge.textContent=String(allUpdates.length);badge.hidden=!allUpdates.length;renderFollowingTab();window.TracksideDigestMapReview?.refresh();
}
function watchButton(id,title,summary,count){
 const b=B('',()=>{if(!mayLeave())return;hideForm();selection=id;filter='all';page=1;render();});
 b.className='digest-watch';b.setAttribute('aria-pressed',String(id===selection));
 b.append(N('strong','',title));
 b.title=summary;
 if(count!=null)b.append(N('span','digest-watch-count',String(count)));
 else b.append(N('small','','Check needed'));
 b.setAttribute('aria-label',title+' · '+(count!=null?count+' pending':'Check needed'));
 return b;
}
function watchedStationName(scope){
 if(scope.type!=='station')return '';
 const coordinates=scope.geometry?.coordinates;
 if(!coordinates)return '';
 const [lng,lat]=coordinates;
 return railStations.find(([,y,x])=>x===lng&&y===lat)?.[0]||window.TracksideRailGeometry?.previousStationNames?.[coordinates.join(',')]||'';
}
function radiusLabel(radius){const miles=radius/1609.344;return miles===.25?'¼ mile':miles===.5?'½ mile':miles===1?'1 mile':miles.toLocaleString('en-US',{maximumFractionDigits:2})+' mi';}
function watchCoverage(s){
 if(s.type==='reach')return 'Development, zone boundary and transfers';
 if(s.type==='projects')return 'Development and approved news';
 return s.projectsOnly?'Development projects':'Development and infrastructure';
}
function scopeLabel(s){
 let area;
 if(s.type==='reach')area='Reach zone '+s.key+' · '+(s.includeBoundary?'Zone and nearby projects (¼ mile outside)':'Zone boundary');
 else if(s.type==='projects')area=s.ids.length+' selected project'+(s.ids.length===1?'':'s');
 else if(s.type==='area')area=s.geometry.type==='Polygon'?'Drawn study polygon':radiusLabel(s.radius)+' study buffer';
 else if(s.type==='bus')area='Local bus route · '+radiusLabel(s.radius)+(s.basis==='stops'?' from served stops':' from the route line');
 else area=(s.type==='route'?'Transit route':'Station')+' · '+radiusLabel(s.radius)+' proximity';
 return area+' · '+watchCoverage(s);
}
function showValue(value,key,before=false){if(key==='reach_boundary'&&value)return before?'Previous imported boundary':'Updated imported boundary';if(value===null||value===undefined||value==='')return 'Not supplied';if(key==='location'&&typeof value==='string')return before?'Previously recorded geometry':'Updated published geometry';if(key==='start'||key==='finish')return G.dateLabel(value);if(typeof value==='number')return value.toLocaleString();if(key==='windows'&&Array.isArray(value))return value.map(windowDescription).join('\n');if(Array.isArray(value))return value.map(v=>typeof v==='object'?Object.entries(v).filter(([,x])=>x!==''&&x!==null).map(([k,x])=>k+': '+x).join(' · '):String(v)).join('\n')||'None recorded';if(typeof value==='object')return JSON.stringify(value);return String(value);}
function typeName(type){return {reach:'MARTA Reach zone',project:'Development',infrastructure:'Infrastructure',schedule:'Transit schedule',sr2t:'SR2T',news:'Approved coverage',overlap:'Potential simultaneous window'}[type]||type;}
function card(change,w,{mapReview=false,watchNames=null,review=()=>ack(w,[change.key])}={}){const r=change.record,el=N('article','digest-card');const area=w.scope.projectsOnly&&r.type==='project';
 const projectReason=change.kind==='left-area'?'No longer matches this area':['new-record','new-in-watch'].includes(change.kind)?'New to this area':change.fields.some(f=>f.key==='status')?'Status changed':'Project details changed';
 el.append(N('div','digest-kind',area?projectReason:typeName(r.type)+' · '+({'new-record':'New published record','new-in-watch':'New in this watch','new-overlap':'New potential overlap','new-coverage':'Newly available approved article',updated:'Published values changed'}[change.kind])),N('h4','',r.title));
 if(watchNames){
  const matches=N('ul','digest-matching-watches');
  matches.setAttribute('aria-label','Matching watches');
  for(const name of watchNames)matches.append(N('li','',name));
  el.append(matches);
 }
 if(area&&w.scope.type==='reach'&&r.values.reach_relation)el.append(N('p','project-match-reason',r.values.reach_relation+' · Published project pin'));
 if(area&&w.scope.type!=='reach'&&change.kind!=='left-area'&&(!watchNames||watchNames.length===1)){
  const title=w.scope.type==='route'?routeMap.get(w.scope.key)?.name:watchedStationName(w.scope);
  el.append(N('p','project-match-reason','Within '+radiusLabel(w.scope.radius)+' of '+(title?(w.scope.type==='station'?title+' Station':title):w.name)));
 }
 if(change.fields.length){const table=N('table'),head=N('tr');for(const t of ['Field','Previously seen','Current published'])head.append(N('th','',t));const thead=N('thead');thead.append(head);table.append(thead);const tbody=N('tbody');for(const f of change.fields){const tr=N('tr');tr.append(N('td','',f.label),N('td','',showValue(f.before,f.key,true)),N('td','',showValue(f.after,f.key)));tbody.append(tr);}table.append(tbody);el.append(table);}else{for(const key of r.type==='overlap'?['start','finish','certainty','basis']:['status','units','phase','start','finish','basis'])if(r.values[key]!==undefined&&r.values[key]!=='')el.append(P(C.labels[key]+': '+showValue(r.values[key],key)));if(r.type==='infrastructure'&&r.values.windows)el.append(P(showValue(r.values.windows,'windows')));}
 el.append(N('p','digest-meta','Observed in the check at '+date(change.checkedAt)+'. The exact change time may be between source checks.'));
 if(r.type==='news')el.append(P(r.values.projectName),N('p','news-meta',r.values.publisher+' · '+(r.values.published?new Date(r.values.published).toLocaleDateString():'Publication date unknown')),P('Approved coverage; this article does not establish a change to the project’s published facts.'));
 const actions=N('div','digest-actions');if(r.type!=='overlap'){if(!mapReview)actions.append(B(r.type==='project'?'Open project':'Open record',()=>openRecord(r,w)));}else{for(const key of r.values.members||[]){const member=recordMap.get(key);if(member)actions.append(B('Open '+member.title,()=>openRecord(member,w)));}if(routeMap.has(w.scope.key))actions.append(B('Open coordination view',()=>openCoordination(w)));}
 if(G.http(r.url))actions.append(safeLink('Source ↗',r.url));const mark=B(watchNames?.length>1?'Mark reviewed in '+watchNames.length+' watches':'Mark this reviewed',review);mark.disabled=busy;actions.append(mark);el.append(actions);return el;
}
function renderResult(w){const root=$('digestResults');root.replaceChildren();if(!w&&watches.length){renderAllWatches(root);return;}if(!w){const e=N('div','digest-empty');e.append(N('h3','','Follow the places that matter'),P('Watch a station, route, Reach zone or study area. Return here to compare current published values with your reviewed baseline.'),P('A first watch establishes a starting point; it does not label every existing project as new.'));root.append(e);return;}
 root.append(N('h3','',w.name),P(scopeLabel(w.scope)),N('p','digest-meta','Watch started '+date(w.createdAt)+'. Last review action '+date(w.reviewedAt)+'.'));
 const actions=N('div','digest-actions');actions.append(B('Manage this watch',()=>selectFollowingTab('manage')));if(w.scope.type!=='projects')actions.append(B('Show watched area',()=>showArea(w)));root.append(actions);
 const current=results.get(w.id),d=watchUpdates.find(item=>item.watch.id===w.id)?.delta;if(!current){root.append(P('Choose Check live sources to compare against this watch’s saved baseline.'));return;}if(current.error){root.append(N('p','digest-warning',current.error));return;}
 if(w.scope.projectsOnly&&!current.groups.projects?.ok){root.append(N('p','digest-warning','Published projects could not be checked. Your last reviewed baseline was retained.'));return;}
 if(d.coverageChanged){const reset=B('Use updated coverage & start baseline',()=>ack(w));reset.disabled=busy;root.append(N('p','digest-warning','This watch’s coverage changed. Counts from different alignments, areas or selections are not comparable. Inspect the updated coverage, then deliberately establish a new baseline.'),reset);return;}
 if(w.scope.projectsOnly&&w.scope.type!=='reach'&&d.items.length&&window.TracksideDigestMapReview&&$('workspacePanel')){const review=B('Review on map',()=>openMapReview(w.id));review.disabled=busy;actions.prepend(review);}
 const header=N('div','digest-filterbar');header.append(N('strong','',d.items.length+(w.scope.projectsOnly?' project changes':' changed records')));if(!w.scope.projectsOnly)root.append(filterBar(w,d.items));const markAll=B('Mark all available updates reviewed',()=>ack(w));markAll.disabled=busy;header.append(markAll);root.append(header);
 if(d.errors.length)root.append(N('p','digest-warning',coverageWarning(d.errors)));
 if(d.initial.length)offerMissingSources(root,[w]);
 if(d.missing)root.append(P(d.missing+' previously seen records are absent from the current covered selection. This does not establish completion, cancellation or removal from the source.'));
 const today=window.TracksideInfrastructureDates.atlantaDay();
 const visible=d.items.filter(c=>w.scope.projectsOnly||C.matchesUpdate(c,filter,today));if(!visible.length){const empty=N('div','digest-empty');empty.append(N('h3','',d.errors.length?'Some sources could not be compared':d.initial.length?'No matching updates from available checks':filter==='all'?'You’re up to date with available checks':'No changes of this type'),P(d.initial.length?'Only sources with a complete check can be added.':'A check does not mark records reviewed. Net field changes will stay here until you mark them reviewed.'));root.append(empty);}for(const c of visible.slice(0,page*35))root.append(feedCard({change:c,watches:[w]},w));if(visible.length>page*35)root.append(B('Show more changes',()=>{page++;renderResult(w);}));
 renderCoverage(root,current.groups.news,w);
 const inventory=N('details','digest-inventory');inventory.append(N('summary','','Preview watched published records'));let count=0;for(const[group,g]of Object.entries(current.groups))if(g.ok&&group!=='overlaps')for(const r of g.items){if(count++<100)inventory.append(P(typeName(r.type)+' · '+r.title));}inventory.append(P(count+' records in available source groups'+(count>100?' · first 100 listed':'')+'.'));root.append(inventory);
 const coverage=N('details','digest-coverage');coverage.append(N('summary','','Check coverage & limits'));for(const[group,g]of Object.entries(current.groups))coverage.append(P(group+' · '+(g.ok?g.items.length+' matched records · data retrieved '+date(g.at)+(g.partial?' · '+g.error:''):g.error)));
 if(w.scope.projectsOnly){root.append(coverage);return;}
 coverage.append(P('Infrastructure inventories may be incomplete. Long-range plans and possible duplicate imports are excluded. Missing locations cannot be assigned to an area. Potential simultaneous windows use complete construction-phase dates within the coming five years; project-context dates and missing endpoints are excluded. A shared route or area does not establish physical overlap, a detour or a service interruption.'));if(w.scope.type==='bus')coverage.append(P('Local bus geometry comes from the active imported network. Its operational verification status is '+(busNetwork?.verification_status||'unavailable')+'; modes use the existing verified code/name reference.'));root.append(coverage);
}
const dayLabel=day=>new Date(day).toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric'});
function formatWeek({start,end}){
 return new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'}).formatRange(new Date(start),new Date(end-86400000));
}
function showWeek(root,today){
 const summary=C.weeklySummary(allUpdates,today);
 const heading=N('div','digest-week');
 heading.append(N('h3','','This week'),N('span','',formatWeek(summary)));
 root.append(heading);
 const n=summary.updates,w=summary.watches;
 let line=n+' pending update'+(n===1?'':'s')+' first seen this week';
 if(w)line+=' across '+w+(w===1?' watch':' watches');
 line+='.';
 if(summary.schedules)line+=' '+summary.schedules+' schedule change'+(summary.schedules===1?'':'s')+'.';
 if(summary.upcoming)line+=' '+summary.upcoming+' with starts in the next 90 days.';
 const earlier=allUpdates.length-n;
 if(earlier)line+=' '+earlier+' earlier update'+(earlier===1?'':'s')+' pending.';
 root.append(N('p','digest-week-summary',busy?'Checking watches…':line));
 if(observationWarning)root.append(N('p','digest-warning','This browser could not save first-seen dates. Weekly counts may reset on reload.'));
}
function filterBar(w,items){
 const bar=N('div','digest-quick-filters');
 bar.setAttribute('role','group');bar.setAttribute('aria-label','Filter updates');
 const options=[['all','All '+items.length],['project','Development'],['schedule-change','Schedule changes'],
  ['new-infrastructure','New infrastructure'],['upcoming','Upcoming work']];
 const pick=key=>{
  filter=key;page=1;renderResult(w);
  $('digestResults').querySelector('[data-update-filter][aria-pressed=true],.digest-quick-filters select')?.focus({preventScroll:true});
 };
 for(const [key,label] of options){
  const item=B(label,()=>pick(key));
  item.dataset.updateFilter=key;
  item.setAttribute('aria-pressed',String(filter===key));
  bar.append(item);
 }
 const kinds=N('select');kinds.setAttribute('aria-label','Digest record type');
 for(const [value,label] of [['','More types'],['news','Approved coverage'],['infrastructure','All infrastructure'],['schedule','Transit schedules'],['sr2t','SR2T'],['overlap','Potential overlaps'],['reach','Reach zones']])kinds.add(new Option(label,value));
 kinds.value=options.some(([key])=>key===filter)?'':filter;
 kinds.addEventListener('change',()=>pick(kinds.value||'all'));
 bar.append(kinds);
 if(filter==='upcoming')bar.append(P('Updates with a published start in the next 90 days. Permit windows do not confirm field work.'));
 if(filter==='new-infrastructure')bar.append(P('Infrastructure newly seen in a watch. A project may have been published earlier.'));
 return bar;
}
function windowDescription(win){
 const text=[win.start?G.dateLabel(win.start):'Start unknown',win.finish?G.dateLabel(win.finish):'Finish unknown'].join(' – ');
 if(win.scope==='permit')return 'Permit window · '+text+' · Field work unconfirmed';
 const label=win.scope==='construction'?(win.phase||'Construction'):'Project dates, construction unconfirmed';
 return label+' · '+text+' · '+(win.certainty||'Certainty unknown');
}
function timingChange(field){
 if(field.key!=='windows'||field.before?.length!==1||field.after?.length!==1)return field;
 const old=field.before[0],next=field.after[0];
 if(old.scope!==next.scope||next.scope==='project-context')return field;
 const keys=['start','finish'].filter(k=>old[k]!==next[k]);
 if(keys.length!==1)return field;
 const key=keys[0],end=key==='start'?'start':'finish';
 const label=next.scope==='permit'?'Permit '+end+' (work unconfirmed)':(next.certainty==='confirmed'?'Confirmed ':'Estimated ')+end;
 return {key,label,before:old[key],after:next[key]};
}
function feedCard(entry,w){
 const {change:c,watches:matches}=entry,r=c.record,v=r.values;
 const el=N('article','digest-feed-row'),body=N('div','digest-feed-body');
 const names=w?[]:matches.map(m=>m.name);
 const kind=C.isScheduleChange(c)?'Schedule change':C.matchesUpdate(c,'new-infrastructure')?'New infrastructure':typeName(r.type);
 const meta=[kind,...names,c.observedDay?'First seen '+dayLabel(c.observedDay):''].filter(Boolean);
 body.append(N('div','digest-feed-type',meta.join(' · ')),N('h4','',r.title));
 const priority=['windows','start','finish','status','units','phase'];
 const first=priority.map(key=>c.fields.find(x=>x.key===key)).find(Boolean)||c.fields[0];
 const field=first&&timingChange(first);
 if(field){
  const line=N('p','digest-change-line');
  const format=(value,prior)=>showValue(value,field.key,prior);
  line.append(document.createTextNode(field.label+' · '+format(field.before,true)+' → '),N('strong','',format(field.after,false)));
  body.append(line);
 }else if(v.windows?.length)body.append(N('p','digest-change-line',showValue(v.windows,'windows')));
 else{
  const reason={'new-record':'New published record','new-in-watch':'New in this watch','new-coverage':'New approved article','new-overlap':'Potential simultaneous work','left-area':'No longer in this area'}[c.kind];
  body.append(N('p','digest-change-line',[reason,v.status||v.phase,v.start&&G.dateLabel(v.start),v.finish&&G.dateLabel(v.finish)].filter(Boolean).join(' · ')));
 }
 const review=w?()=>ack(w,[c.key]):()=>ackUpdateCard(entry);
 const detail=card(c,w||matches[0],{review,watchNames:names.length>1?names:null});
 const mark=detail.querySelector('.digest-actions button:last-child');
 mark.classList.add('digest-reviewed');
 if(matches.length===1)mark.textContent='Reviewed';
 mark.setAttribute('aria-label','Mark '+r.title+' reviewed'+(matches.length>1?' in '+matches.length+' watches':''));
 const expand=N('details','digest-more');
 expand.append(N('summary','',c.fields.length>1?'Details · '+c.fields.length+' changes':'Details & source'),detail);
 body.append(expand);
 el.append(body,mark);
 return el;
}
function coverageWarning(errors){
 const groups=new Set(errors.map(e=>e.group));
 const affected=(A.sourceResults||[]).filter(r=>groups.has('infra:'+r.source.id));
 const named=window.TracksideInfrastructureCache?.warning(affected);
 const count=groups.size===1?'1 source check is incomplete.':groups.size+' source checks are incomplete.';
 return [named,count,'Previous comparisons are preserved. Use Check for updates to retry.'].filter(Boolean).join(' ');
}
function renderAllWatches(root){
 const today=window.TracksideInfrastructureDates.atlantaDay();
 showWeek(root,today);
 root.append(filterBar(null,allUpdates));
 offerMissingSources(root,watches);
 const pending=watchUpdates.filter(({delta:d})=>!d||d.coverageChanged||d.errors.length||d.initial.length).length;
 const review=watchUpdates.filter(({watch,delta:d})=>!d||d.coverageChanged||d.errors.length||d.initial.length>C.missingSources(watch,results.get(watch.id)).length).length;
 if(review&&!busy){
  const errors=watchUpdates.flatMap(({delta})=>delta?.errors||[]);
  const info=errors.length?coverageWarning(errors):'Select a watch for details.';
  root.append(N('p','digest-warning',review+' '+(review===1?'watch needs':'watches need')+' a check or coverage review. '+info));
 }
 const entries=allUpdates.filter(({change})=>C.matchesUpdate(change,filter,today));
 if(!entries.length){
  const empty=N('div','digest-empty');
  empty.append(P(busy?'Waiting for the latest checks…':pending?'No matching updates from available checks.':filter==='all'?'You’re up to date.':'No changes of this type.'));
  root.append(empty);
 }
 for(const entry of entries.slice(0,page*35)){
  root.append(feedCard(entry));
 }
 if(entries.length>page*35)root.append(B('Show more changes',()=>{page++;renderResult();}));
}
function renderCoverage(root,group,w){
 if(!group?.ok)return;
 const groups=new Map();for(const r of group.items){const key=r.values.projectId;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);}
 const details=N('details','coverage-groups');details.append(N('summary','',`Approved coverage · ${groups.size} project${groups.size===1?'':'s'} · ${group.items.length} article${group.items.length===1?'':'s'}`),P('Approved news by project. Newly approved articles also appear in Updates.'));
 let shown=0;for(const rows of [...groups.values()].sort((a,b)=>Math.max(...b.map(r=>Date.parse(r.values.published)||0))-Math.max(...a.map(r=>Date.parse(r.values.published)||0)))){
 const item=N('article','coverage-project'),title=N('h4','',rows[0].values.projectName);item.append(title,B('View project',()=>openRecord(rows[0],w)));rows.sort((a,b)=>(Date.parse(b.values.published)||0)-(Date.parse(a.values.published)||0));
 const articles=N('div');for(const r of rows){const link=safeLink(r.title,r.url);link.classList.add('coverage-article');articles.append(link,N('p','news-meta',(r.values.publisher||'Publisher not supplied')+' · '+(r.values.published?new Date(r.values.published).toLocaleDateString():'Publication date unknown')));}
 if(rows.length>1){const more=N('details');more.append(N('summary','',rows.length+' articles'),articles);item.append(more);}else item.append(articles);
 item.hidden=shown++>=5;details.append(item);}
 if(groups.size>5){const more=B('Show all covered projects',()=>{details.querySelectorAll('article[hidden]').forEach(e=>e.hidden=false);more.remove();});details.append(more);}root.append(details);
}
function ack(w,keys=null,report=say){if(busy)return;if(w.id===C.savedWatchId&&savedSyncPromise){say('Saved-project following is refreshing. Review updates after it finishes.');return;}try{const current=results.get(w.id);if(!current||current.error)throw Error('Check sources before marking changes reviewed.');const changed=C.reviewed(w,current,keys);commit(watches.map(x=>x.id===w.id?changed:x));render();report(keys?'Update marked reviewed.':'Available records reviewed. Incomplete source baselines were preserved.');}catch(e){report(e.message,true);}}
function ackUpdateCard(entry){
 if(busy)return;
 if(savedSyncPromise&&entry.watches.some(w=>w.id===C.savedWatchId)){
  say('Saved-project following is refreshing. Review updates after it finishes.');
  return;
 }
 try{
  commit(C.reviewUpdateCard(C.read(localStorage),results,entry));
  render();
  const count=entry.watches.length;
  say(count>1?'Update marked reviewed in '+count+' watches.':'Update marked reviewed.');
 }catch(e){say(e.message,true);}
}
function openMapReview(id){
 const w=watches.find(watch=>watch.id===id),compare=window.TracksideDigestMapReview;
 if(!w?.scope.projectsOnly||busy||!delta(w)?.items.length||!compare)return;
 close();
 if(window.TracksideWorkspacePreview?.activate('review')!==true)return;
 compare.open({
  label:radiusLabel(w.scope.radius)+(w.scope.type==='route'?' from the alignment · approximate shading':' station buffer'),
  read(){
   const watch=watches.find(entry=>entry.id===id);
   return{watch,current:results.get(id),changes:watch&&delta(watch),busy};
  },
  card(change){
   const watch=watches.find(entry=>entry.id===id);
   return card(change,watch,{mapReview:true,review:()=>ack(watch,[change.key],compare.message)});
  },
  back(){
   window.TracksideWorkspacePreview.activate('explore');
   $('workspaceFollowing')?.focus({preventScroll:true});
   selection=id;filter='all';page=1;
   open(null,{tab:'updates',refresh:false});
  }
 });
}
function renameWatch(w){const name=prompt('Watch name',w.name);if(name===null)return;if(!name.trim())return say('Enter a name for this watch.',true);try{commit(watches.map(x=>x.id===w.id?{...x,name:name.trim().slice(0,100)}:x));render();}catch(e){say(e.message,true);}}
function removeWatch(w){if(w.id===C.savedWatchId){selectFollowingTab('saved');return;}if(!confirm('Remove the watch “'+w.name+'” from this browser? Public records and saved projects stay unchanged.'))return;try{commit(watches.filter(x=>x.id!==w.id));results.delete(w.id);selection='';render();say('Watch removed from this browser.');}catch(e){say(e.message,true);}}
function openRecord(r,w){if(r.type==='reach'){close();window.TracksideReach?.open(r.id);}else if(r.type==='news'){close();window.TracksideWorkspacePreview?.activate('explore');setPage('explore');show(r.values.projectId);}else if(r.type==='project'){close();window.TracksideWorkspacePreview?.activate('explore');setPage('explore');show(r.id);}else if(r.type==='sr2t'){close();window.TracksideSR2T?.open(false,r.id);}else if(r.type==='schedule')openCoordination({...w,scope:{type:'route',key:'rapid:'+r.id,radius:804.672}});else{const row=A.infrastructureRows.find(x=>x.id===r.id);if(!row)return say('Refresh infrastructure sources to reopen this record.',true);close();A.focusInfrastructure(row);}}
function openCoordination(w){const r=routeMap.get(w.scope.key);if(r?.kind==='bus'){close();window.TracksideLocalBus.open(false,w.scope.key.slice(4));}else if(r){close();window.TracksideCoordination.open(r);}else say('Choose a watched transit route to open its coordination timeline. The source records remain available in this digest.');}
const highlight=L.featureGroup();
function clearWatchedAreaOutline(){
 outlineWatchId=null;
 highlight.clearLayers();
}
function clearRemovedWatchOutline(){
 if(outlineWatchId&&!watches.some(watch=>watch.id===outlineWatchId))clearWatchedAreaOutline();
}
const clearArea=B('Clear outline',()=>{
 const hadFocus=document.activeElement===clearArea;
 clearWatchedAreaOutline();
 if(hadFocus)map.getContainer().focus({preventScroll:true});
});
clearArea.id='digestClearOutline';
clearArea.title='Clear watched-area outline';
clearArea.hidden=true;
const outlineControl=L.control({position:'topleft'});
outlineControl.onAdd=()=>{
 L.DomEvent.disableClickPropagation(clearArea);
 L.DomEvent.disableScrollPropagation(clearArea);
 return clearArea;
};
outlineControl.addTo(map);
highlight.on('layeradd layerremove',()=>{clearArea.hidden=highlight.getLayers().length===0;});
function restoreExploreArea(scope){
 if(scope.type==='station'){
  const [lng,lat]=scope.geometry.coordinates;
  const station=railStations.find(([,y,x])=>x===lng&&y===lat);
  const radius=[...stationRadiusFilter.options].find(o=>Number(o.value)*1609.344===scope.radius);
  if(!station||!radius)return false;
  stationRadiusFilter.value=radius.value;updateStationBufferRadius();
  stationSelect.value=station[0];handleStationSelection();return true;
 }
 if(scope.type==='route'&&scope.radius===corridorBufferRadiusMeters){
  const route=routeMap.get(scope.key);
  const option=[...corridorSelect.options].find(o=>o.value===route?.kind+':'+route?.name);
  if(!option)return false;
  corridorSelect.value=option.value;handleCorridorSelection();return true;
 }
 return false;
}
function showArea(w){
 if(w.scope.type==='reach'){close();window.TracksideReach?.open(w.scope.key);return;}
 if(w.scope.projectsOnly&&(w.scope.type==='station'||routeMap.has(w.scope.key))){
  close();
  window.TracksideWorkspacePreview?.activate('explore');
  setPage('explore');
  clearWatchedAreaOutline();
  if(restoreExploreArea(w.scope))return;
 }
 const route=routeMap.get(w.scope.key);
 const geometry=w.scope.basis==='stops'?route?.stopGeometry:['route','bus'].includes(w.scope.type)?route?.geometry:w.scope.geometry;
 if(!geometry)return say('Check for updates to load the current route geometry.',true);
 clearWatchedAreaOutline();
 if(!map.hasLayer(highlight))highlight.addTo(map);
 const layer=geometry.type==='MultiPoint'
  ?L.featureGroup(geometry.coordinates.map(([lng,lat])=>L.circle([lat,lng],{radius:w.scope.radius,color:'#174a83',weight:1,opacity:.5,fillOpacity:.035,interactive:false})))
  :geometry.type==='Point'
  ?L.circle([geometry.coordinates[1],geometry.coordinates[0]],{radius:w.scope.radius,color:'#174a83',weight:3,fillOpacity:.08})
  :L.geoJSON(geometry,{style:{color:'#174a83',weight:5,fillOpacity:.08}});
 outlineWatchId=w.id;
 layer.addTo(highlight);
 if(dialog.open)close();
 setPage('explore');
 map.fitBounds(layer.getBounds(),{padding:[35,35],maxZoom:15});
}
async function form(seed={}){
 if(storageError||busy)return;if(!mayLeave())return;hideForm();selectFollowingTab('manage',true);formSeed=structuredClone(seed);const host=$('digestFormHost');host.hidden=false;const el=N('form','digest-form');el.id='digestWatchForm';el.append(N('h3','',seed.editWatchId?'Adjust watch':'Add a watch'),P('The first successful check establishes a baseline. Only later net changes are flagged.'));
 const grid=N('div','digest-form-grid'),name=N('input'),type=N('select'),target=N('select'),radius=N('select'),includeBoundary=N('input'),includeInfrastructure=N('input');includeInfrastructure.type='checkbox';includeInfrastructure.checked=seed.projectsOnly!==true;includeInfrastructure.id='digestWatchInfrastructure';includeBoundary.type='checkbox';includeBoundary.checked=seed.includeBoundary===true;name.id='digestWatchName';name.maxLength=100;name.required=true;name.value=seed.name||'';type.id='digestWatchType';target.id='digestWatchTarget';radius.id='digestWatchRadius';for(const[v,t]of [['station','Station'],['route','High-capacity / rail route'],['bus','Local bus route'],['reach','MARTA Reach zone'],['projects','Selected / saved projects'],['area','Current drawn study area']])type.add(new Option(t,v));type.value=seed.type||'station';for(const[v,t]of [['402.336','¼ mile'],['804.672','½ mile'],['1609.344','1 mile']])radius.add(new Option(t,v));radius.value=String(seed.radius??(type.value==='bus'?window.TracksideBusProximity.radiusMeters:804.672));if(!radius.value&&seed.radius!==undefined){radius.add(new Option((seed.radius/1609.344).toFixed(2)+' miles',String(seed.radius)));radius.value=String(seed.radius);}
 const basis=N('select');
 basis.id='digestBusBasis';
 basis.add(new Option('Served stops','stops'));
 basis.add(new Option('Route line','alignment'));
 basis.value=seed.editWatchId&&seed.type==='bus'&&!seed.basis?'alignment':'stops';
 function field(title,input){const l=N('label','',title);if(input.type==='checkbox'){l.classList.add('digest-form-checkbox');l.prepend(input);}else l.append(input);grid.append(l);return l;}field('Watch name',name);field('What to watch',type);const targetLabel=field('Station or route',target),basisLabel=field('Measure from',basis),radiusLabel=field('Proximity distance',radius),boundaryLabel=field('Include nearby projects (up to ¼ mile outside)',includeBoundary);
 const infrastructureLabel=field('Include nearby infrastructure',includeInfrastructure);
 const hint=P(''),coverage=P('');
 coverage.id='digestWatchCoverage';
 coverage.setAttribute('aria-live','polite');
 includeInfrastructure.setAttribute('aria-describedby',coverage.id);
 el.append(grid,coverage,hint);
 function describeWatch(){
  infrastructureLabel.hidden=!C.sourceOptional(type.value);
  const projectsOnly=C.sourceOptional(type.value)&&!includeInfrastructure.checked;
  const label=watchCoverage({type:type.value,projectsOnly});
  coverage.textContent='Tracks '+label.toLowerCase()+(label==='Development and infrastructure'?' plus available transit schedules, approved news and Safe Routes to Transit updates.':'.');
 }
 includeInfrastructure.addEventListener('change',describeWatch);if(seed.editWatchId&&seed.type==='area')el.append(B('Use current drawn study area',()=>{if(!studyAreaGeometry){hint.textContent='Draw a new study area under Analyze first, then return here.';return;}const area=structuredClone(studyAreaGeometry);if(area.type==='buffer')seed={...seed,geometry:{type:'Point',coordinates:[area.center[1],area.center[0]]},radius:area.radiusMeters};else{const ring=area.points.map(p=>[p.lng,p.lat]);ring.push([...ring[0]]);seed={...seed,geometry:{type:'Polygon',coordinates:[ring]},radius:0};}formDirty=true;hint.textContent='Current drawn area selected. Update the watch, then review its changed coverage.';}));const save=N('button','land-button',seed.editWatchId?'Update watch':'Start watching');save.type='submit';el.append(save,B('Cancel',()=>{if(mayLeave())hideForm();}));host.append(el);let choiceRun=0;
 const choices=async()=>{const run=++choiceRun,kind=type.value;basisLabel.hidden=kind!=='bus';describeWatch();targetLabel.hidden=['projects','area'].includes(kind);targetLabel.firstChild.nodeValue=kind==='reach'?'Reach zone':'Station or route';radiusLabel.hidden=['projects','area','reach'].includes(kind);boundaryLabel.hidden=kind!=='reach';save.disabled=true;hint.textContent='';target.replaceChildren();try{if(kind==='station'){for(const s of railStations)target.add(new Option(s[0]+' Station',s[0]));const wanted=seed.type==='station'?railStations.find(s=>s[0]===watchedStationName(seed)||s[0]+' Station'===seed.name):selectedStation();if(wanted)target.value=wanted[0];}else if(kind==='route'){const routes=await ensureRoutes();if(run!==choiceRun||!el.isConnected)return;for(const r of routes)target.add(new Option(r.name+' · '+r.mode,r.key));if(seed.key&&routes.some(r=>r.key===seed.key))target.value=seed.key;}else if(kind==='bus'){hint.textContent='Loading local bus choices on demand…';const rows=await ensureBus();if(run!==choiceRun||!el.isConnected)return;for(const r of rows)target.add(new Option(r.line_name,'bus:'+r.line_id));if(seed.key&&rows.some(r=>'bus:'+r.line_id===seed.key))target.value=seed.key;hint.textContent='Choose ¼ mile from served stops to match the route overview. Increase the distance for a wider watch.';}else if(kind==='reach'){
   const zones=window.TracksideReach?.list()||[];
   if(!zones.length)throw Error('Reach zone data is unavailable.');
   for(const zone of zones)target.add(new Option(zone.id+' · '+zone.properties.name,zone.id));
   if(seed.type==='reach'&&zones.some(z=>z.id===seed.key))target.value=seed.key;
   hint.textContent='Follows published project pins, imported zone boundaries and MARTA’s designated transfer references.';
  }else if(kind==='projects'){const ids=seed.type==='projects'?seed.ids:savedIds();hint.textContent=(ids?.length||0)+' selected saved projects. Their published records will be compared; unsynchronized local edits are excluded.';}else hint.textContent='Draw a buffer or polygon using Analyze → Study area first. This watch preserves that shape, independent of later map filters.';
 if(!name.value)name.value=kind==='station'?target.value+' Station':kind==='route'||kind==='bus'?routeMap.get(target.value)?.name||'Route watch':kind==='projects'?'Saved projects':kind==='reach'?'Reach '+target.selectedOptions[0].textContent:'My study area';save.disabled=false;}catch(e){hint.textContent=e.message;}};
 type.addEventListener('change',()=>{formDirty=true;name.value='';basis.value='stops';radius.value=type.value==='bus'?String(window.TracksideBusProximity.radiusMeters):'804.672';choices();});target.addEventListener('change',()=>{name.value=type.value==='station'?target.value+' Station':type.value==='reach'?'Reach '+target.selectedOptions[0].textContent:routeMap.get(target.value)?.name||'Route watch';formDirty=true;});el.addEventListener('input',()=>formDirty=true);el.addEventListener('change',()=>formDirty=true);await choices();host.scrollIntoView({block:'start'});
 el.addEventListener('submit',async e=>{e.preventDefault();if(busy)return;const run=++generation;try{if(!seed.editWatchId&&watches.filter(w=>w.id!==C.savedWatchId).length>=C.customLimit)throw Error('This browser supports '+C.customLimit+' custom watches, plus automatic saved projects.');let s={type:type.value,basis:basis.value,radius:Number(radius.value),projectsOnly:C.sourceOptional(type.value)&&!includeInfrastructure.checked};if(s.type==='station'){const station=railStations.find(x=>x[0]===target.value);if(!station)throw Error('Choose a station.');s.geometry={type:'Point',coordinates:[station[2],station[1]]};}else if(s.type==='reach'){s.key=target.value;s.includeBoundary=includeBoundary.checked;}else if(['route','bus'].includes(s.type))s.key=target.value;else if(s.type==='projects')s.ids=seed.type==='projects'?seed.ids:savedIds();else{const area=seed.type==='area'?seed:studyAreaGeometry;if(!area)throw Error('Draw a study area before saving this watch.');if(area.geometry){s.geometry=area.geometry;s.radius=area.radius;}else if(area.type==='buffer'){s.geometry={type:'Point',coordinates:[area.center[1],area.center[0]]};s.radius=area.radiusMeters;}else{const ring=area.points.map(p=>[p.lng,p.lat]);ring.push([...ring[0]]);s.geometry={type:'Polygon',coordinates:[ring]};s.radius=0;}}s=C.scope(s);const duplicate=watches.find(w=>w.id!==seed.editWatchId&&w.id!==C.savedWatchId&&(s.type==='bus'?w.scope.type==='bus'&&w.scope.key===s.key:C.stable(w.scope)===C.stable(s)));if(duplicate){selection=duplicate.id;hideForm();selectFollowingTab('updates',true);render();say('You already watch this selection.');if(!results.has(duplicate.id))check(false);return;}const existing=seed.editWatchId?watches.find(w=>w.id===seed.editWatchId):null;if(seed.editWatchId&&!existing)throw Error('This watch is no longer available.');const w={...(existing||{id:crypto.randomUUID(),createdAt:new Date().toISOString(),baseline:{}}),name:name.value.trim(),scope:s};if(!w.name)throw Error('Enter a watch name.');busy=true;render();save.disabled=true;say('Establishing the first published-data baseline…');await window.tracksideAppReady;if(run!==generation)return;const data=await sources([w],false),current=await build(w,data);if(run!==generation)return;if(!Object.values(current.groups).some(g=>g.ok))throw Error('No source completed successfully. Your watch has not been saved.');if(s.type==='projects'&&!current.groups.projects?.items.length)throw Error('None of the selected projects is currently published.');const updated=existing?C.preserveSourceBaselines(w,current):C.reviewed(w,current);commit(existing?watches.map(x=>x.id===w.id?updated:x):[...watches,updated]);results.set(w.id,current);selection=w.id;hideForm();selectFollowingTab('updates',true);say(existing?(updated.signature===current.signature?'Watch settings updated. Your previous review history is preserved.':'Watch settings updated. Review the changed coverage.'):'Watch saved. Its current published records form the baseline; future net changes will appear here.');}catch(error){if(run===generation)say(error.message,true);}finally{if(run===generation){busy=false;save.disabled=false;render();}}});
}
function download(name,content,type){const url=URL.createObjectURL(new Blob([content],{type})),a=N('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('digestAdd').addEventListener('click',()=>form());$('digestSaved').addEventListener('click',()=>selectFollowingTab('saved'));$('digestCheck').addEventListener('click',()=>check(true));$('digestExport').addEventListener('click',()=>download('trackside-watches.json',JSON.stringify({version:1,watches}),'application/json'));
const picker=N('input');picker.type='file';picker.accept='.json';picker.hidden=true;picker.id='digestImportFile';dialog.append(picker);$('digestImport').addEventListener('click',()=>picker.click());picker.addEventListener('change',async()=>{const file=picker.files[0];if(!file)return;try{if(file.size>C.maxBytes)throw Error('Watch backup is too large.');const imported=C.parse(await file.text()).map(w=>w.id===C.savedWatchId?{...w,id:crypto.randomUUID(),name:w.name+' (imported watch)'}:w);if(storageError){if(!confirm('Restore watches from this validated backup? A copy of the unreadable saved state will be downloaded before replacement.'))return;const raw=localStorage.getItem(C.storageKey);if(raw)download('trackside-unreadable-watches.txt',raw,'text/plain');}const next=[...watches];for(const w of imported){const same=next.find(x=>C.stable(x.scope)===C.stable(w.scope));if(!same)next.push({...w,id:next.some(x=>x.id===w.id)?crypto.randomUUID():w.id});}commit(next);results.clear();render();say('Watch backup imported. Choose Check live sources; no imported record is treated as current until checked.');}catch(e){say(e.message,true);}finally{picker.value='';}});
window.addEventListener('storage',e=>{if(e.key!==C.storageKey)return;generation++;busy=false;read();results.clear();if(dialog.open){say(storageError||'Watches changed in another tab. Choose Check live sources before reviewing.',!!storageError);render();}else window.TracksideDigestMapReview?.refresh();});
function setupFollowing(){
 $('digestTitle').textContent='Following';$('digestCheck').textContent='Check for updates';$('digestClose').setAttribute('aria-label','Close Following');dialog.querySelector('.digest-head p').textContent='Updates for the projects and places you follow.';
 const scroll=dialog.querySelector('.digest-scroll'),oldActions=scroll.querySelector('.digest-actions'),grid=scroll.querySelector('.digest-grid'),formHost=$('digestFormHost');
 const tabs=N('div','following-tabs');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Following sections');
 for(const[key,title]of [['updates','Updates'],['saved','Saved projects'],['manage','Manage watches']]){const tab=B(title,()=>selectFollowingTab(key));tab.id='followingTab_'+key;tab.setAttribute('role','tab');tab.setAttribute('aria-controls','followingPanel_'+key);tab.addEventListener('keydown',e=>{const keys=['updates','saved','manage'],i=keys.indexOf(key);let next;if(e.key==='ArrowRight')next=keys[(i+1)%3];if(e.key==='ArrowLeft')next=keys[(i+2)%3];if(e.key==='Home')next=keys[0];if(e.key==='End')next=keys[2];if(next){e.preventDefault();if(selectFollowingTab(next))$('followingTab_'+next).focus();}});tabs.append(tab);const panel=N('section','following-panel');panel.id='followingPanel_'+key;panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',tab.id);followingPanels[key]=panel;}
 dialog.querySelector('.digest-head').after(tabs);
 const watchHead=grid.querySelector('aside h3');
 watchHead.className='digest-watch-head';
 watchHead.append(B('Add a watch',()=>form()));
 const updateActions=N('div','digest-actions digest-update-actions');
 updateActions.append($('digestCheck'));
 followingPanels.updates.append(updateActions,grid);
 const savedHead=N('h3','','Saved projects');followingPanels.saved.append(savedHead,P('Saved projects are followed automatically.'));
 const savedStatus=N('p','digest-message');savedStatus.id='followingSavedStatus';savedStatus.setAttribute('role','status');const savedList=N('div','following-saved-list');savedList.id='followingSavedList';const retryFollows=B('Retry pending follows',()=>syncSavedProjects());retryFollows.id='followingRetryFollows';followingPanels.saved.append(savedStatus,retryFollows,savedList);
 const manageList=N('div','following-management-list');manageList.id='followingManageList';followingPanels.manage.append(oldActions,formHost,manageList);oldActions.querySelector('#digestSaved').textContent='Manage saved projects';
 const message=$('digestMessage');scroll.prepend(message);message.after(followingPanels.updates,followingPanels.saved,followingPanels.manage);launch.hidden=true;document.body.append(launch);
 const feedback=N('p','digest-meta');feedback.id='followingBookmarkStatus';feedback.setAttribute('role','status');feedback.hidden=true;$('saveProjectToggle')?.after(feedback);applyFollowingTab();
}
function applyFollowingTab(){for(const[key,panel]of Object.entries(followingPanels)){const active=key===followingTab;panel.hidden=!active;const tab=$('followingTab_'+key);tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;}}
function selectFollowingTab(key,force=false){if(!followingPanels[key])return false;if(key!==followingTab&&!force&&!mayLeave())return false;if(key!==followingTab&&formDirty)hideForm();followingTab=key;applyFollowingTab();renderFollowingTab();return true;}
function renderFollowingTab(){applyFollowingTab();if(followingTab==='saved')renderSavedBookmarks();else if(followingTab==='manage')renderManagedWatches();else renderResult(selectedWatch());}
function bookmarkIds(){try{return [...readSavedProjectIds()].sort();}catch{throw Error('The saved-project cache could not be read. Existing follow baselines were retained.');}}
function hydrateSavedFlags(){try{const ids=new Set(bookmarkIds());if(typeof projects!=='undefined')for(const p of projects)p.saved=ids.has(String(p.id));return true;}catch{return false;}}
function savedStatus(id){const auto=watches.find(w=>w.id===C.savedWatchId);return{following:!!auto?.baseline?.projects?.items.some(r=>r.id===id),pending:!auto?.baseline?.projects?.items.some(r=>r.id===id)};}
function refreshBookmarkUi(){if(typeof selected!=='undefined'&&selected&&typeof updateSaveToggle==='function'){const p=projects.find(p=>p.id===selected);if(p)updateSaveToggle(p);const hint=$('followingBookmarkStatus');if(hint){hint.hidden=!p?.saved||savedStatus(selected).following;hint.textContent=hint.hidden?'':'Saved. Following updates are pending a successful published-data check.';}}}
async function syncSavedProjects(){
 if(savedSyncPromise){savedSyncAgain=true;return savedSyncPromise;}
 savedSyncPromise=(async()=>{let result={pending:[]};do{savedSyncAgain=false;try{
  const ids=bookmarkIds(),current=C.read(localStorage),auto=current.find(w=>w.id===C.savedWatchId),known=new Set(auto?.baseline?.projects?.items.map(r=>r.id)||[]),missing=ids.filter(id=>!known.has(id));let records=[];let failed='';
  if(missing.length)try{records=(await api.listDigestProjects()).map(C.project);}catch(e){failed=e.message;}
  // Re-read both stores after the await: a bookmark, review or custom watch may have changed.
  const latest=C.read(localStorage),desired=bookmarkIds(),merged=C.syncBookmarks(latest,desired,records);if(merged.changed)commit(merged.watches);else{watches=latest;storageError='';}
  const group=watches.find(w=>w.id===C.savedWatchId),prior=results.get(C.savedWatchId);if(group){if(records.length){const now=new Date().toISOString();results.set(group.id,await C.snapshot(group,{at:now,groups:{projects:{ok:true,at:now,items:records}}},tick));}else if(prior&&!prior.error){const copy=structuredClone(prior),keep=new Set(group.scope.ids);copy.signature=group.signature;copy.groups.projects.items=copy.groups.projects.items.filter(r=>keep.has(r.id));if(copy.groups.news?.ok)copy.groups.news.items=copy.groups.news.items.filter(r=>keep.has(r.values.projectId));results.set(group.id,copy);}}else results.delete(C.savedWatchId);
  result={pending:merged.pending,error:failed};if(followingTab==='saved'&&dialog.open&&merged.pending.length)say('Bookmarks are saved. '+merged.pending.length+' follow baselines are pending'+(failed?' because the published-data check failed.':'; those records may not currently be published.'),true);refreshBookmarkUi();if(dialog.open)render();
 }catch(e){result={pending:savedIds(),error:e.message};refreshBookmarkUi();if(dialog.open){say(e.message,true);render();}}
 }while(savedSyncAgain);return result;})().finally(()=>{savedSyncPromise=null;});return savedSyncPromise;
}
function renderSavedBookmarks(){
 const root=$('followingSavedList');if(!root)return;hydrateSavedFlags();const rows=(typeof projects==='undefined'?[]:projects).filter(p=>p.saved),pending=rows.filter(p=>!savedStatus(p.id).following);followingPanels.saved.querySelector('h3').textContent='Saved projects ('+rows.length+')';$('followingSavedStatus').textContent=rows.length?pending.length?pending.length+' saved project'+(pending.length===1?' is':'s are')+' waiting for a published-data baseline. Existing unread changes are retained.':'All saved projects are followed. Saving another project will not clear older unread updates.':'No saved projects yet. Open a project and choose Save & follow.';root.replaceChildren();$('followingRetryFollows').hidden=!pending.length;if(!rows.length){const actions=N('div','following-empty-actions');actions.append(B('Explore projects',()=>{close();window.TracksideWorkspacePreview?.activate('explore');}),B('Follow a station or route',()=>form()));root.append(actions);}
 for(const p of rows){const card=N('article','following-saved-card'),openProject=B('',()=>{close();window.TracksideWorkspacePreview?.activate('explore');setPage('explore');show(p.id);});openProject.className='following-open-project';openProject.append(N('strong','',p.name),N('span','',[(p.location||p.area),p.status].filter(Boolean).join(' · ')));const state=N('p','digest-meta',savedStatus(p.id).following?'Following published updates':'Saved · updates pending');const unsave=B('Unsave',async()=>{unsave.disabled=true;try{await setProjectSaved(p.id,false);await syncSavedProjects();}finally{renderSavedBookmarks();}});unsave.title='Remove this bookmark and its automatic follow entry. Custom watches remain.';card.append(openProject,state,unsave);root.append(card);}
}
function renderManagedWatches(){const root=$('followingManageList');if(!root)return;root.replaceChildren();if(!watches.length)root.append(P('No custom watches yet. Add a station, route, project selection or drawn study area.'));
 for(const w of watches){const card=N('article','digest-card');card.append(N('h3','',w.name),P(w.id===C.savedWatchId?'Automatically follows development and approved news for your saved projects.':scopeLabel(w.scope)),N('p','digest-meta','Started '+date(w.createdAt)+' · last review '+date(w.reviewedAt)));const actions=N('div','digest-actions');actions.append(B('View updates',()=>{selection=w.id;selectFollowingTab('updates');if(!results.has(w.id))check(false);}));if(w.id===C.savedWatchId)actions.append(B('Manage saved projects',()=>selectFollowingTab('saved')));else actions.append(B('Adjust watch',()=>form({...structuredClone(w.scope),name:w.name,editWatchId:w.id})),B('Rename',()=>renameWatch(w)),B('Stop following',()=>removeWatch(w)));card.append(actions);root.append(card);}
}

function hasBusWatch(id){return watches.some(w=>w.scope.type==='bus'&&w.scope.key==='bus:'+id);}
function followBusRoute(id,name){return open({type:'bus',key:'bus:'+id,name,basis:'stops',radius:window.TracksideBusProximity.radiusMeters},{quick:true,tab:'updates'});}
setupFollowing();read();if(storageError)say(storageError,true);window.TracksideDigest={open,hasBusWatch,followBusRoute,openSaved:()=>open(null,{tab:'saved'}),check,syncSavedProjects,hydrateSavedFlags,savedStatus,get watches(){return structuredClone(watches);}};
async function refreshFollowingBadge(){
 await (window.tracksideAppReady||Promise.resolve());
 await syncSavedProjects();
 if(!storageError)await check(false);
}
void refreshFollowingBadge();
window.addEventListener('pageshow',event=>{if(event.persisted)void refreshFollowingBadge();});
window.addEventListener('storage',e=>{if(e.key===C.storageKey){read();window.dispatchEvent(new Event('trackside:watches-updated'));if(dialog.open)render();}if(e.key===(typeof projectStorageKey==='string'?projectStorageKey:'trackside-atl-projects-v1')){hydrateSavedFlags();syncSavedProjects();}});
})();
