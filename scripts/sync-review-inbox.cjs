// Trusted scanner only. No hosted credentials or report files in the Pages build.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const discovery=require('./discovery-review.cjs');
const {localStore}=require('./serve-activity-pilot.cjs');
const {atomicWrite}=require('./check-infrastructure-source.cjs');
const A=require('../trackside-activity.js');
const root=path.resolve(__dirname,'../work/infrastructure-refresh');
const dir=path.join(root,'activity');
const cache=path.join(root,'shared-reviews.json');
function snapshot(){
 const d=discovery.store().read(),{items,saved,note}=localStore(dir).read();
 const current=JSON.parse(fs.readFileSync(path.join(dir,'latest.json'),'utf8'));
 if(Object.keys(saved).length||d.items.some(x=>x.review))throw Error('Check unmerged legacy decisions before syncing.');
 if(!d.checked||!d.items.some(r=>!r.stale)||!current.projects?.length||!current.coverage?.some(row=>!row.error))
  throw Error('Incomplete scan. Keep the previous private snapshots.');
 const checks=Object.fromEntries(current.projects.flatMap(p=>(p.checks||[]).filter(c=>/^[0-9a-f]{64}$/.test(c.ref)).map(c=>[c.ref,c])));
 return {discovery:{...d,items:d.items.map(({version,state,review,changed,...r})=>r)},
  activity:{checked:current.checked_at,checks,note:note.replace('Decisions saved locally.','Shared admin review. Approvals stay in the admin map preview.'),
   items:A.parseReport({schema:'tracker.activity.1',findings:items})}};
}
function importDecisions(data){
 for(const k of ['discovery','activity']){
  if(!data?.[k]||Array.isArray(data[k])||typeof data[k]!=='object')throw Error('Invalid decision cache.');
  for(const [id,d] of Object.entries(data[k])){
   if(!/^[0-9a-f]{64}$/.test(id)||!(k==='activity'?d?.id===id&&d?.review_version>0:d?.version>0&&d?.revision))throw Error('Invalid decision.');
  }
 }
 atomicWrite(cache,JSON.stringify(data));
}
if(require.main===module){
 const mode=process.argv[2];
 if(mode==='push'){
  process.stdout.write(Buffer.from(JSON.stringify(snapshot())).toString('base64'));
 }else if(mode==='pull'){
  // Read the authenticated, read-only export from an ignored temporary file.
  const file=path.join(root,'shared.b64');
  const data=JSON.parse(Buffer.from(fs.readFileSync(file,'utf8').trim(),'base64').toString('utf8'));
  importDecisions(data);
  fs.unlinkSync(file);
  console.log('Loaded decisions',Object.keys(data.discovery).length,Object.keys(data.activity).length);
 }else throw Error('Expected push or pull.');
}
module.exports={snapshot,importDecisions};
