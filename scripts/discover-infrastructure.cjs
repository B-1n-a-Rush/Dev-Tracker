'use strict';
// Discovery is an admin-only inbox. No public data writes or guessed street coordinates.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {atomicWrite}=require('./check-infrastructure-source.cjs');
const {plain,links,enrich}=require('./notice-evidence.cjs');
const A=require('../trackside-activity');
const monitor=require('./activity-monitor.cjs');
const {projectPhase}=require('../trackside-land-core');
const root=path.join(__dirname,'../work/infrastructure-refresh/discovery');
const hash=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const load=(file,def)=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):def;
const bh='https://maps.brookhavenga.gov/arcgis/rest/services/PublicWorks/';
const urls={
 water:'https://atlantawatershed.org/currentprojects/',advisories:'https://atlantawatershed.org/traffic-advisories/',
 fulton:'https://www.fultoncountyga.gov/inside-fulton-county/fulton-county-initiatives/infrastructure-for-all/water-projects',
 clayton:'https://www.ccwa.us/254/Project-Pipefix',brook:'https://www.brookhavenga.gov/493/Capital-Projects',
 projects:bh+'CIP_Assets/MapServer/27',walk:bh+'Transportation/MapServer/10'
};
const sources={
 water:['Atlanta Watershed','Atlanta'],advisories:['Atlanta Watershed advisories','Atlanta'],
 fulton:['Fulton County water and sewer','Fulton'],clayton:['Clayton County Water Authority','Clayton'],
 brook:['Brookhaven capital projects','DeKalb'],projects:['Brookhaven project areas','DeKalb'],walk:['Brookhaven proposed sidewalks','DeKalb'],
 plans:['Utility planning documents',''],news:['Local agency notices','']
};
const clean=v=>String(v||'').trim().replace(/\s+/g,' ');
const terms=name=>[...new Set(clean(name).toLowerCase().replace(/\bph(?:ase)?\.?\s*[-:]?\s*(?:\d+[a-z]?|iv|iii|ii|i|[a-z])\b/g,' ')
 .replace(/\b(rd|ave|st|pkwy|dr|ln|blvd|road|avenue|street|parkway|drive|lane|boulevard|the|an|of|at|for|and|on|to|from|project|projects|improvements?|traffic|advisory|construction|closure|installation|replacement|work|north|south|atlanta|water|main|upgrade|extension|proposed|sidewalk|sewer|stormwater|multiuse|path)\b/g,' ')
 .split(/[^a-z0-9]+/).filter(x=>x.length>=3))];
function related(title,index){
 const set=new Set(terms(title)),phase=projectPhase(title);
 if(!set.size)return [];
 return index.filter(r=>{
  if(!r.words.length)return false;
  const hits=r.words.filter(w=>set.has(w)).length;
  if(hits<Math.ceil(.7*Math.max(r.words.length,set.size)))return false;
  if(phase&&projectPhase(r.name)&&phase!==projectPhase(r.name))return false;
  return true;
 }).slice(0,6).map(r=>({id:r.id,name:r.name}));
}
function summaries(key,html){
 const results=[];
 if(key==='fulton'){
  for(const name of html.split('•').slice(1).map(v=>plain(v.split(/<br|<\/p>|<\/div>| - As of/i)[0]).split(' Facility Projects')[0])){
   if(name.length<160&&/water|sewer|wrf|wastewater|pump station|force main/i.test(name))results.push({name,basis:'County investment list. Verify current scope and status.'});
  }
 }else if(key==='clayton'){
  for(const name of plain(html).match(/[A-Z][a-z]+(?: [A-Z][a-z]+){0,4} Outfall Replacement/g)||[])results.push({name,basis:'PipeFix program. Check the phase and work limits.'});
 }else{
  for(const {url,label:name} of links(html,urls[key])){
   if(name.length<13||/completed|fiscal years|^capital projects|projects$|fact sheets/i.test(name))continue;
   if(key==='water'&&/project$/i.test(name)&&/sewer|stormwater|pump station|capacity relief|water main/i.test(name))results.push({name,document:url,basis:'Agency project page. Verify the project limits.'});
   if(key==='brook'&&new URL(url).origin===new URL(urls.brook).origin&&/intersection improvement|streetscape|pedestrian bridge|greenway phase|multi.?use path|sidewalk project/i.test(name))results.push({name,url,basis:'City project page. Verify phase and location.'});
  }
 }
 return results;
}
// Source-indexed leads from two fixed editions, including an image-only budget table.
// A plan horizon or fiscal year must never be copied into the date filters.
function planLeads(){
 const master='https://fultoncountyga.gov/-/media/Forms/Public-Works-Forms/Fulton-County-Master-Plan_rev3.pdf#page=85';
 const budget='https://www.ccwa.us/DocumentCenter/View/622/ACFR-2025#page=29';
 return [
 ...['Poston Road','Panhandle Road','East Lovejoy Road'].map(street=>({name:street+' water main',url:budget,agency:sources.clayton[0],jurisdiction:'Clayton',basis:'FY 2025–26 budget, line RE180. No verified work limits or construction dates.'})),
 ...['Kimball Bridge Road / Webb Bridge Road','Webb Bridge Road / Maid Marion Close','Freemanville Road / Quarterpath Lane','Woodstock Road extension','Providence Road extension','Hopewell Road parallel line','Hamby Road extension'].map((place,i)=>({name:place+' · water main',url:master,agency:sources.fulton[0],jurisdiction:'Fulton',basis:'Water distribution master plan, table 6-1, project '+(101+i)+'. Verify implementation.'}))
 ];
}
function notice(n){
 return {name:n.headline.slice(0,190),url:n.url,published:n.published,limits:n.limits||'',start:n.start||'',finish:n.finish||'',hours:n.hours||'',
  document:n.documents?.[0]?.url,basis:[n.window,n.text?.slice(0,300)].filter(Boolean).join(' · ')||'Check the notice and street limits.'};
}
async function read(url){
 const res=await fetch(url,{signal:AbortSignal.timeout(20000),redirect:'error'});
 if(!res.ok)throw Error('HTTP '+res.status);
 const value=await res.text();if(value.length>8000000)throw Error('Response too large');return value;
}
async function gis(key,request){
 const query=new URLSearchParams({f:'geojson',where:'1=1',outSR:4326,returnGeometry:true,
 outFields:key==='walk'?'OBJECTID,GlobalID,STREETNAME,SWLOCATION,LASTUPDATE':'OBJECTID,GlobalID,PROJNAME,CIPSTAT,DATESTART,DATECOMP'});
 const data=JSON.parse(await request(urls[key]+'/query?'+query));
 if(!data.features?.length||data.exceededTransferLimit||data.properties?.exceededTransferLimit)throw Error('Incomplete GIS response');
 const leads=[];
 for(const {geometry,properties:p} of data.features){
  const project=key==='projects',street=clean(p.STREETNAME),name=project?clean(p.PROJNAME):street+' · proposed sidewalk '+clean(p.SWLOCATION);
  if(!name||!project&&!street||!geometry||!p.GlobalID)continue;
  const date=t=>t?new Date(t).toISOString().slice(0,10):'unknown';
  leads.push({name,geometry,key:p.GlobalID,url:urls[key]+'/query?'+new URLSearchParams({...Object.fromEntries(query),where:'OBJECTID='+Number(p.OBJECTID),f:'html',returnGeometry:false}),
   basis:project?'City overview area · '+p.CIPSTAT+' · listed dates '+date(p.DATESTART)+' to '+date(p.DATECOMP)+'. Check against the current city page.':'Proposed segment · edited '+date(p.LASTUPDATE)+'. Funding and timing unverified.',
   category:project?undefined:'Sidewalks'});
 }
 return leads;
}
// Read once for both existing work and new-project review. An update may
// reference a closure window which ended before today's check.
async function waterNotices(request){
 const notices=[],errors=[];
 try{
  const pages=links(await request(urls.advisories),urls.advisories).filter(d=>/^https:\/\/atlantawatershed\.org\/dwmtraffic-/i.test(d.url));
  if(!pages.length)throw Error('No dated advisories found');
  for(const {url,label} of pages.slice(0,15)){
   const n=await enrich({url,kind:'dwm',publisher:'Atlanta Watershed',agency:true,headline:label||'Watershed advisory'},request,errors);
   if(n.text&&A.validDate(n.published)&&n.published<=A.today()&&n.published>=A.add(A.today(),n.finish?-90:-30))notices.push(n);
  }
 }catch(error){errors.push({source:urls.advisories,error:error.message});}
 return {notices,errors};
}
async function run({inventory=[],read:request=read,dir=root,notices=[],waterFeed}={}){
 fs.mkdirSync(dir,{recursive:true});
 const file=path.join(dir,'latest.json'),last=load(file,{items:[],health:[]});
 const checked=new Date().toISOString(),health=[],items=new Map();
 const index=inventory.filter(x=>!x.permit).map(r=>({id:r.id,name:r.name,words:terms(r.name)}));
 async function scan(key,fn){
  const [agency,jurisdiction]=sources[key],previous=last.health.find(r=>r.key===key);
  try{
   const rows=await fn();if(!rows.length&&!['news','advisories'].includes(key))throw Error('No recognizable project records');
   let count=0;
   for(const r of rows){
    if(!r.name||!A.safeUrl(r.url||urls[key]))continue;
    const id=hash([key,r.key||r.url||urls[key],r.key?'':clean(r.name).toLowerCase()]);
    const data={agency,jurisdiction,url:urls[key],category:['projects','brook'].includes(key)?'Roads & bridges':'Utilities',...r};
    const item={...data,id,feed:key,matches:related(r.name,index)};
    if(!items.has(id))count++;items.set(id,item);
   }
   health.push({key,name:agency,checked,success:key==='plans'?null:checked,count,manual:key==='plans'});
  }catch(e){
   for(const r of last.items.filter(r=>r.feed===key))items.set(r.id,{...r,stale:true});
   health.push({key,name:agency,checked,success:previous?.success,count:previous?.count,error:e.message});
  }
 }
 await Promise.all([
  ...['water','fulton','clayton','brook'].map(k=>scan(k,async()=>summaries(k,await request(urls[k])))),
  ...['projects','walk'].map(k=>scan(k,()=>gis(k,request))),
  scan('plans',planLeads),
  scan('news',()=>notices.filter(n=>n.agency&&!n.blocked&&!monitor.reviewOnly(monitor.signals(n))&&!n.ambiguous&&n.published&&!related(n.headline,index).length&&/water main|sewer|stormwater|sidewalk|intersection improvement/i.test(n.headline)).map(n=>({...notice(n),agency:n.publisher,jurisdiction:({dekalb:'DeKalb',fulton:'Fulton',atlanta:'Atlanta'})[n.kind]})).filter(r=>r.jurisdiction)),
  scan('advisories',async()=>{
   const {notices:water,errors}=waterFeed||await waterNotices(request);
   if(errors.length)throw Error(errors.length+' advisory reads failed. '+errors[0].error);
   return water.filter(n=>!n.finish||n.finish>=A.today()).map(n=>({...notice(n),
    name:n.headline.length>10?n.headline:n.limits||'Watershed advisory',
    suspended:n.ambiguous===true||monitor.reviewOnly(monitor.signals(n))||/cancel|postpon|reopen|completed|reschedul/i.test(n.headline+' '+n.text)}));
  })
 ]);
 // Failed sources retain their prior candidates, flagged read-only. Missing records need rechecking.
 for(const old of last.items)if(!items.has(old.id))items.set(old.id,{...old,stale:true});
 const active=[...items.values()].filter(r=>!r.stale&&r.feed!=='walk');
 const all=active.map(r=>({id:r.id,name:r.name,words:terms(r.name)}));
 for(const item of active){
  const other=related(item.name,all.filter(r=>r.id!==item.id));
  for(const r of other)if(!item.matches.some(m=>m.id===r.id))item.matches.push(r);
 }
 // Newly discovered overlaps invalidate a prior approval until the administrator checks them.
 for(const item of items.values()){
  if(item.stale)continue;
  item.matches.sort((a,b)=>a.id.localeCompare(b.id));
  item.revision=hash(item);
 }
 const report={checked,health,items:[...items.values()]};
 // Refresh local reference hints without changing evidence revisions or review decisions.
 if(dir===root){
  try{
   const result=await require('./discovery-locations.cjs').build(report,dir);
   if(result.errors.length)console.warn('Road references unavailable for '+result.errors.join(', '));
  }catch(e){console.warn('Location hints unavailable. '+e.message);}
 }
 atomicWrite(file,JSON.stringify(report));
 console.log('Discovery',JSON.stringify(health.map(h=>[h.key,h.error||h.count])));
 return report;
}
// Always use the same project inventory and notice matching as the daily pilot.
if(require.main===module)require('./check-construction-activity.cjs').run().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={run,root,sources,load,related,planLeads,summaries,gis,waterNotices};
