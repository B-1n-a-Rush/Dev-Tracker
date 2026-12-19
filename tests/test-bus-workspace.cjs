const assert=require('node:assert/strict'),{fixture}=require('./helpers/bus-fixture.cjs');const tasks=[],test=(n,f)=>tasks.push([n,f]),tick=()=>new Promise(setImmediate),snap=h=>h.ui.getSnapshot();
function dates(h){h.rows.forEach(row=>row.scheduleType='Construction')}
test('Pattern choices follow the selected direction and hide when there is only one',async()=>{
 const h=fixture({admin:false});
 const [original]=h.net.data.directions;
 original.geometry.coordinates=[[[-84.45,33.75],[-84.42,33.75]]];
 h.net.data.directions.push({...structuredClone(original),dir_id:'short',pattern:'',geometry:{type:'MultiLineString',coordinates:[[[-84.38,33.75],[-84.35,33.75]]]}});
 h.net.data.directions.push({...structuredClone(original),dir_id:'return',dir_name:'inbound'});
 await h.ctx.TracksideLocalBus.open();
 const pattern=()=>snap(h).controls.busPattern;
 assert.equal(pattern().hidden,false);
 assert.deepEqual(pattern().options.map(o=>o.textContent),['All patterns','Unspecified pattern','A']);
 await h.actions.input('busDirection','outbound');
 await h.actions.input('busPattern','pattern:');
 assert.deepEqual(Array.from(snap(h).rows,r=>r.id),['two']);
 await h.actions.input('busDirection','inbound');
 assert.equal(pattern().hidden,true);
 assert.equal(pattern().value,'');
 assert.deepEqual(Array.from(snap(h).rows,r=>r.id),['one']);
 h.actions.clear();
 assert.equal(pattern().hidden,false);
 assert.equal(pattern().value,'');
 assert.equal(snap(h).rows.length,2);
});
test('90-day starts use Atlanta dates and stay synchronized across results, map, timeline and CSV',async()=>{
 const h=fixture({admin:false,now:Date.parse('2027-01-02T02:00:00Z')});
 const [near,edge]=h.rows;
 Object.assign(near,{start:'2027-01-02',finish:'2027-05-01',source:{kind:'atlanta'}});
 Object.assign(edge,{start:'2027-04-01',finish:'2027-06-01',source:{kind:'atlanta'}});
 h.rows.push(
  {...near,id:'today',name:'Starting today',start:'2027-01-01'},
  {...near,id:'outside',name:'Beyond 90 days',start:'2027-04-02'},
  {...near,id:'already',name:'Already underway',start:'2027-01-14',sourceStatus:'Under construction'},
  {...near,id:'unknown',name:'Unknown construction start',start:null},
  {...near,id:'arc',name:'Planning year only',start:'2027-02-01',source:{kind:'arc'}},
  {...near,id:'manual',name:'Sourced manual start',source:{kind:'fulton'},start:'2027-03-01',manualSchedule:{construction_start:'2027-03-01',start_certainty:'estimated'}}
 );
 dates(h);
 const blobs=[];
 h.ctx.URL=class extends URL{static createObjectURL(blob){blobs.push(blob);return 'blob:fixture'}static revokeObjectURL(){}};
 await h.ctx.TracksideLocalBus.open();
 const screened=snap(h).rows.length,screens=h.metrics.screens;
 await h.actions.input('busSchedule','starts-next-90');
 const ids=rows=>[...new Set(Array.from(rows,r=>r.id))].sort();
 assert.deepEqual(ids(snap(h).rows),['manual','one','two']);
 assert.deepEqual(ids(snap(h).timeline.rows),['manual','one','two']);
 assert.deepEqual(ids(h.ctx.TracksideLocalBus.visibleFindings.map(f=>({id:f.project_id}))),['manual','one','two']);
 assert.equal(h.metrics.screens,screens);
 await h.registry.get('busExport').fire('click');
 const csv=await blobs[0].text();
 assert.match(csv,/Road work one/);assert.match(csv,/Sourced manual start/);
 assert.doesNotMatch(csv,/Beyond 90 days|Unknown construction start|Already underway/);
 await h.actions.input('busAgency','Utility');
 assert.deepEqual(ids(snap(h).rows),['two']);
 h.actions.clear();
 assert.equal(snap(h).controls.busSchedule.value,'');
 assert.equal(snap(h).rows.length,screened);
});
test('Construction endpoint labels appear beside the dates in the list and timeline',async()=>{
 const h=fixture({admin:false});
 const [row]=h.rows;
 Object.assign(row,{source:{...row.source,kind:'atlanta'},start:'2026-12-20',finish:'2027-02-01',scheduleType:'Construction',
  manualSchedule:{construction_start:'2026-12-20',start_certainty:'confirmed',construction_finish:'2027-02-01',finish_certainty:'estimated'}});
 await h.ctx.TracksideLocalBus.open();
 const pattern=/Dec 20, 2026 \(Confirmed\) → Feb 1, 2027 \(Estimated\)/;
 assert.match(snap(h).rows.find(f=>f.id===row.id).timing,pattern);
 assert.match(snap(h).timeline.rows.find(f=>f.id===row.id).label,pattern);
});
test('Switching between permits and construction resets only incompatible timing choices',async()=>{
 const h=fixture({admin:false,now:Date.parse('2026-12-19T12:00:00Z')});
 const [road,permit]=h.rows;
 road.category='Roads & bridges';
 Object.assign(permit,{category:'Utility work permits',source:{kind:'utility-permit'},permit:{number:'123'},start:'2026-12-18',finish:'2026-12-22'});
 h.rows.push({...permit,id:'later',start:'2026-12-20',permit:{number:'456'}});
 await h.ctx.TracksideLocalBus.open();
 const timing=()=>snap(h).controls.busSchedule;
 const offers=value=>timing().options.some(o=>o.value===value);
 const ids=()=>Array.from(snap(h).rows,row=>row.id);
 await h.actions.input('busSchedule','current');
 await h.actions.input('busProjectType','Utility work permits');
 assert.equal(timing().value,'');
 assert.equal(offers('current'),false);
 assert.equal(offers('under-construction'),false);
 assert.ok(offers('permit-current')&&offers('permit-upcoming'));
 assert.equal(ids().length,2);
 await h.actions.input('busSchedule','permit-current');
 assert.deepEqual(ids(),['two']);
 assert.deepEqual(Array.from(h.ctx.TracksideLocalBus.exportFindings,f=>f.project_id),['two']);
 await h.actions.input('busProjectType','');
 assert.equal(timing().value,'permit-current');
 await h.actions.input('busProjectType','Roads & bridges');
 assert.equal(timing().value,'');
 assert.equal(offers('permit-upcoming'),false);
 assert.ok(offers('current'));
 assert.deepEqual(ids(),['one']);
 h.actions.clear();
 assert.ok(offers('current')&&offers('permit-current'));
});
test('Project type narrows results, timeline, overlap windows and CSV with other filters',async()=>{
 const h=fixture({admin:false});
 const [road,utility]=h.rows;
 road.category='Roads & bridges';
 utility.category='Utilities';
 dates(h);
 const blobs=[];
 h.ctx.URL=class extends URL{static createObjectURL(blob){blobs.push(blob);return 'blob:fixture'}static revokeObjectURL(){}};
 await h.ctx.TracksideLocalBus.open();
 const screens=h.metrics.screens;
 const options=()=>snap(h).controls.busProjectType.options.map(option=>option.textContent);
 const ids=()=>Array.from(snap(h).rows,row=>row.id);
 assert.deepEqual(options(),['All types','Roads & bridges','Utilities']);
 assert.equal(snap(h).windows.length,1);
 await h.actions.input('busProjectType','Utilities');
 assert.deepEqual(ids(),['two']);
 assert.equal(snap(h).rows[0].category,'Utilities');
 assert.equal(snap(h).selected,'two');
 assert.equal(snap(h).stats[0][0],1);
 assert.equal(snap(h).windows.length,0);
 assert.deepEqual(Array.from(snap(h).timeline.rows,row=>row.id),['two']);
 assert.deepEqual(Array.from(h.ctx.TracksideLocalBus.visibleFindings,row=>row.project_id),['two']);
 await h.registry.get('busExport').fire('click');
 const csv=await blobs[0].text();
 assert.match(csv,/Utility work two/);
 assert.doesNotMatch(csv,/Road work one/);
 await h.actions.input('busAgency','Roads');
 assert.deepEqual(ids(),[]);
 assert.equal(h.registry.get('busExport').disabled,true);
 assert.equal(h.registry.get('busExportShapefile').disabled,true);
 assert.deepEqual(options(),['All types','Roads & bridges','Utilities']);
 h.actions.clear();
 assert.equal(snap(h).controls.busProjectType.value,'');
 assert.equal(snap(h).rows.length,2);
 assert.equal(snap(h).windows.length,1);
 assert.equal(h.metrics.screens,screens);
});
test('Active and near-term findings lead the list and unknown timing stays visible',async()=>{
 const h=fixture({admin:false,now:Date.parse('2026-12-07T15:00:00Z')});
 const [planned,active]=h.rows;
 Object.assign(planned,{name:'A future project',start:'2026-12-20',finish:'2027-02-01',source:{kind:'atlanta'},scheduleType:'Construction'});
 Object.assign(active,{name:'Z agency reports construction',sourceStatus:'Under construction',start:null,finish:null,source:{kind:'atlanta'}});
 h.rows.push(
  {...planned,id:'unknown',name:'0 Unknown timing',start:null,finish:null},
  {...planned,id:'estimate',name:'B Estimated work now',start:'2026-11-01',finish:'2027-02-01'},
  {...planned,id:'future',name:'A Later start',start:'2027-06-01',finish:'2027-09-01'}
 );
 await h.ctx.TracksideLocalBus.open();
 assert.deepEqual(Array.from(snap(h).rows,r=>r.id),['two','estimate','one','future','unknown']);
 assert.ok(snap(h).rows[2].evidence.some(text=>text.includes('Proximity alone')));
 assert.equal(snap(h).rows[4].unknown,true);
 assert.match(h.registry.get('busNetworkMeta').textContent,/Service effective date: Not provided/);
 assert.match(h.registry.get('busNetworkMeta').textContent,/Network last checked:/);
});
test('Under construction now uses the infrastructure outlook throughout local bus results',async()=>{
 const h=fixture({admin:false,now:Date.parse('2027-01-02T02:00:00Z')});
 const [agency,confirmed]=h.rows;
 Object.assign(agency,{sourceStatus:'Under construction',start:null,finish:null});
 Object.assign(confirmed,{start:'2026-12-01',finish:'2027-01-01',
  manualSchedule:{construction_start:'2026-12-01',construction_finish:'2027-01-01',start_certainty:'confirmed'}});
 h.rows.push(
  {...confirmed,id:'estimate',name:'Estimated only',manualSchedule:{...confirmed.manualSchedule,start_certainty:'estimated'}},
  {...confirmed,id:'finished',name:'Finish window passed',finish:'2026-12-31',manualSchedule:{...confirmed.manualSchedule,construction_finish:'2026-12-31'}},
  {...confirmed,id:'next',name:'Starting later',start:'2027-01-02',manualSchedule:{...confirmed.manualSchedule,construction_start:'2027-01-02',construction_finish:'2027-04-01'}},
  {...agency,id:'paused',name:'Suspended construction',sourceStatus:'Construction suspended'}
 );
 dates(h);
 const blobs=[];
 h.ctx.URL=class extends URL{static createObjectURL(blob){blobs.push(blob);return 'blob:fixture'}static revokeObjectURL(){}};
 await h.ctx.TracksideLocalBus.open();
 assert(snap(h).controls.busSchedule.options.some(o=>o.value==='under-construction'&&o.textContent==='Under construction now'));
 const screened=snap(h).rows.length,screens=h.metrics.screens;
 await h.actions.input('busSchedule','under-construction');
 const ids=rows=>[...new Set(Array.from(rows,r=>r.id))].sort();
 assert.deepEqual(ids(snap(h).rows),['one','two']);
 assert.deepEqual(ids(snap(h).timeline.rows),['one','two']);
 assert.deepEqual(Array.from(h.ctx.TracksideLocalBus.visibleFindings,f=>f.project_id).sort(),['one','two']);
 assert.equal(h.metrics.screens,screens);
 await h.registry.get('busExport').fire('click');
 const csv=await blobs[0].text();
 assert.match(csv,/Road work one/);assert.match(csv,/Utility work two/);
 assert.doesNotMatch(csv,/Estimated only|Finish window passed|Starting later|Suspended construction/);
 await h.actions.input('busSchedule','current');
 assert.deepEqual(ids(snap(h).timeline.rows),['estimate','one','two']);
 assert.deepEqual(ids(snap(h).rows),['estimate','one','two']);
 assert.match(snap(h).timeline.rows.find(r=>r.id==='estimate').outlook.label,/Within estimated work window/);
 assert.match(snap(h).timeline.rows.find(r=>r.id==='one').outlook.label,/Under construction now/);
 assert.deepEqual(Array.from(h.ctx.TracksideLocalBus.visibleFindings,f=>f.project_id).sort(),['estimate','one','two']);
 await h.actions.input('busSchedule','estimated-current');
 assert.deepEqual(ids(snap(h).rows),['estimate']);
 assert.deepEqual(ids(snap(h).timeline.rows),['estimate']);
 assert.equal(h.metrics.screens,screens);
 h.actions.clear();
 assert.equal(snap(h).controls.busSchedule.value,'');
 assert.equal(snap(h).rows.length,screened);
});
test('Stop cards use unique local routes, keep both map links on the same stop and persist while panning',async()=>{
 const h=fixture({admin:false});
 const [direction]=h.net.data.directions;
 h.net.data.routes.push({line_id:'r7',line_name:'7 Second Route',line_color:'#854421'});
 h.net.mode_overrides={r7:{mode:'local_bus',evidence:'Fixture classifies bus mode'}};
 h.net.data.directions.push({...direction,dir_id:'inbound',dir_name:'inbound'},{...direction,dir_id:'second',line_id:'r7'});
 h.net.data.relationships.push({record_id:'2',dir_id:'inbound',stop_id:'s1',distfeet:80},{record_id:'3',dir_id:'second',stop_id:'s1',distfeet:85});
 h.ctx.requestAnimationFrame=fn=>fn();
 await h.ctx.TracksideLocalBus.open();
 await h.ctx.TracksideLocalBus.applyMapView({enabled:true,stops:true,search:'14'});
 assert.equal(h.stopMarkers.length,2);
 for(const marker of h.stopMarkers){
  assert.equal(marker.options.renderer.pane,'localBusStopsPane');
  const card=marker.popupContent();
  assert.match(card.textContent,/Example stop Stop ID s1 Routes served: 7, 14/);
  const view=card.children.find(e=>e.tagName==='A');
  assert.equal(view.textContent,'Open Street View');
  assert.equal(view.target,'_blank');
  const url=new URL(view.href);
  assert.equal(url.origin,'https://www.google.com');
  assert.equal(url.searchParams.get('map_action'),'pano');
  assert.equal(url.searchParams.get('viewpoint'),'33.75,-84.44');
  const fallback=card.children.find(e=>e.tagName==='A'&&e.textContent==='Open stop in Google Maps');
  assert.equal(fallback.target,'_blank');
  assert.equal(fallback.rel,'noopener noreferrer');
  const stopMap=new URL(fallback.href);
  assert.equal(stopMap.origin,'https://www.google.com');
  assert.equal(stopMap.pathname,'/maps/search/');
  assert.equal(stopMap.searchParams.get('api'),'1');
  assert.equal(stopMap.searchParams.get('query'),url.searchParams.get('viewpoint'));
  let copied;
  h.ctx.copyText=async text=>{copied=text;};
  await card.querySelector('.bus-stop-footer').children.find(e=>e.textContent==='Copy').click();
  assert.equal(copied,['Example stop','Stop ID s1','Routes served: 7, 14','Map: '+stopMap.href].join('\n'));
  assert.equal(card.querySelector('.bus-stop-copy-status').textContent,'Stop details copied.');
 }
 h.view.bbox='after-pan';
 await h.fireMap('moveend');
 assert.equal(h.stopMarkers.length,2);
 await h.ctx.TracksideLocalBus.applyMapView({enabled:false,stops:false});
 await h.ctx.TracksideLocalBus.applyMapView({enabled:true,stops:true,search:'14'});
 assert.equal(h.stopMarkers.length,3);
 const singleRoute=fixture({admin:false});
 await singleRoute.ctx.TracksideLocalBus.applyMapView({enabled:true,stops:true});
 assert.match(singleRoute.stopMarkers[0].popupContent().textContent,/Route served: 14/);
});
test('One nearby project creates a selectable reviewable finding',async()=>{const h=fixture({admin:false});h.rows.splice(1);dates(h);await h.ctx.TracksideLocalBus.open();assert.equal(snap(h).rows.length,1);assert.equal(snap(h).windows.length,0);assert.match(snap(h).rows[0].review,/review needed/);assert.equal(snap(h).selected,'one');assert.equal(snap(h).busy,false)});
test('Network verification is available in coverage without repeating the source name in controls',async()=>{const h=fixture({admin:false});await h.ctx.TracksideLocalBus.open();assert.match(h.registry.get('busNetworkMeta').textContent,/Source network: Test local routes/);assert.match(h.registry.get('busNetworkMeta').textContent,/Operational verification: Unverified/);assert.equal(h.registry.get('localBusLayerHelp').textContent,'1 local bus route');assert.doesNotMatch(JSON.stringify(snap(h).controls.busNetworkVersion.options),/Test local routes/);assert.equal(h.registry.has('busNetworkBanner'),false);});
test('Different sections of one route produce the June–August combined window',async()=>{const h=fixture({admin:false});dates(h);await h.ctx.TracksideLocalBus.open();assert.equal(snap(h).windows.length,1);assert.equal(snap(h).windows[0].start,'2028-06-01');assert.equal(snap(h).windows[0].finish,'2028-08-31');assert.match(snap(h).windows[0].physical,/Different route sections/);assert(snap(h).rows.every(r=>r.combined));assert.equal(snap(h).timeline.rows.length,2)});
test('Nonoverlapping construction schedules never become simultaneous',async()=>{const h=fixture({admin:false});dates(h);h.rows[1].start='2028-09';await h.ctx.TracksideLocalBus.open();assert.equal(snap(h).windows.length,0)});
test('Unknown dates remain visible under date filters without invented overlaps',async()=>{const h=fixture({admin:false});dates(h);h.rows[1].start=h.rows[1].finish=null;await h.ctx.TracksideLocalBus.open();await h.actions.input('busDateStart','2029');await h.actions.input('busDateFinish','2030');assert.equal(snap(h).rows.length,1);assert.equal(snap(h).rows[0].id,'two');assert.equal(snap(h).rows[0].unknown,true);assert.equal(snap(h).windows.length,0)});
test('Footprints and lower-confidence fallback points remain distinguishable',async()=>{const h=fixture({admin:false});dates(h);h.rows[0].workLimitsGeometry={type:'Polygon',coordinates:[[[-84.441,33.7499],[-84.439,33.7499],[-84.439,33.7501],[-84.441,33.7501],[-84.441,33.7499]]]};await h.ctx.TracksideLocalBus.open();assert.equal(snap(h).rows[0].low,false);assert.match(snap(h).rows[0].location,/high confidence/);assert.equal(snap(h).rows[1].low,true);assert.match(snap(h).rows[1].location,/low confidence/)});
test('Agency filters synchronize map data, results and timeline identity',async()=>{const h=fixture({admin:false});dates(h);await h.ctx.TracksideLocalBus.open();await h.actions.input('busAgency','Utility');assert.equal(snap(h).rows.map(r=>r.id).join(','),'two');assert.equal(h.ctx.TracksideLocalBus.visibleFindings[0].project_id,'two');assert.equal(snap(h).timeline.rows.map(r=>r.id).join(','),'two');assert.match(h.registry.get('busFindingDetail').textContent,/Utility work two/)});
test('Map/timeline selection reuses screening and full timeline models',async()=>{const h=fixture({admin:false});dates(h);await h.ctx.TracksideLocalBus.open();const before={...h.metrics},timeline=snap(h).timeline;h.actions.select('two');assert.equal(snap(h).selected,'two');assert.equal(snap(h).timeline,timeline);assert.equal(h.metrics.screens,before.screens);assert.equal(h.metrics.simultaneous,before.simultaneous)});
test('Invalid date ranges clear displayed matches instead of showing stale results',async()=>{const h=fixture({admin:false});dates(h);await h.ctx.TracksideLocalBus.open();await h.actions.input('busDateStart','2030');await h.actions.input('busDateFinish','2028');assert.equal(snap(h).rows.length,0);assert.equal(snap(h).timeline,null);assert.match(snap(h).error,/date range/);await h.actions.input('busDateStart','2028');assert.equal(snap(h).rows.length,2);assert.equal(snap(h).error,'')});
test('Unsaved review drafts survive canceled filter changes and same-finding clicks',async()=>{const h=fixture();await h.ctx.TracksideLocalBus.open();h.registry.get('busCoordinationNotes').value='Keep this draft';await h.registry.get('busReviewForm').fire('input');h.ctx.confirm=()=>false;await h.actions.input('busAgency','Utility');assert.equal(snap(h).controls.busAgency.value,'');assert.equal(h.registry.get('busCoordinationNotes').value,'Keep this draft');h.actions.select('one');assert.equal(h.registry.get('busCoordinationNotes').value,'Keep this draft')});
test('Repeated saves retain the optimistic baseline and conflicts retain the draft',async()=>{const h=fixture();await h.ctx.TracksideLocalBus.open();for(const note of ['First note','Second note']){h.registry.get('busCoordinationNotes').value=note;h.registry.get('busReviewCheckpoint').checked=true;await h.registry.get('busReviewForm').fire('submit');assert.equal(h.notes.get('one').notes,note);}h.notes.set('one',{...h.notes.get('one'),updated_at:'competing'});h.registry.get('busCoordinationNotes').value='Conflict draft';h.registry.get('busReviewCheckpoint').checked=true;await h.registry.get('busReviewForm').fire('submit');assert.match(h.registry.get('busReviewSaveStatus').textContent,/Could not save/);assert.equal(h.registry.get('busCoordinationNotes').value,'Conflict draft')});
test('Changed dates preserve review notes and require renewed review',async()=>{const h=fixture();dates(h);await h.ctx.TracksideLocalBus.open();h.registry.get('busCoordinationNotes').value='Retain this';h.registry.get('busReviewCheckpoint').checked=true;await h.registry.get('busReviewForm').fire('submit');h.rows[0].finish='2029-02';await h.ctx.TracksideLocalBus.refresh();assert.equal(h.registry.get('busCoordinationNotes').value,'Retain this');assert.match(h.registry.get('busFindingDetail').textContent,/changed since review/);assert.match(snap(h).rows[0].review,/renewed review/)});
test('Sign-out clears staff row summaries and ignores late private responses',async()=>{const h=fixture({lateReviews:true});const opening=h.ctx.TracksideLocalBus.open();for(let i=0;i<8;i++)await tick();h.ctx.supabaseAdmin=false;h.ctx.updateAdminUi();h.release([{infrastructure_id:'one',assigned_to:'PRIVATE OWNER',notes:'PRIVATE NOTE',status:'in-discussion'}]);await opening;assert.equal(snap(h).staff,false);assert(!JSON.stringify(snap(h)).includes('PRIVATE'));assert.equal(snap(h).controls.busReviewStatus.hidden,true);assert(!h.registry.get('busFindingDetail').textContent.includes('PRIVATE'))});
test('Returning to an unchanged network reuses geometry, spatial index and screening',async()=>{const h=fixture({admin:false});await h.ctx.TracksideLocalBus.open();const before={...h.metrics};h.advance(61000);await h.fireWindow('focus');assert.equal(h.metrics.downloads,1);assert.equal(h.metrics.indexBuilds,1);assert.equal(h.metrics.screens,before.screens)});
test('Reopening keeps a filtered route selection and all impact overlays visible',async()=>{
 const h=fixture({admin:false});
 await h.ctx.TracksideLocalBus.open();
 await h.actions.input('busJurisdiction','Fulton');
 h.actions.select('two');
 const counts=()=>h.busGroups.slice(-5).map(group=>group.items.length);
 const before=counts(),scans=h.metrics.screens,reopened=[];
 assert.ok(before.every(count=>count>0),JSON.stringify(before));
 await h.registry.get('closeLocalBusWorkspace').fire('click');
 const stopListening=h.ui.subscribe(()=>reopened.push({rows:snap(h).rows.length,counts:counts()}));
 await h.ctx.TracksideLocalBus.open();
 stopListening();
 assert.ok(reopened.every(state=>state.rows===2&&state.counts.every((count,i)=>count===before[i])));
 assert.equal(snap(h).controls.busRoute.value,'r14');
 assert.equal(snap(h).controls.busJurisdiction.value,'Fulton');
 assert.equal(snap(h).selected,'two');
 assert.deepEqual(counts(),before);
 assert.equal(h.metrics.screens,scans);
});
test('Reopening screens again if the infrastructure source data changed while closed',async()=>{
 const h=fixture({admin:false});
 await h.ctx.TracksideLocalBus.open();
 await h.registry.get('closeLocalBusWorkspace').fire('click');
 h.ctx.TracksideLand.infrastructureRows=h.rows.filter(row=>row.id==='two');
 const scans=h.metrics.screens;
 await h.ctx.TracksideLocalBus.open();
 assert.deepEqual(Array.from(snap(h).rows,row=>row.id),['two']);
 assert.ok(h.metrics.screens>scans);
});
test('Explicit source failure is visible without a zero-impact conclusion',async()=>{const h=fixture({admin:false});await h.ctx.TracksideLocalBus.open();h.ctx.TracksideLand.loadInfrastructure=async()=>{throw Error('Construction outage')};await h.ctx.TracksideLocalBus.refresh();assert.equal(snap(h).rows.length,0);assert.match(snap(h).message,/Screening unavailable/);assert.match(snap(h).error,/cannot establish/);assert.equal(snap(h).busy,false)});

test('Explicitly classified rail remains excluded from the local bus choices',async()=>{const h=fixture({admin:false});h.net.data.routes.push({line_id:'rail',line_name:'QA Rail',line_color:'#123456'});h.net.mode_overrides={rail:{mode:'rail',evidence:'Explicit rail reference'}};await h.ctx.TracksideLocalBus.open();assert(!snap(h).controls.busRoute.options.some(o=>o.value==='rail'));assert.equal(snap(h).controls.busRoute.options.length,1)});
test('Result paging keeps full-route totals and auto-follows a selected project',async()=>{const h=fixture({admin:false});for(let i=0;i<24;i++)h.rows.push({...h.rows[0],id:'extra-'+i,name:'Extra '+i});await h.ctx.TracksideLocalBus.open();const total=snap(h).rows.length,timeline=snap(h).timeline;h.actions.page(1);assert.equal(snap(h).page,1);assert.equal(snap(h).rows.length,total);assert.equal(snap(h).timeline,timeline);h.actions.select(snap(h).rows[0].id);assert.equal(snap(h).page,0)});
test('Staff confirmations require both the evidence checkpoint and a decision reason',async()=>{const h=fixture();await h.ctx.TracksideLocalBus.open();h.registry.get('busReviewDecision').value='confirmed';await h.registry.get('busReviewForm').fire('submit');assert.equal(h.notes.size,0);h.registry.get('busReviewCheckpoint').checked=true;await h.registry.get('busReviewForm').fire('submit');assert.equal(h.notes.size,0);h.registry.get('busResolution').value='Reviewed construction limits and pedestrian access';await h.registry.get('busReviewForm').fire('submit');assert.equal(h.notes.get('one').bus_decision,'confirmed')});
test('Saved follow-ups outside refreshed screening remain available to staff',async()=>{const h=fixture();await h.ctx.TracksideLocalBus.open();h.registry.get('busCoordinationNotes').value='Keep outside screening';h.registry.get('busReviewCheckpoint').checked=true;await h.registry.get('busReviewForm').fire('submit');h.rows.splice(h.rows.findIndex(row=>row.id==='one'),1);await h.ctx.TracksideLocalBus.refresh();assert.equal(h.registry.get('busSavedNotes').hidden,false);assert.match(h.registry.get('busSavedNotesList').textContent,/Keep outside screening/)});
test('CSV exports use the selected pattern stop relationships',async()=>{const h=fixture({admin:false});const d=structuredClone(h.net.data.directions[0]);d.dir_id='out-B';d.pattern='B';h.net.data.directions.push(d);h.net.data.stops.push({stop_id:'s2',stop_name:'Pattern B only',geometry:{type:'Point',coordinates:[-84.44,33.75]}});h.net.data.relationships.push({record_id:'2',dir_id:'out-B',stop_id:'s2',distfeet:10});const blobs=[];h.ctx.URL=class extends URL{static createObjectURL(blob){blobs.push(blob);return 'blob:fixture'}static revokeObjectURL(){}};await h.ctx.TracksideLocalBus.open();await h.actions.input('busPattern','pattern:A');await h.registry.get('busExport').fire('click');const csv=await blobs[0].text();assert.match(csv,/s1/);assert.doesNotMatch(csv,/s2/);assert.equal(snap(h).rows[0].stops,1)});
test('The complete local route list is ordered by route number and selects a route by ID',async()=>{
 const h=fixture({admin:false});
 for(const [id,name] of [['r132','132 Tilly Mill Road'],['r7','7 Example Route']]){
  h.net.data.routes.push({line_id:id,line_name:name,line_color:'#123456'});
  h.net.data.directions.push({...h.net.data.directions[0],line_id:id,dir_id:id+'-out'});
  h.net.mode_overrides[id]={mode:'local_bus',evidence:'Fixture classifies bus mode'};
 }
 await h.ctx.TracksideLocalBus.open();
 assert.deepEqual(Array.from(snap(h).controls.busRoute.options,o=>o.value),['r7','r14','r132']);
 assert.equal(snap(h).controls.busRouteSearch,undefined);
 await h.actions.input('busRoute','r132');
 assert.equal(snap(h).route.name,'132 Tilly Mill Road');
 assert.equal(h.ctx.TracksideLocalBus.visibleFindings.length,2);
 assert.ok(h.ctx.TracksideLocalBus.visibleFindings.every(f=>f.line_id==='r132'));
 await h.registry.get('closeLocalBusWorkspace').fire('click');
 await h.ctx.TracksideLocalBus.open();
 assert.equal(snap(h).controls.busRoute.value,'r132');
});
test('Layers search narrows choices, and choosing a route turns on only that route',async()=>{
 const h=fixture({admin:false}),bus=h.ctx.TracksideLocalBus;
 for(const [id,name] of [['r1','1 Example Avenue'],['r11','11 Example Street']]){
  h.net.data.routes.push({line_id:id,line_name:name,line_color:'#123456'});
  h.net.data.directions.push({...h.net.data.directions[0],line_id:id,dir_id:id+'-out'});
  h.net.mode_overrides[id]={mode:'local_bus',evidence:'Fixture classifies bus mode'};
 }
 const search=h.registry.get('localBusMapSearch'),choice=h.registry.get('localBusMapRoute'),toggle=h.registry.get('layerLocalBus');
 await bus.open();
 await h.registry.get('closeLocalBusWorkspace').fire('click');
 search.value='1';
 await search.fire('input');
 assert.equal(toggle.checked,false);
 assert.deepEqual(Array.from(choice.options,option=>option.value),['','r1','r11','r14']);
 choice.value='r1';
 await choice.fire('change');
 assert.equal(toggle.checked,true);
 assert.deepEqual(Array.from(bus.mainExport.directionIds),['r1-out']);
 assert.deepEqual(Array.from(bus.legendState.main.routes,route=>route.line_name),['1 Example Avenue']);
 search.value='11';
 await search.fire('input');
 assert.deepEqual(Array.from(bus.mainExport.directionIds),['r1-out']);
 await bus.applyMapView({enabled:true,routeId:'r11',search:'1'});
 assert.deepEqual(Array.from(bus.mainExport.directionIds),['r11-out']);
 await bus.applyMapView({enabled:true,search:'1'});
 assert.equal(bus.mainExport.directionIds.size,3);
});
(async()=>{for(const[n,f]of tasks){await f();console.log('PASS '+n)}console.log(tasks.length+' bus controller integration checks passed')})().catch(e=>{console.error(e);process.exitCode=1});

