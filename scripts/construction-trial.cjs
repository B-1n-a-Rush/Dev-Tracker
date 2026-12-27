// Stage a morning locally. Count it only after the private import is confirmed.
'use strict';
const path=require('node:path'),fs=require('node:fs');
const activity=require('./check-construction-activity.cjs'),discovery=require('./discover-infrastructure.cjs');
const {atomicWrite}=require('./check-infrastructure-source.cjs');
const catalog=require('../trackside-infrastructure-sources.js');
const A=require('../trackside-activity.js');
const dir=path.join(__dirname,'../work/infrastructure-refresh');
const ledger=path.join(dir,'construction-trial.json');
const pending=ledger+'.pending';
const target=7;
const zone='America/New_York';
function clock(instant){
 const d=new Date(instant);
 if(!Number.isFinite(+d))throw Error('Invalid trial timestamp');
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:zone}).format(d);
 const hour=Number(new Intl.DateTimeFormat('en-US',{hourCycle:'h23',hour:'2-digit',timeZone:zone}).format(d));
 return {day,morning:hour>=6&&hour<12};
}
function gate(history,now){
 const {day,morning}=clock(now);
 if(history.length>=target)return 'complete';
 if(history.some(s=>s.day===day))return 'already checked';
 if(!morning)return 'outside morning';
 return 'due';
}
function validate(report,found,started){
 const {day}=clock(started);
 const fresh=stamp=>stamp&&Date.parse(stamp)>=+new Date(started)&&clock(stamp).day===day;
 if(!fresh(report?.checked_at)||!fresh(found?.checked))throw Error('Missing or stale paired report');
 if(!report.projects?.length||!report.transit?.network||!report.transit.sites||!report.transit.capital||
    report.warnings?.length||report.coverage?.some(r=>r.error))throw Error('Incomplete activity or transit sources');
 for(const s of catalog.filter(s=>!s.kind.endsWith('-permit'))){
  if(!report.feeds?.some(f=>f.source===s.id&&f.records>0))throw Error('Project inventory missing '+s.id);
 }
 for(const name of [...activity.feeds.map(f=>f[0]),'Atlanta Watershed']){
  if(!report.coverage?.some(r=>r.source===name&&!r.error&&Number.isInteger(r.count)))throw Error('Notice coverage missing '+name);
 }
 for(const k of Object.keys(discovery.sources)){
  if(!found.health?.some(h=>h.key===k&&!h.error&&h.checked===found.checked&&(h.manual||h.success===found.checked)))throw Error('Discovery source missing '+k);
 }
 if(!found.items?.some(i=>!i.stale))throw Error('Missing discovery inventory');
 const items=A.parseReport(report);
 const active=found.items.filter(i=>!i.stale);
 return {day,checked:report.checked_at,projects:report.projects.map(p=>p.id),
  notices:items.filter(r=>!r.evidence.reminder).map(r=>({id:r.id,blocked:r.evidence.blocked,
    confidence:r.evidence.confidence,expired:!!r.evidence.finish&&r.evidence.finish<day})),
  reminders:items.filter(r=>r.evidence.reminder).map(r=>({id:r.id,type:r.evidence.reminder})),
  rechecks:(report.rechecks||[]).length,
  leads:active.map(r=>({id:r.id,revision:r.revision,possible:!!r.matches?.length}))};
}
function summarize(history,decisions={}){
 const notices=history.flatMap(r=>r.notices),ids=new Map(notices.map(n=>[n.id,n]));
 const leads=history.flatMap(r=>r.leads),leadIds=new Map(leads.map(r=>[r.id,r]));
 const reminders=history.flatMap(r=>r.reminders);
 const outcomes={};
 for(const id of ids.keys()){
  const decision=decisions[id]?.decision||'unreviewed';
  outcomes[decision]=(outcomes[decision]||0)+1;
 }
 return {days:history.length,target,dates:history.map(r=>r.day),uniqueProjects:new Set(history.flatMap(r=>r.projects)).size,
  uniqueNoticeMatches:ids.size,repeatNoticeMatches:notices.length-ids.size,
  blockedMatches:[...ids.values()].filter(n=>n.blocked).length,expiredAtLastCheck:[...ids.values()].filter(n=>n.expired).length,
  cachedDecisions:outcomes,closureReminders:reminders.filter(n=>n.type==='closure').length,
  projectReminders:reminders.filter(n=>n.type==='project').length,
  dueRechecks:history.reduce((sum,r)=>sum+r.rechecks,0),
  discoveryLeads:leadIds.size,repeatLeads:leads.length-leadIds.size,
  distinctVersions:new Set(leads.map(l=>l.id+':'+l.revision)).size,
  possibleDuplicates:[...leadIds.values()].filter(l=>l.possible).length};
}
function confirm(history,row,receipt){
 if(!row||!receipt||receipt.status!=='succeeded'||receipt.completed!==history.length+1||
    receipt.imported?.activity!==row.counts?.activity||receipt.imported?.discovery!==row.counts?.discovery||
    !row.counts||receipt.activity!==row.checked||receipt.discovery!==row.discoveryChecked||
    gate(history,row.started)!=='due'||clock(row.started).day!==row.day)
  throw Error('Pilot import not verified. Keep the staged morning for reconciliation.');
 return [...history,row];
}
async function run(scan=false,receipt=null){
 const history=discovery.load(ledger,[]);
 if(!Array.isArray(history)||history.some(r=>!A.validDate(r.day))||new Set(history.map(r=>r.day)).size!==history.length)throw Error('Invalid trial history');
 const started=Date.now(),status=gate(history,started);
 if(receipt){
  const row=discovery.load(pending,null);
  const next=confirm(history,row,receipt);
  atomicWrite(ledger,JSON.stringify(next));
  history.push(row);
  fs.unlinkSync(pending);
 }
 if(scan&&status==='due'){
  // A hard shutdown cannot leave a permanent lock on later mornings.
  const lock=ledger+'.'+clock(started).day+'.lock';
  if(fs.existsSync(lock)&&started-fs.statSync(lock).mtimeMs>7200000)fs.unlinkSync(lock);
  const fd=fs.openSync(lock,'wx');
  try{
   if(gate(discovery.load(ledger,[]),started)!=='due')return;
   const report=await activity.run();
   const found=discovery.load(path.join(discovery.root,'latest.json'),null);
   const row=validate(report,found,started);
   const pair=require('./sync-review-inbox.cjs').snapshot();
   if(pair.activity.checked!==row.checked||pair.discovery.checked!==found.checked)throw Error('Snapshot changed while preparing the import');
   const counts={activity:pair.activity.items.length,discovery:pair.discovery.items.length};
   atomicWrite(pending,JSON.stringify({...row,started,discoveryChecked:found.checked,counts}));
   console.log(JSON.stringify({status:'awaiting sync',activity:row.checked,discovery:found.checked,counts,days:history.length}));
   return;
  }finally{fs.closeSync(fd);fs.unlinkSync(lock);}
 }
 const decisions=discovery.load(path.join(dir,'shared-reviews.json'),{}).activity||{};
 console.log(JSON.stringify({status:gate(history,started),...summarize(history,decisions)}));
}
if(require.main===module){
 const mode=process.argv[2];
 if(mode&&!['--run','--confirm-sync'].includes(mode))throw Error('Unknown pilot action');
 const receipt=mode==='--confirm-sync'?JSON.parse(fs.readFileSync(0,'utf8').trim()):null;
 if(mode==='--confirm-sync'&&!receipt)throw Error('Expected import receipt');
 run(mode==='--run',receipt).catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports={gate,validate,summarize,clock,confirm};
