'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const A=require('../trackside-activity'),Bus=require('../trackside-bus-core'),Capital=require('../trackside-coordination-core');
const GIS=require('../trackside-shape-data'),D=require('../trackside-infrastructure-dates');
const id='a'.repeat(64),revision='b'.repeat(64),today='2026-12-21';
const project={id,name:'Reviewed work',agency:'Sample agency',jurisdiction:'Atlanta',municipality:'Atlanta',category:'Sidewalks',
 url:'https://example.org/work',limits:'From A to B',start:'2026-12-20',finish:'2027-03-01',publishedAt:today,
 geometry:{type:'LineString',coordinates:[[-84.405,33.75],[-84.395,33.75]]}};
test('private revisions stay separate and removed sources remain available for withdrawal',()=>{
 const decisions={[id]:{state:'approved',version:2,revision,limits:'Draft change',recheck:'2026-12-23'}};
 const publications={[id]:{version:1,sequence:1,project}};
 const report={items:[{id,revision}]};
 const queue=()=>A.mergeInbox('discovery',{report,decisions,publications},today);
 assert.equal(queue().items[0].review.limits,'Draft change');
 assert.equal(queue().published[0].limits,project.limits);
 assert.equal(queue().items.length,1);
 report.items=[];
 assert.equal(queue().items[0].state,'stale');
 assert.equal(queue().items[0].publication.sequence,1);
 publications[id]={version:2,sequence:2,project:null};
 report.items=[{id,revision}];
 assert.equal(queue().published.length,0);
 assert.equal(queue().items[0].state,'approved');
 assert.equal(queue().items[0].publication.sequence,2);
});
test('published points and lines reach capital, local bus and GIS with estimated construction timing',()=>{
 const route={line_id:'route',line_name:'123 Demo',geometry:{type:'MultiLineString',coordinates:[[[-84.4,33.74],[-84.4,33.76]]]}};
 const index=Bus.buildIndex({network_key:'test',routes:[route],directions:[{dir_id:'d',line_id:'route',geometry:route.geometry}],
  relationships:[{dir_id:'d',stop_id:'stop'}],stops:[{stop_id:'stop',geometry:{type:'Point',coordinates:[-84.4,33.75]}}]},
  {routes:[{route_short_name:'123',route_long_name:'Demo',route_type:'3'}]});
 for(const geometry of [project.geometry,{type:'Point',coordinates:[-84.4,33.75]}]){
  const row=A.publishedProject({...project,geometry,reviewed_by:'private',recheck:'private'});
  assert.equal(row.id,'discovered:'+id);
  assert.equal(D.eligible(row),false);
  assert.equal(Capital.screen({rows:[row],route,start:today,finish:today}).overlaps,1);
  assert.equal(Bus.screen(index,[row],{route:'route'}).findings[0].project_id,row.id);
  assert.equal(Bus.phases(row)[0].timing_scope,'construction');
  assert.equal(Bus.phases(row)[0].certainty,'estimated');
  const exportRow=GIS.infrastructure([row],[],today).features[0];
  assert.deepEqual(exportRow.geometry,geometry);
  assert.equal(exportRow.properties.source_url,project.url);
  assert.equal(exportRow.properties.construction_finish,project.finish);
  assert.equal(exportRow.properties.work_limits,project.limits);
  assert.doesNotMatch(JSON.stringify(exportRow),/private/);
 }
});
