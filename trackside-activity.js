/* Construction activity is a dated observation, independent of the agency project record. */
(function(root,factory){
 if(typeof module==='object'&&module.exports)module.exports=factory(require('./trackside-land-core'),require('./trackside-infrastructure-dates'));
 else root.TracksideActivity=factory(root.TracksideLandCore,root.TracksideInfrastructureDates);
})(globalThis,(land,dates)=>{
'use strict';
const day=86400000;
const iso=ms=>new Date(ms).toISOString().slice(0,10);
const today=()=>iso(dates.atlantaDay());
const add=(date,n)=>iso(Date.parse(date)+n*day);
function validDate(v){return typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&iso(Date.parse(v))===v;}
function safeUrl(s){
 try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password&&u.href.length<=1800?u.href:null;}
 catch{return null;}
}
function cadence(project,asOf=today()){
 const stamp=Date.parse(asOf),status=dates.constructionOutlook(project,stamp);
 const start=land.dateRange(land.constructionDates(project).start);
 const days=start?Math.floor((start.first-stamp)/day):null;
 const result=(label,interval,rank)=>({label,interval,rank,days});
 if(project.complete||project.permit||project.studyOnly||project.possibleMatches?.length||['completed','inactive'].includes(status.group))return null;
 if(status.group==='under-construction')return result('Reported construction',1,8);
 if(status.group==='estimated-current')return result('Estimated window',1,7);
 if(status.issue==='overdue')return result('Finish needs verification',7,4);
 if(days!==null&&days>=0&&days<=30)return result('Starts within 30 days',1,6);
 if(days>30&&days<=90)return result('Starts in 31–90 days',4,5);
 if(days>90&&days<=180)return result('Starts in 91–180 days',14,3);
 if(days>180||project.longRange)return result('Longer range',30,1);
 return result(status.issue?'Schedule needs review':'Uncertain timing',7,2);
}
function parts(g){
 if(!g)return [];
 if(g.type==='GeometryCollection')return g.geometries.flatMap(parts);
 if(g.type==='MultiLineString')return g.coordinates.flatMap(coordinates=>parts({type:'LineString',coordinates}));
 if(g.type!=='LineString'||g.coordinates.length<2||!g.coordinates.every(p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])))return [];
 return [g.coordinates.map(([x,y])=>[x,y])];
}
// Anchor both limits to one original polyline. Never join disjoint pieces.
function pointAt(line,t){
 const i=Math.min(Math.floor(t),line.length-2);
 return line[i].map((v,k)=>v+(line[i+1][k]-v)*(t-i));
}
function projectClick(line,[x,y]){
 let best=Infinity,index;
 for(let i=1;i<line.length;i++){
  const [a,b]=line[i-1],dx=(line[i][0]-a)*.83,dy=line[i][1]-b;
  const t=Math.min(1,Math.max(0,((x-a)*.83*dx+(y-b)*dy)/(dx*dx+dy*dy||1)));
  const d=Math.hypot((x-a)*.83-dx*t,y-b-dy*t);
  if(d<best){best=d;index=i-1+t;}
 }
 return index;
}
function slice(line,a,b){
 if(!line||![a,b].every(n=>Number.isFinite(n)&&n>=0&&n<=line.length-1)||a===b)return null;
 const lo=Math.min(a,b),hi=Math.max(a,b);
 const coordinates=[pointAt(line,lo),...line.slice(Math.floor(lo)+1,Math.ceil(hi)),pointAt(line,hi)];
 if(coordinates.every(p=>Math.hypot((p[0]-coordinates[0][0])*.83,p[1]-coordinates[0][1])<.00001))return null;
 return {type:'LineString',coordinates};
}
function selection(row,part,from,to){
 const line=parts(row.geometry)[part],geometry=slice(line,from,to);
 if(!geometry)throw Error('Select two distinct limits on the same mapped line.');
 return {part,from,to,geometry};
}
function shapeMatches(row,limits){
 if(!limits||limits.geometry?.type!=='LineString'||!Number.isInteger(limits.part))return false;
 const g=slice(parts(row.geometry)[limits.part],limits.from,limits.to);
 return !!g&&g.coordinates.length===limits.geometry?.coordinates?.length&&g.coordinates.every(([x,y],i)=>{
  const p=limits.geometry.coordinates[i];return p&&Math.abs(x-p[0])<1e-7&&Math.abs(y-p[1])<1e-7;
 });
}
// The map keeps the original ARC/local ID when an agency PI is reconciled.
function projectIndex(rows){
 const index=new Map();
 for(const p of rows)for(const key of new Set([p.id,p.gdotId].filter(Boolean))){
  index.set(key,index.has(key)?null:p);
 }
 return index;
}
function validate(row,finding,a,asOf=today()){
 if(finding.evidence?.reviewOnly)throw Error('This update is for review only. It cannot approve a work window.');
 if(!row||![row.id,row.gdotId].includes(finding.infrastructure_id)||!cadence(row,asOf))throw Error('Recheck the current project before approving.');
 if(!shapeMatches(row,a))throw Error('The alignment changed or the work limits are missing. Select the limits again.');
 if(!validDate(a.start)||!validDate(a.finish)||a.start>a.finish||a.finish<asOf)throw Error('Choose a current or upcoming work window with a valid end date.');
 if(!validDate(a.published)||a.published>asOf||a.published<add(asOf,-90))throw Error('Verify a dated source from the past 90 days.');
 if(!safeUrl(a.url)||!a.limits?.trim()||a.limits.trim().length<5||a.limits.length>300||a.excerpt?.trim().length<12||!a.excerpt||a.excerpt.length>500)throw Error('Provide work limits, an HTTPS source and a short supporting excerpt.');
 if(!a.verified)throw Error('Confirm that the source identifies these limits and dates.');
 if(!['active','scheduled'].includes(a.status))throw Error('Choose a status for this location.');
 if(a.status==='active'&&(a.start>asOf||a.published<add(asOf,-14)||!a.fieldConfirmed))throw Error('Active work needs recent, explicit confirmation of work in progress.');
 if(a.status==='scheduled'&&a.start>add(asOf,90))throw Error('Recheck scheduled activity within 90 days of the start.');
 const e=finding.evidence;
 if(e.finish&&e.finish<asOf&&a.published<=e.finish)throw Error('Verify a newer source after the previous work window ended.');
 if((e.confidence==='Low'||e.blocked||a.status==='active'&&e.claim!=='active')&&safeUrl(a.url).split(/[?#]/)[0]===safeUrl(finding.source_url)?.split(/[?#]/)[0])throw Error('This notice alone cannot verify that status. Add an independent dated source.');
 if(!validDate(a.recheck)||a.recheck<=asOf||a.recheck>add(asOf,a.status==='active'?7:14))throw Error('Set a recheck within 7 days for active work or 14 days for scheduled work.');
 return a;
}
function current(a,asOf){
 return a&&['active','scheduled'].includes(a.status)&&validDate(a.start)&&validDate(a.finish)&&a.start<=a.finish&&
  (a.recheck!==undefined?validDate(a.recheck)&&a.recheck>asOf:validDate(a.validThrough)&&a.validThrough>=asOf)&&a.finish>=asOf&&(a.status!=='active'||a.start<=asOf)&&safeUrl(a.url);
}
function attach(rows,approved,asOf=today()){
 const byId=projectIndex(rows),groups=new Map(),stale=[];
 for(const record of approved){
  if(record.decision&&state(record,asOf)!=='approved')continue;
  const p=byId.get(record.infrastructure_id),a=record.activity;
  if(!current(a,asOf))continue;
  if(!p||record.parentPublishedAt&&p.updated!==record.parentPublishedAt||!cadence(p,asOf)||!shapeMatches(p,a)){stale.push(record.id);continue;}
  if(!groups.has(p.id))groups.set(p.id,[]);
  const items=groups.get(p.id);
  const equal=items.find(b=>b.part===a.part&&Math.min(b.from,b.to)===Math.min(a.from,a.to)&&Math.max(b.from,b.to)===Math.max(a.from,a.to));
  if(equal&&equal.published>=a.published)continue;
  if(equal)items.splice(items.indexOf(equal),1);
  items.push({...a,id:record.id});
 }
 const mapped=rows.map(p=>groups.has(p.id)?{...p,activities:groups.get(p.id)}:p);
 // Keep each window paired with its own line in both impact tools.
 const impacts=groups.size?mapped.flatMap(p=>p.activities?p.activities.map(a=>{
  const active=a.status==='active',label=active?'Active work · reviewed':'Scheduled work · unconfirmed start';
  return {...p,id:p.id+'#'+a.id,projectId:p.id,reviewedActivity:a,activities:undefined,
   name:p.name+' · '+a.limits,sourceStatus:active?'Under construction':'Scheduled',
   geometry:a.geometry,workLimitsGeometry:a.geometry,footprintGeometry:null,geometryBasis:'Reviewed segment',
   projectUrl:a.url,sourceUrl:a.url,scheduleType:label,date_certainty:'estimated',start:a.start,finish:a.finish,
   manualSchedule:null,reviewedInfrastructure:null,segmentConflict:false,gdotSchedule:null,phases:null,
   constructionPhases:[{id:a.id,name:label,construction_start:a.start,construction_finish:a.finish,date_certainty:'estimated'}]};
 }):[p]):mapped;
 return {mapped,impacts,stale};
}
function state(row,asOf=today()){
 if(row.decision==='approved'&&(!current(row.activity,asOf)||row.recheck_on<=asOf))return 'pending';
 if(row.decision==='deferred'&&row.recheck_on<=asOf)return 'pending';
 return row.decision;
}
// Traffic and project statements are independent, including when they appear
// in the same notice. Only display fixed labels for recognized signal types.
const updates={
 traffic:{planned:'Reopening planned',reopened:'Reopening reported',partial:'Partial reopening reported',extended:'Closure extended',closed:'Still closed',verify:'Verify reopening'},
 project:{planned:'Completion planned',complete:'Project completion reported',ongoing:'Work continuing',continuing:'More work planned',delay:'Possible schedule change',verify:'Verify work status'}
};
function labels(e){
 if(e.reminder)return [e.reminder==='closure'?'Check reopening':'Check project finish'];
 return ['traffic','project'].map(key=>updates[key][e.signals?.[key]?.kind]).filter(label=>typeof label==='string');
}
function checkLabel(c){
 const task=({starting:'Check for delays or a confirmed start',progress:'Check progress and revised dates',
  ending:c.scope==='project'?'Look for a completion notice or revised finish':'Check for reopening or extended restrictions',
  overdue:c.scope==='project'?'Finish passed · verify completion':'Window ended · verify access and remaining work'})[c.stage];
 const subject=({segment:'Reviewed work',closure:'Closure notice',project:'Project',notice:'Notice'})[c.scope];
 if(!subject||!task&&!c.recheck)return '';
 return [subject,c.start&&'Start '+c.start,c.finish&&'End '+c.finish,c.recheck&&(c.due?'Recheck due ':'Recheck ')+c.recheck,task].filter(Boolean).join(' · ');
}
// Never accept a decision or arbitrary fields from a scanner file.
function parseReport(report){
 if(report?.schema!=='tracker.activity.1'||!Array.isArray(report.findings)||report.findings.length>1000)throw Error('Select a Tracker construction activity report.');
 const byId=new Map();
 for(const {id,infrastructure_id,project_name,source_name,source_url,checked_at,priority,evidence:e} of report.findings){
  const reminder=e?.reminder;
  if(reminder&&(!['project','closure'].includes(reminder)||!e.reviewOnly||e.published!==null||e.checks?.[0]?.scope!==reminder||!e.checks[0].finish)||
    e?.reviewOnly&&(e.claim!=='verify'||e.blocked!==true||e.confidence!=='Low')||
    e?.checks&&(!Array.isArray(e.checks)||e.checks.some(c=>!c||!['segment','closure','project','notice'].includes(c.scope))))
    throw Error('Invalid activity check.');
  if(!/^[0-9a-f]{64}$/.test(id)||!safeUrl(source_url)||!Number.isInteger(priority)||!Number.isFinite(Date.parse(checked_at))||
   !['Low','Medium','High'].includes(e?.confidence)||!['verify','scheduled','active'].includes(e.claim)||(!reminder&&!validDate(e.published))||typeof e.blocked!=='boolean'||
   ![infrastructure_id,project_name,source_name,e.limits,e.excerpt,e.match].every(s=>typeof s==='string'&&s.trim()&&s.length<2000))throw Error('Invalid activity evidence. Re-run the source check.');
  byId.set(id,{id,infrastructure_id,project_name,source_name,source_url,checked_at,priority,evidence:e});
 }
 return [...byId.values()];
}
// A scanner snapshot never supplies decisions. Keep older reviews when notices rotate off.
function mergeInbox(queue,{report,decisions,publications={},published:segments=[]},asOf=today()){
 if(!Array.isArray(report?.items)||!decisions||typeof decisions!=='object')throw Error('Shared review unavailable. Refresh to retry.');
 if(queue==='discovery'){
  // An administrator must still be able to withdraw a project after the source drops it.
  const byId=new Map(report.items.map(r=>[r.id,r]));
  const published=[];
  for(const [id,p] of Object.entries(publications)){
   if(!p.project)continue;
   published.push(p.project);
   if(!byId.has(id))byId.set(id,{...p.project,matches:[],stale:true});
  }
  return {...report,published,items:[...byId.values()].map(r=>{
  const review=decisions[r.id]||null,changed=!!review&&review.revision!==r.revision;
  const state=r.stale?'stale':!review||changed||review.recheck&&review.recheck<=asOf?'pending':review.state;
  return {...r,version:review?.version||0,review,state,changed,publication:publications[r.id]||null};
  })};
 }
 if(queue!=='activity')throw Error('Unknown review queue.');
 const rows=new Map(report.items.map(r=>[r.id,{...r,decision:'pending',review_version:0}]));
 for(const item of Object.values(decisions)){
  const check=report.checks?.[item.id];
  const checks=check?[check]:rows.get(item.id)?.evidence.checks;
  rows.set(item.id,checks?{...item,evidence:{...item.evidence,checks}}:item);
 }
 const released=new Set(segments.map(r=>r.id));
 return {...report,published:segments,items:[...rows.values()].map(row=>({...row,
  publication:publications[row.id]||null,released:released.has(row.id)}))};
}
// Transform only the public snapshot. Review-only evidence and rechecks stay out of map data.
function publishedProject(p){
 const source={id:'discovered',kind:'discovered',name:'Published by Tracker admins',url:p.url,viewer:p.url};
 return {id:'discovered:'+p.id,source,sourceId:p.id.slice(0,12),raw:{},geometry:p.geometry,
  geometryBasis:p.geometry.type==='Point'?'Reviewed location':'Reviewed alignment',
  locationNote:'Admin-reviewed location. Work dates are estimates.',name:p.name,agency:p.agency,
  jurisdiction:p.jurisdiction,municipality:p.municipality,program:'Infrastructure discovery',category:p.category,
  kind:p.category,complete:false,sourceStatus:'Phase unconfirmed',limits:p.limits,projectUrl:p.url,
  start:p.start||null,finish:p.finish||null,updated:p.publishedAt,scheduleType:p.start||p.finish?'Estimated construction window':'Construction dates not published',date_certainty:'estimated'};
}
return {mergeInbox,publishedProject,labels,checkLabel,projectIndex,parseReport,add,iso,today,validDate,safeUrl,cadence,parts,selection,projectClick,shapeMatches,validate,current,attach,state};
});
