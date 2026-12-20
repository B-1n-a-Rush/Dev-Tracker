const {test}=require('node:test');
const assert=require('node:assert/strict');
const P=require('../trackside-bus-proximity.js');
const A=require('../trackside-area-core.js');
const C=require('../trackside-digest-core.js');
const today=Date.UTC(2026,11,19),day=86400000;

test('Bus brief uses the selected served stops and preserves unknown homes, phases and inactive rows',()=>{
 const project={id:'a',name:'Project A',lat:33.68,lng:-84.44,status:'Planning',residentialUnits:30};
 const rows=A.summarize([project,project,{...project,id:'b',name:'B',status:'Canceled'},
  {...project,id:'c',name:'C',residentialUnits:null},{...project,id:'d',name:'D',lat:33.7}]);
 const stops=new Set([{id:'far',point:P.projectPoint(-84.441,33.68)},{id:'near',point:P.projectPoint(-84.44,33.68)}]);
 const result=P.routeDevelopments(rows.rows,stops);
 assert.equal(result.length,4);
 assert.equal(result[0].stop.id,'near');
 assert.equal(result[0].distanceMeters,0);
 assert.equal(result.find(row=>row.project.id==='c').units,null);
 assert.equal(result[3].stop,undefined);
 assert.equal(rows.units,60);
 assert.equal(rows.inactive.length,1);
 assert.equal(P.stopLabel({name:'EAST POINT STATION - BAY B'}),'East Point Station - Bay B');
 assert.equal(P.stopLabel({name:'MLK JR DR SW'}),'MLK Jr Dr SW');
 assert.equal(P.feetLabel(263),'860 ft');
 assert.equal(P.feetLabel(0),'Under 10 ft');
});
test('Stop radius includes the boundary and excludes projects even slightly beyond it',()=>{
 const stop={point:[100,0]};
 assert.ok(P.nearestStop([100,P.radiusMeters],[stop]));
 assert.equal(P.nearestStop([100,P.radiusMeters+.01],[stop]),null);
 assert.equal(P.nearestStop(null,[stop]),null);
});
function entry(type,values={},fields=[],kind='updated'){
 return {key:'group|'+type,group:type==='project'?'projects':type,kind,record:{title:'Activity',id:'one',type,values},fields,checkedAt:'2026-12-19T10:00:00Z'};
}
const windowChange={key:'windows',before:[],after:[{start:'2027-01-02'}]};
const work=(start,scope='construction',finish='')=>entry('infrastructure',{windows:[{start,finish,scope}]},[windowChange]);
test('Filters distinguish new inventory, actual timing changes, upcoming work and permits',()=>{
 const change=work(today+90*day);
 assert.equal(C.matchesUpdate(change,'upcoming',today),true);
 assert.equal(C.matchesUpdate(change,'schedule-change',today),true);
 assert.equal(C.matchesUpdate(change,'new-infrastructure',today),false);
 assert.equal(C.matchesUpdate(entry('infrastructure',{},[],'new-in-watch'),'new-infrastructure',today),true);
 assert.equal(C.matchesUpdate(entry('schedule',{},[{key:'verified'}]),'schedule-change',today),false);
 assert.equal(C.matchesUpdate(entry('sr2t',{start:'2027-01-23'},[{key:'finish'}]),'schedule-change',today),true);
 assert.equal(C.matchesUpdate(entry('project',{},[{key:'status'}]),'project',today),true);
 assert.equal(C.matchesUpdate(work('2027-01-03','permit'),'upcoming',today),true);
 for(const item of [work(today),work(today+91*day),work('2027'),work('2027-01-04','project-context'),
  work('2027-01-04','construction','2026-12-01'),entry('sr2t',{start:'2027-01-03',status:'Complete'}),entry('overlap',{start:'2027-01-03'})]){
  assert.equal(C.matchesUpdate(item,'upcoming',today),false);
 }
});
test('Weekly summary counts pending comparisons first seen Monday to Sunday, including across a reload',()=>{
 const watch={id:'a'},change=work('2027-01-02'),delta={items:[change],errors:[],initial:[]};
 const updates=[{watch,delta}];
 const seen=C.observeUpdates(updates,new Map(),today);
 const first=C.weeklySummary(C.groupUpdates(updates),today);
 assert.deepEqual(first,{start:Date.UTC(2026,11,14),end:Date.UTC(2026,11,21),updates:1,watches:1,schedules:1,upcoming:1});
 const restored=C.observeUpdates([{watch,delta:null}],new Map(JSON.parse(JSON.stringify([...seen]))),today+day);
 C.observeUpdates(updates,restored,today+2*day);
 assert.equal(C.weeklySummary(C.groupUpdates(updates),today+2*day).updates,0);
 assert.equal(C.groupUpdates(updates).length,1);
 change.fields=[{key:'windows',before:[],after:[{start:'2027-01-04'}]}];
 C.observeUpdates(updates,restored,today+2*day);
 assert.equal(C.weeklySummary(C.groupUpdates(updates),today+2*day).updates,1);
 assert.equal(C.observeUpdates([{watch,delta:{...delta,items:[]}}],seen,today).size,0);
});
test('One shared development change is counted once across two watches',()=>{
 const field={key:'units',before:320,after:339};
 const updates=['a','b'].map(id=>({watch:{id},delta:{items:[entry('project',{},[field])],errors:[],initial:[]}}));
 C.observeUpdates(updates,new Map(),today);
 const summary=C.weeklySummary(C.groupUpdates(updates),today);
 assert.equal(summary.watches,2);
 assert.equal(summary.updates,1);
});
test('Permit updates retain a separate timing scope',()=>{
 const r=C.infrastructure({id:'permit',source:{kind:'utility-permit',id:'example'},name:'Work permit',permit:true,
  geometry:{type:'Point',coordinates:[-84.44,33.68]},start:'2027-01-02',finish:'2027-02-01'});
 assert.equal(r.values.windows[0].scope,'permit');
 assert.equal(C.matchesUpdate(entry('infrastructure',r.values,[],'new-record'),'upcoming',today),true);
});
