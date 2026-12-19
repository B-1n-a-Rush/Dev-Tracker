const fs=require('node:fs');
const {runtimeFile,atomicWrite}=require('./check-infrastructure-source.cjs');
const {captureRegional}=require('./check-regional-infrastructure-feeds.cjs');
const {capturePages}=require('./gdot-project-pages.cjs');
const source=require(runtimeFile('trackside-infrastructure-sources.js')).find(s=>s.kind==='gdot');
const dates=require(runtimeFile('trackside-infrastructure-dates.js'));
const filename=runtimeFile('trackside-gdot-schedules.js');
const prefix='window.TracksideGdotSchedules=';
function readSnapshot(){
  if(!fs.existsSync(filename))return {projects:{}};
  const data=fs.readFileSync(filename,'utf8').trim();
  if(!data.startsWith(prefix)||!data.endsWith(';'))throw Error('Invalid GDOT snapshot');
  return JSON.parse(data.slice(prefix.length,-1));
}
function reviewFlag(page,day){
  if(!page)return null;
  if(page.conflict)return 'Multiple GDOT records have different dates or progress';
  if(page.completed&&page.completed>day)return 'Work completion is in the future';
  const end=page.completed||page.scheduled;
  if(page.notice&&end&&end<page.notice)return 'Completion precedes notice to proceed';
  if(page.completed)return 'Work completion reported while the GDOT GIS phase remains open';
  if(page.scheduled&&page.scheduled<day)return 'Scheduled completion passed without a work completion date';
  return null;
}
function monitoredRecord(record,page,day) {
  if(!page)return record;
  return {...record,fields:{...record.fields,
    'Notice to proceed':page.notice,'Scheduled completion':page.scheduled,
    'Work completion':page.completed,'Construction program years':page.years.join(', ')||null,
    'Schedule review':reviewFlag(page,day)}};
}
async function refreshGdot({log,check= captureRegional,fetchPages=capturePages,prior=readSnapshot(),now=new Date()}={}){
  const gis=await check(source);
  const ids=[...new Set(gis.records.map(r=>r.id))].sort();
  if(!ids.length||ids.length<Object.keys(prior.projects).length*.75)throw Error('GDOT inventory shrank unexpectedly. Retaining the previous snapshot.');
  const {records,failures}=await fetchPages(ids,{log});
  const checkedAt=now.toISOString();
  const day=new Date(dates.atlantaDay(now)).toISOString().slice(0,10);
  const projects={};
  for(const id of ids){
    const fresh=records[id],old=prior.projects[id];
    if(fresh)projects[id]=fresh;
    else if(old)projects[id]={...old,retained:true};
  }
  if(!Object.keys(records).length)throw Error('No GDOT schedule pages could be read. Retaining the previous snapshot.');
  return {snapshot:{checkedAt,failed:failures.length,projects},failures,
    records:gis.records.map(r=>monitoredRecord(r,projects[r.id],day)),editedAt:gis.editedAt};
}
function writeSnapshot(snapshot){
  atomicWrite(filename,prefix+JSON.stringify(snapshot)+';\n');
}
module.exports={refreshGdot,writeSnapshot,reviewFlag,monitoredRecord};
if(require.main===module)refreshGdot({log:console.log}).then(result=>{
  const {snapshot,failures}=result;
  writeSnapshot(snapshot);
  const values=Object.values(snapshot.projects);
  console.log({projects:values.length,notice:values.filter(v=>v.notice).length,scheduled:values.filter(v=>v.scheduled).length,
    completed:values.filter(v=>v.completed).length,yearOnly:values.filter(v=>!v.notice&&!v.scheduled&&!v.completed&&v.years.length).length,
    failed:failures.length,examples:failures.slice(0,4)});
}).catch(e=>{console.error(e.message);process.exitCode=1;});
