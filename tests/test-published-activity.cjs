'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const A=require('../trackside-activity'),D=require('../trackside-infrastructure-dates');
const GIS=require('../trackside-shape-data'),Bus=require('../trackside-bus-core'),Capital=require('../trackside-coordination-core');
const day='2026-12-21',end=A.add(day,3),later=A.add(day,6);
const parent=A.publishedProject({id:'a'.repeat(64),name:'Main Street',agency:'Sample agency',jurisdiction:'Atlanta',
 category:'Sidewalks',url:'https://example.org/project',publishedAt:day,start:day,finish:later,
 geometry:{type:'LineString',coordinates:[[-84.405,33.75],[-84.395,33.75]]}});
const activity={...A.selection(parent,0,0.2,0.8),status:'scheduled',published:day,start:day,finish:later,validThrough:end,
 limits:'First to Second',url:'https://example.org/notice'};
const id='b'.repeat(64),snapshot={id,infrastructure_id:parent.id,parentPublishedAt:day,activity};

test('a withdrawn or expired publication remains available in the private queue, separate from edits',()=>{
 const draft={...activity,validThrough:undefined,limits:'Private revision',recheck:later,excerpt:'Private evidence'};
 const decisions={[id]:{id,infrastructure_id:parent.id,decision:'approved',review_version:2,activity:draft,recheck_on:later}};
 const publications={[id]:{version:1,sequence:1,segment:snapshot}};
 const inbox=published=>A.mergeInbox('activity',{report:{items:[]},decisions,publications,published},day);
 const data=inbox([snapshot]);
 assert.equal(data.items.length,1);
 assert.equal(data.items[0].activity.limits,'Private revision');
 assert.equal(data.items[0].released,true);
 assert.equal(data.items[0].publication.segment.activity.limits,'First to Second');
 assert.equal(inbox([]).items[0].released,false);
 publications[id]={version:2,sequence:2,segment:null};
 const withdrawn=inbox([]);
 assert.equal(withdrawn.items[0].publication.sequence,2);
 assert.equal(A.state(withdrawn.items[0],day),'approved');
 assert.equal(withdrawn.published.length,0);
});
test('only a matching, current work segment can replace the full alignment in screening',()=>{
 const check=(p,a,date=day)=>A.attach([p],[{...snapshot,activity:a}],date);
 assert.equal(check(parent,activity,end).impacts[0].projectId,parent.id);
 for(const result of [check(parent,activity,A.add(end,1)),check(parent,{...activity,finish:day},end),
  check({...parent,updated:end},activity),check({...parent,complete:true},activity),
  check(parent,{...activity,status:'reopened'}),check(parent,{...activity,from:0}),
  check(parent,{...activity,validThrough:undefined}),A.attach([parent],[],day)]){
  assert.equal(result.impacts[0].id,parent.id);
  assert.equal(result.mapped[0].activities,undefined);
  assert.deepEqual(GIS.activityFeatures(result.mapped),[]);
 }
});
test('work limits and timing reach both impact tools and GIS without changing the agency record',()=>{
 const route={line_id:'route',line_name:'123 Demo',geometry:{type:'MultiLineString',coordinates:[[[-84.4,33.74],[-84.4,33.76]]]}};
 const index=Bus.buildIndex({network_key:'test',routes:[route],directions:[{dir_id:'d',line_id:'route',geometry:route.geometry}],
  relationships:[{dir_id:'d',stop_id:'stop'}],stops:[{stop_id:'stop',geometry:{type:'Point',coordinates:[-84.4,33.75]}}]},
  {routes:[{route_short_name:'123',route_long_name:'Demo',route_type:'3'}]});
 for(const status of ['scheduled','active']){
  const {mapped,impacts}=A.attach([parent],[{...snapshot,activity:{...activity,status}}],day);
  assert.equal(mapped[0].sourceStatus,'Phase unconfirmed');
  assert.deepEqual(mapped[0].geometry,parent.geometry);
  assert.equal(impacts.length,1);
  assert.deepEqual(impacts[0].geometry,activity.geometry);
  assert.equal(D.constructionOutlook(impacts[0],Date.parse(day)).group,status==='active'?'under-construction':'estimated-current');
  assert.equal(D.constructionOutlook(impacts[0],Date.parse(later)).issue,'overdue');
  assert.equal(Capital.screen({rows:impacts,route,start:day,finish:day}).overlaps,1);
  assert.equal(Bus.screen(index,impacts,{route:'route'}).findings.length,1);
  const [feature]=GIS.activityFeatures(mapped);
  assert.deepEqual(feature.geometry,activity.geometry);
  assert.equal(feature.properties.project_id,parent.id);
  assert.equal(feature.properties.id,id);
  assert.equal(feature.properties.status,status);
  assert.equal(feature.properties.valid_to,end);
  assert.deepEqual(GIS.activityFeatures([{...parent,localDiscovery:true,activities:[activity]}]),[]);
  assert.deepEqual(GIS.activityFeatures([{...parent,activities:[{...activity,validThrough:undefined,recheck:end}]}]),[]);
 }
});
