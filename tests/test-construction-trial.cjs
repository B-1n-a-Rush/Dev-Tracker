'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const T=require('../scripts/construction-trial.cjs'),catalog=require('../trackside-infrastructure-sources.js');
const sources=require('../scripts/discover-infrastructure.cjs').sources;
const activity=require('../scripts/check-construction-activity.cjs');
const at='2026-12-28T12:00:00.000Z';
function pair(){
 const report={schema:'tracker.activity.1',checked_at:at,projects:[{id:'p'}],warnings:[],findings:[],
  transit:{sites:1,capital:1,network:true},feeds:catalog.filter(s=>!s.kind.endsWith('-permit')).map(s=>({source:s.id,records:1})),
  coverage:[...activity.feeds.map(f=>f[0]),'Atlanta Watershed'].map(source=>({source,count:2}))};
 const found={checked:at,items:[{id:'a',revision:'1',matches:[]}],health:Object.keys(sources).map(key=>({key,checked:at,success:at}))};
 return {report,found};
}
test('Trial runs once per successful Atlanta morning, skips late runs and stops at seven',()=>{
 assert.equal(T.gate([],at),'due');
 assert.equal(T.gate([{day:'2026-12-28'}],'2026-12-28T16:00Z'),'already checked');
 assert.equal(T.gate([],'2026-12-28T17:00Z'),'outside morning');
 assert.equal(T.gate([],'2027-07-12T15:00Z'),'due');
 assert.equal(T.gate([],'2027-07-12T16:00Z'),'outside morning');
 assert.equal(T.gate(Array.from({length:7},(_,i)=>({day:'2026-12-'+(10+i)})),at),'complete');
});
test('Partial, stale, missing project, activity or discovery inputs do not count',()=>{
 for(const mutate of [a=>a.feeds.pop(),a=>a.warnings.push('offline'),a=>a.coverage.pop(),a=>a.transit.network=false,
  (a,b)=>b.health.pop(),(a,b)=>b.health[1].error='offline',(a,b)=>b.checked='2026-12-28T11:49Z',a=>a.projects=[]]){
  const {report,found}=pair();mutate(report,found);
  assert.throws(()=>T.validate(report,found,at));
 }
});
test('Only a matching receipt for both private queues advances a morning, once',()=>{
 const row={day:'2026-12-28',started:Date.parse(at),checked:at,discoveryChecked:at,counts:{activity:0,discovery:3}};
 const ok={status:'succeeded',completed:1,imported:row.counts,activity:at,discovery:at};
 for(const override of [{completed:2},{status:'partial'},{discovery:null},{activity:'old'},{imported:{activity:0,discovery:1}}])
  assert.throws(()=>T.confirm([],row,{...ok,...override}));
 const history=T.confirm([],row,ok);
 assert.deepEqual(history,[row]);
 assert.throws(()=>T.confirm(history,row,{...ok,completed:2}));
});
test('Notice repetition, rechecks, duplicate candidates, decisions and changed leads stay separate',()=>{
 const {report,found}=pair();
 const one=T.validate(report,found,at);
 one.notices=[{id:'abc',blocked:true}];one.reminders=[{type:'closure'}];
 const two={...one,day:'2026-12-29',reminders:[{type:'project'}],leads:[{id:'a',revision:'2',possible:true}]};
 const result=T.summarize([one,two]);
 assert.equal(result.cachedDecisions.unreviewed,1);
 assert.equal(result.repeatNoticeMatches,1);assert.equal(result.uniqueNoticeMatches,1);
 assert.equal(result.projectReminders,1);assert.equal(result.closureReminders,1);
 assert.equal(result.discoveryLeads,1);assert.equal(result.distinctVersions,2);
 assert.equal(result.possibleDuplicates,1);
});
