const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const relative=fs.existsSync(path.resolve(__dirname,'../outputs/index.html'))?'../outputs':'..';
const C=require(relative+'/trackside-area-core.js');
test('Master plans remain visible and do not add their buildout a second time',()=>{
 const master={id:'regional-19',status:'Construction',residentialUnits:2000,retailSpaceSqFt:900000};
 const mitchell={id:'regional-29',status:'Complete',residentialUnits:304,retailSpaceSqFt:16500};
 const phoenix={id:'regional-16',status:'Complete',projectType:'Commercial',residentialUnits:0,hotelUnits:292,retailSpaceSqFt:11000};
 const summary=C.summarize([master,mitchell,phoenix,mitchell]);
 assert.equal(summary.rows.length,3);
 assert.equal(summary.masterPlans[0].units,2000);
 assert.equal(summary.units,304);
 assert.equal(summary.hotel,292);
 assert.equal(summary.retail,27500);
 assert.equal(summary.stages.Construction.rows.length,0);
 assert.deepEqual(summary.stages.Complete.rows.map(row=>row.project.id),['regional-29','regional-16']);
 assert.equal(C.summarize([master]).known,0);
});
test('The housing denominator distinguishes unknown, non-housing and reported zero',()=>{
 const input=[{id:'a',projectType:'Mixed-use',status:'Planning',residentialUnits:0},
 {id:'b',projectType:'Commercial',status:'Complete',residentialUnits:0},
 {id:'c',projectType:'Residential',status:'Planning',residentialUnits:0,metadata:{reported_residential_units:0}},
 {id:'d',projectType:'Residential',status:'Construction',residentialUnits:130}];
 const s=C.summarize(input);
 assert.deepEqual([s.known,s.unknown,s.nonHousing,s.units],[2,1,1,130]);
 assert.deepEqual([s.stages.Planning.known,s.stages.Planning.unknown],[1,1]);
 assert.equal(C.housing(input[0]),null);
});
test('Affordability requires its own source and keeps explicit zero separate from missing',()=>{
 assert.equal(C.affordability({residentialUnits:130,metadata:{affordability:{units:100}}}),null);
 const garson={id:'overlook-garson',residentialUnits:130};
 assert.equal(C.affordability(garson).units,130);
 assert.match(C.affordability(garson).levels,/50%, 60% and 80%/);
 assert.equal(C.projectScale(garson),'130 affordable homes');
 assert.equal(C.affordability({...garson,residentialUnits:131}),null);
 assert.equal(C.affordability({metadata:{affordability:{units:0,source_url:'https://example.org'}}}).units,0);
 assert.equal(C.affordability({residentialUnits:10,metadata:{affordability:{units:11,source_url:'https://example.org'}}}).units,null);
});
test('Route comparison keeps the union, intersection and single-route results distinct',()=>{
 const rows=[['corridor only',true,false],['bus only',false,true],['both',true,true],['neither',false,false]];
 const matches=mode=>rows.filter(([,corridor,bus])=>C.matchesRouteSelection(corridor,bus,mode)).map(([id])=>id);
 assert.deepEqual(matches('either'),['corridor only','bus only','both']);
 assert.deepEqual(matches('both'),['both']);
 assert.equal(C.matchesRouteSelection(false,null,'either'),false);
 assert.equal(C.matchesRouteSelection(null,false,'either'),false);
 assert.equal(C.matchesRouteSelection(null,true,'both'),true);
 assert.equal(C.matchesRouteSelection(null,null,'either'),true);
});
test('Explore sorting is stable, retains all matches and leaves canonical ordering intact',()=>{
 const list=[{name:'B',residentialUnits:0},{name:'A',residentialUnits:32},{name:'C',residentialUnits:80}];
 assert.deepEqual(C.orderedProjects(list,'homes').map(p=>p.name),['C','A','B']);
 assert.deepEqual(C.orderedProjects(list,'distance',{distance:p=>p.name==='B'?42:Infinity}).map(p=>p.name),['B','A','C']);
 assert.deepEqual(C.orderedProjects(list,'name').map(p=>p.name),['A','B','C']);
 assert.equal(C.orderedProjects(list,'default'),list);
 assert.deepEqual(list.map(p=>p.name),['B','A','C']);
});
test('Active project sorting groups displayed stages and sorts each stage by recent changes',()=>{
 const list=[
  {name:'Complete project',stage:'Complete',updated:20},
  {name:'Planning project',stage:'Planning',updated:30},
  {name:'Older construction',stage:'Construction',updated:10},
  {name:'Bright construction',stage:'Construction',updated:15},
  {name:'Ash construction',stage:'Construction',updated:15},
  {name:'Status missing',updated:40}
 ];
 const options={status:project=>project.stage,updated:project=>project.updated};
 assert.deepEqual(C.orderedProjects(list,'active',options).map(project=>project.name),[
  'Ash construction','Bright construction','Older construction',
  'Planning project','Complete project','Status missing'
 ]);
});
test('A project heading uses a mapped station only when its point is in the station buffer',()=>{
 const rules={stations:[['Nearer',100,0],['Recorded',150,0],['Outside',801,0]],stationRadiusMeters:800,
  distance:(_point,station)=>station[0],nearestCorridor:()=>assert.fail('A qualifying station takes priority')};
 const project={lat:'33.7',lng:-84.4};
 assert.equal(C.projectAreaLabel({...project,area:' RECORDED STATION STATION AREA '},rules),'Recorded Station Area');
 assert.equal(C.projectAreaLabel({...project,area:'OUTSIDE STATION AREA'},rules),'Nearer Station Area');
 assert.equal(C.projectAreaLabel(project,{...rules,stations:[['Edge',800,0]]}),'Edge Station Area');
});
test('Outside station buffers, the heading uses the nearest published corridor or the service area',()=>{
 const project={lat:33.7,lng:-84.4,area:'UNVERIFIED STATION AREA',transitRouteOverrides:['Unrelated BRT']};
 const rules={stations:[],stationRadiusMeters:800,distance:()=>assert.fail('No stations to check'),nearestCorridor:()=> 'Summerhill BRT'};
 assert.equal(C.projectAreaLabel(project,rules),'Summerhill BRT');
 assert.equal(C.projectAreaLabel(project,{...rules,nearestCorridor:()=>undefined}),'MARTA service area');
 for(const lat of [null,'','  ',NaN,91]){
  assert.equal(C.projectAreaLabel({...project,lat},{...rules,nearestCorridor:()=>assert.fail('Invalid pin cannot qualify')}),'MARTA service area');
 }
});
