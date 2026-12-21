const test=require('node:test');
const assert=require('node:assert/strict');
const C=require('../trackside-digest-core');

function sample(id){
 const then='2026-12-01T00:00:00Z',now='2026-12-21T00:00:00Z';
 const group=(...items)=>({ok:true,at:now,items});
 const project=units=>C.cleanRecord({type:'project',id:'a',title:'Housing',values:{units}});
 const pair=source=>C.cleanRecord({type:'overlap',id:source,sourceGroups:['schedules','infra:'+source]});
 const scope=C.scope(id==='a'?{type:'station',geometry:{type:'Point',coordinates:[-84.39,33.75]}}:{type:'bus',key:id,basis:'stops'});
 const watch={id,name:'Watch '+id,signature:id,createdAt:then,reviewedAt:then,scope,baseline:{
  projects:{at:then,items:[project(3)]},schedules:{at:then,items:[]},
  'infra:prior':{at:then,items:[]},overlaps:{at:then,items:[]}
 }};
 const current={signature:id,groups:{
  projects:group(project(9)),schedules:group(),'infra:prior':group(),
  overlaps:group(pair('prior'),pair('new')),
  'infra:new':group(C.cleanRecord({type:'infrastructure',id:'1',title:'Sidewalk'})),
  'infra:capped':{...group(),partial:true},'infra:failed':{ok:false,error:'Unavailable'}
 }};
 return {watch,current,groups:C.missingSources(watch,current)};
}

test('Starting new sources together preserves pending edits, unrelated overlaps and review dates',()=>{
 const requests=[sample('a'),sample('b')],before=requests.map(r=>r.watch);
 const {watches,updated}=C.startMissingSources(before,requests);
 assert.equal(updated,2);
 for(const [i,{watch,current,groups}] of requests.entries()){
  assert.deepEqual(groups,['infra:new']);
  const delta=C.changes(watch,current);
  assert.deepEqual(delta.items.map(item=>item.kind),['updated','new-overlap']);
  assert.deepEqual(C.changes(watches[i],current).items,delta.items);
  assert.equal(watches[i].reviewedAt,watch.reviewedAt);
  assert.equal(watches[i].baseline['infra:new'].items.length,1);
  assert.deepEqual(watches[i].baseline.projects,watch.baseline.projects);
  assert.equal(watch.baseline['infra:new'],undefined);
  assert.deepEqual(C.missingSources(watches[i],current),[]);
 }
 assert.deepEqual(C.startMissingSources(watches,requests),{watches,updated:0});
});

test('Missing sources skip unavailable checks and changed boundaries. Stale bulk actions cannot partly write',()=>{
 const a=sample('a'),b=sample('b');
 assert.deepEqual(C.missingSources(b.watch,{...b.current,error:'offline'}),[]);
 assert.deepEqual(C.missingSources(b.watch,{...b.current,incomplete:true}),[]);
 assert.deepEqual(C.missingSources(b.watch,{...b.current,signature:'other'}),[]);
 const replaced={...b.watch,scope:{type:'station'}};
 assert.throws(()=>C.startMissingSources([a.watch,replaced],[a,b]),/watch changed/);
 assert.throws(()=>C.startMissingSources([a.watch],[a,b]),/watch changed/);
 assert.equal(a.watch.baseline['infra:new'],undefined);
 const latest=structuredClone(a.watch);
 latest.baseline.projects.items=a.current.groups.projects.items;
 const result=C.startMissingSources([latest],[a]);
 assert.deepEqual(result.watches[0].baseline.projects,latest.baseline.projects);
});

test('The All watches button adds both available sources in one local save and disappears after use',async()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const {context}=require('./helpers/bus-dom.cjs').harness();
 const code=fs.readFileSync(require.resolve('../trackside-digest.js'),'utf8');
 const requests=[sample('a'),sample('b')];
 let persisted,writes=0;
 const storage={getItem:()=>persisted,setItem:(_,data)=>{persisted=data;writes++;}};
 const root=context.document.createElement('div');
 const watches=C.write(storage,requests.map(r=>r.watch));
 const results=new Map(requests.map(r=>[r.watch.id,r.current]));
 Object.assign(context,{C,root,localStorage:storage,results,A:{sourceResults:[{source:{id:'new',name:'New agency'}}]},
  busy:false,storageError:'',say(msg,error){assert(!error,msg);},commit(next){C.write(storage,next);},
  render(){root.replaceChildren();context.offerMissingSources(root,C.read(storage));}
 });
 vm.runInContext(code.slice(code.indexOf('const $=id'),code.indexOf('const dialog='))+
  code.slice(code.indexOf('function startMissing('),code.indexOf('function selectedWatch(')),context);
 context.offerMissingSources(root,watches);
 assert.match(root.textContent,/Watch a.*New agency.*Watch b.*New agency/);
 const button=root.children[0].children.find(el=>el.tagName==='BUTTON');
 assert.match(button.textContent,/all 2 watches/);
 await button.click();
 assert.equal(writes,2); // One initial fixture write and one bulk save.
 assert.equal(root.children.length,0);
 for(const stored of C.read(storage)){
  assert(stored.baseline['infra:new']);
  assert.equal(C.changes(stored,results.get(stored.id)).items.length,2);
 }
});
