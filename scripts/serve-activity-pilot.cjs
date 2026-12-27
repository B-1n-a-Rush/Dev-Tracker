/* Explicit loopback-only preview. Activity reports and decisions never enter the static site. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {execFileSync}=require('node:child_process');
const {requireAdmin,reviewBody,sendJson}=require('./serve-local-tracker.cjs');
const {atomicWrite}=require('./check-infrastructure-source.cjs');
const A=require('../trackside-activity');
const root=path.resolve(__dirname,'..');
const authority='127.0.0.1:4219',origin='http://'+authority;
const endpoint='/__trackside/infrastructure/activity';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff':'font/woff','.woff2':'font/woff2','.jpg':'image/jpeg','.ico':'image/x-icon'};
function localStore(dir){
 const file=path.join(dir,'decisions.json');
 function read(){
  const latest=JSON.parse(fs.readFileSync(path.join(dir,'latest.json'),'utf8'));
  const saved=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{};
  const rows=new Map(),checks=new Map();
  // Keep leads and their decisions across the seven daily scans, even if a notice rotates off.
  const dates=fs.readdirSync(dir).filter(n=>/^\d{4}-\d\d-\d\dT.*Z\.json$/.test(n)&&n.slice(0,10)>=A.add(A.today(),-6));
  const daily=new Map(dates.sort().map(n=>[n.slice(0,10),n]));
  for(const report of [...daily.values()].map(n=>JSON.parse(fs.readFileSync(path.join(dir,n),'utf8'))).concat(latest)){
   // Drop superseded date reminders, without losing actual notices or decisions.
   const checked=new Set(report.projects.map(p=>p.id));
   for(const project of report.projects)for(const c of project.checks||[])if(c.ref)checks.set(c.ref,c);
   for(const [key,item] of rows)if(item.evidence.reminder&&checked.has(item.infrastructure_id))rows.delete(key);
   for(const item of A.parseReport(report))rows.set(item.id,{...item,decision:'pending',review_version:0});
  }
  for(const item of Object.values(saved)){
   const latestItem=rows.get(item.id);
   // Keep the approved geometry and decision. Refresh the scheduling context only.
   const context=checks.has(item.id)?[checks.get(item.id)]:latestItem?.evidence.checks;
   rows.set(item.id,context?{...item,evidence:{...item.evidence,checks:context}}:item);
  }
  // A closure reminder replaces the expired unreviewed version of the same notice.
  for(const item of rows.values())if(item.evidence.reminder==='closure'){
   const ref=item.evidence.checks?.[0]?.ref;
   if(ref&&!saved[ref]&&rows.get(ref)?.evidence.finish<A.today())rows.delete(ref);
  }
  const errors=[...latest.warnings,...latest.coverage.filter(s=>s.error).map(s=>s.source)];
  return {saved,items:[...rows.values()],note:latest.projects.length+' projects last checked · '+latest.checked_at+
   (errors.length?' · Incomplete coverage · '+errors.join(', '):'')+' · Decisions saved locally.'};
 }
 function save({id,version,changes}){
  const data=read(),row=data.items.find(r=>r.id===id);
  if(!row||row.review_version!==version)throw Object.assign(Error('Finding changed. Refresh the queue.'),{status:409});
  const {decision,activity,recheck_on}=changes;
  const allowed=row.evidence.reviewOnly?['reviewed','deferred','rejected']:['approved','deferred','rejected'];
  if(!allowed.includes(decision))throw Error('Invalid decision.');
  if(decision==='deferred'&&(!A.validDate(recheck_on)||recheck_on<=A.today()||recheck_on>A.add(A.today(),30)))throw Error('Invalid recheck date.');
  if(decision==='approved'&&(!A.current(activity,A.today())||!activity.verified||recheck_on!==activity.recheck||
    !A.parts(activity.geometry).length||!A.validDate(activity.published)||!activity.limits))throw Error('Invalid limits.');
  const result={...row,decision,review_version:version+1,reviewed_at:new Date().toISOString(),
   recheck_on:['approved','deferred'].includes(decision)?recheck_on:null,activity:decision==='approved'?activity:null};
  data.saved[id]=result;
  atomicWrite(file,JSON.stringify(data.saved));
  return result;
 }
 return {read,save};
}
function createPilot(request=fetch,dir=path.join(root,'work/infrastructure-refresh/activity')){
 const store=localStore(dir);
 const discovery=require('./discovery-review.cjs').store(path.join(dir,'../discovery'));
 const files=new Set(execFileSync('git',['ls-files'],{cwd:root,encoding:'utf8'}).split(/\r?\n/));
 files.add('trackside-activity.js');
 files.add('trackside-automation-health.js');
 files.add('trackside-source-admin.js');
 files.add('trackside-source-admin.css');
 for(const item of JSON.parse(fs.readFileSync(path.join(root,'walk-data/catalog.json'),'utf8')).snapshots){
  if(/^walk-data\/[a-z0-9-]+\.json$/.test(item.file))files.add(item.file);
 }
 return http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  if(req.headers.host!==authority||!/^\/[^/]/.test(req.url)&&req.url!=='/')return res.writeHead(403).end();
  try{
   const pathname=new URL(req.url,origin).pathname;
   if(pathname===endpoint||pathname==='/__trackside/infrastructure/discovery'){
    if(req.headers['x-trackside-review']!=='1'||(req.headers.origin&&req.headers.origin!==origin)||
     !['GET','POST'].includes(req.method)||req.method==='POST'&&(req.headers.origin!==origin||req.headers['content-type']!=='application/json'))
      return res.writeHead(403).end();
    if(!await requireAdmin(root,req.headers.authorization,request,root))return res.writeHead(403).end();
    if(pathname!==endpoint)return sendJson(res,200,req.method==='POST'?discovery.save(await reviewBody(req,500000)):discovery.read());
    if(req.method==='POST')return sendJson(res,200,store.save(await reviewBody(req,1000000)));
    const {items,note}=store.read();
    return sendJson(res,200,{items,note});
   }
   const f=pathname.slice(1)||'index.html',type=types[path.extname(f)];
   if(req.method!=='GET'&&req.method!=='HEAD'||!files.has(f)||!type||!/^((vendor|walk-data|workspace-assets|react-ui)\/|[^/]+$)/.test(f))return res.writeHead(404).end();
   const file=path.join(root,f);
   if(!fs.lstatSync(file).isFile())return res.writeHead(404).end();
   res.writeHead(200,{'Content-Type':type});
   if(req.method==='HEAD')return res.end();
   fs.createReadStream(file).on('error',()=>res.end()).pipe(res);
  }catch(e){if(!res.headersSent)sendJson(res,e.status||503,{message:e.status?e.message:'Local activity pilot unavailable.'});}
 });
}
if(require.main===module)createPilot().listen(4219,'127.0.0.1',()=>console.log(origin));
module.exports={createPilot,localStore};
