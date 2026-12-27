'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const W=require('../trackside-walk-core.js'),Data=require('../trackside-walk-data.js');
const D=require('../trackside-infrastructure-dates.js'),sources=require('../scripts/discover-infrastructure.cjs').sources;
const catalog=require('../walk-data/catalog.json');
test('Every discovery source preserves separate decisions, geometry and version in review groups',()=>{
 const items=Object.entries(sources).flatMap(([feed,[agency,place]])=>[1,2].map(n=>Object.freeze({
  name:'Example work '+n,project_id:'A',feed,agency,jurisdiction:place,id:feed+n,state:n===1?'approved':'pending',version:n,geometry:{type:'Point',coordinates:[-84.4,33.7]}
 })));
 const groups=D.discoveryGroups(items);
 assert.equal(groups.length,Object.keys(sources).length);
 for(const g of groups){assert.equal(g.members.length,2);assert.equal(g.kind,'project');}
 assert.deepEqual(groups.flatMap(g=>g.members),items);
 assert.equal(D.discoveryGroups(items.filter(i=>i.state==='pending')).flatMap(g=>g.members).length,groups.length);
});
test('Same street groups features for inspection without merging directions, jurisdictions or project IDs',()=>{
 const sample={agency:'Public works',jurisdiction:'A',name:'Drew Valley Rd · proposed sidewalk N'};
 const groups=D.discoveryGroups([sample,{...sample,name:'Drew Valley Road · proposed sidewalk S'},
  {...sample,jurisdiction:'B'},{...sample,name:'North Drew Valley Road · proposed sidewalk N'},
  {...sample,project_id:'A'},{...sample,project_id:'B'},{id:'r1',name:'Unknown'},{id:'r2',name:'Unknown'}]);
 assert.deepEqual(groups.map(g=>g.members.length),[2,1,1,1,1,1,1]);
});
test('A deliberate nearby proxy stays on the clicked edge, never connects disconnected ways or exceeds 100 m',()=>{
 const graph=W.build(Data.unpack({encoding:'sidewalks-1',nodes:[[1,0,0],[2,.0001,0],[3,0,.00015],[4,.004,.00015]],ways:[[1,[1,2],0],[2,[3,4],0]]}).data);
 const center=[0,0],first=W.nearest(graph,center,100),r=W.reach(graph,{point:first.point,edge_id:first.edge.id},720);
 const other=W.otherPaths(graph,center,r);
 assert.equal(other.length,1);assert.equal(other[0].way_id,2);
 assert.equal(W.pickProxy(graph,center,other[0],[.001,.00015]),null);
 assert.equal(W.pickProxy(graph,center,other[0],center),null);
 const selected=W.pickProxy(graph,center,other[0],[.0003,.00015]);
 assert.ok(selected.selectedProxy);
 assert.deepEqual(W.reach(graph,selected,720).segments.map(s=>s.edge.way_id),[2]);
 assert.deepEqual(r.segments.map(s=>s.edge.way_id),[1]);
});
test('Local lookup uses exact saved files and requires full coverage for stop and project',async()=>{
 const get=file=>fs.readFileSync(path.join(__dirname,'..',file));
 const loader=Data.create({core:W,fetcher:async url=>({ok:true,json:()=>JSON.parse(get(url.split('?')[0]))})});
 const index=await loader.list(),entries=index.snapshots.filter(e=>e.local_bus);
 assert.ok(entries.length);
 for(const e of entries){
  assert.equal(crypto.createHash('sha256').update(get(e.file)).digest('hex'),e.sha256);
  assert.equal(loader.matchingSnapshot({snapshots:[e]},e.center),undefined);
 }
 const sample=entries.find(e=>e.source_way_count>20);
 assert.ok(W.build((await loader.loadEntry(sample)).data,{sidewalksOnly:true}).edges.length);
 assert.equal(loader.comparisonEntries({snapshots:[sample]},sample.center,sample.center).length,1);
 assert.equal(loader.comparisonEntries({snapshots:[sample]},[-80,35],sample.center).length,0);
 assert.equal(loader.comparisonEntries({snapshots:[{...sample,radius_m:1800}]},sample.center,sample.center).length,0);
 await assert.rejects(loader.loadEntry({...sample,file:'../private.json'}));
});
