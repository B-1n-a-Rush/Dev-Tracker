const {test}=require('node:test');
const assert=require('node:assert/strict');
const recovery=require('../trackside-infrastructure-cache');
const status=require('../trackside-data-status-core');
const land=require('../trackside-land-core');
const view=require('../trackside-map-view-core');
const snapshot=require('../trackside-fulton-snapshot.json');
const fulton=require('../trackside-infrastructure-sources').find(s=>s.kind==='fulton');
const copy=()=>recovery.fultonCopy(snapshot,land.joinFulton);
const failed={status:'rejected',reason:Error('HTTP 503')};
const tomorrow='2026-12-20T17:00:00Z';

test('Fulton fallback uses only matched locations and keeps unmatched inventory out of proximity totals',()=>{
 const c=copy(),rows=c.value.features;
 assert.equal(rows.length,snapshot.projects.length);
 assert.ok(rows.some(r=>r.geometry));
 assert.ok(rows.some(r=>!r.geometry));
 const allowed=new Set(snapshot.points.map(p=>p.project_id.trim().replace(/\s+/g,'').replace(/-0+(\d+)$/,'-$1').toUpperCase()));
 for(const r of rows){
  if(r.geometry)assert(allowed.has(r.properties.project_id.trim().replace(/\s+/g,'').replace(/-0+(\d+)$/,'-$1').toUpperCase()));
  assert(!('editor' in r.properties));
 }
 assert(!snapshot.points.some(p=>'creator'in p||'editor'in p));
});
test('A public source retries once, and rejects an empty or unmappable Fulton response',async()=>{
 let calls=0;
 const current=copy().value;
 assert.equal(await recovery.retrieve(fulton,async()=>{if(!calls++)throw Error('Unavailable');return current},async()=>{}),current);
 assert.equal(calls,2);
 for(const v of [{features:[]},{features:[{properties:{},geometry:null}]},{...current,truncated:true}]){
  await assert.rejects(recovery.retrieve(fulton,async()=>v,async()=>{}));
 }
});
test('Fulton failure prefers a newer successful download, reports partial coverage and preserves its date',async()=>{
 const memory=new Map(),archive=copy();
 let stored;
 async function storage(s,write){if(write)stored=write;return stored;}
 const recover=async results=>{
  await recovery.prepare([fulton],results,memory,tomorrow,async()=>archive,storage);
  return status.retainSources([fulton],results,memory,tomorrow)[0];
 };
 const first=await recover([failed]);
 assert.equal(first.ok,false);
 assert.equal(first.cached,true);
 assert.equal(land.coverageState([first]),'partial');
 assert.match(recovery.warning([first]),/Fulton municipal TSPLOST unavailable.*saved/);
 assert.equal(stored,undefined);
 const live=await recover([{status:'fulfilled',value:archive.value}]);
 assert.equal(live.cached,false);
 memory.clear();
 const next=await recover([failed]);
 assert.equal(next.lastSuccess,tomorrow);
 assert.equal(next.ok,false);
 assert.equal(stored.at,tomorrow);
});
test('Cached data can be explicitly retained without recording a successful live check',()=>{
 const r=status.create();
 const id='infra:fulton-tsplost';
 r.failure(r.begin(id),{retained:true,savedAt:snapshot.at});
 assert.equal(r.get(id).available,true);
 assert.equal(r.get(id).lastSuccess,undefined);
 assert.equal(r.get(id).state,'error');
 assert.equal(r.get(id).savedAt,snapshot.at);
});
test('Saved infrastructure stays visible without overwriting shared findings',()=>{
 const rows=[{id:'a',source:fulton},{id:'b',source:{id:'other'}},{id:'c',identitySourceId:fulton.id}];
 const findings=rows.map(r=>({project_id:r.id}));
 const partial=recovery.currentFindings(findings,rows,[{source:fulton,ok:false,cached:true}]);
 assert.deepEqual(partial,[{project_id:'b'}]);
 assert.equal(findings.length,3);
 assert.equal(recovery.currentFindings(findings,rows,[{source:fulton,ok:true}]),findings);
});
test('Shared stop link preserves the route preview independently of the project filter',async()=>{
 const state={v:1,map:[33.809,-84.46,15],filters:{localBusRoute:'route51'},selection:{type:'bus-stop',id:'600034',routeId:'route14',privateNotes:'omit'}};
 const link=await view.buildUrl('https://example.test/',state);
 const result=await view.readUrl(link);
 assert.deepEqual(result.selection,{type:'bus-stop',id:'600034',routeId:'route14'});
 assert.equal(result.filters.localBusRoute,'route51');
 assert.deepEqual(result.map,state.map);
 const direct=view.normalize({...state,filters:{}});
 assert.equal(direct.selection.id,'600034');
 for(const patch of [{id:''},{routeId:undefined},{routeId:' '},{routeId:'x'.repeat(161)}])assert.throws(()=>view.normalize({...state,selection:{...state.selection,...patch}}));
});
