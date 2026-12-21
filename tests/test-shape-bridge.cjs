const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),State=require(require('node:path').join(__dirname,fs.existsSync(require('node:path').join(__dirname,'../outputs/trackside-shape-state.js'))?'../outputs/trackside-shape-state.js':'../trackside-shape-state.js'));const source=fs.readFileSync(require('node:path').join(__dirname,fs.existsSync(require('node:path').join(__dirname,'../outputs/trackside-shape-export.js'))?'../outputs/trackside-shape-export.js':'../trackside-shape-export.js'),'utf8'),tests=[],test=(n,f)=>tests.push([n,f]),tick=()=>new Promise(setImmediate);
function fixture({admin=false,deferred=false,worker=true}={}){
 const metrics={downloads:0,terminated:0,restoredFocus:0,networkReads:0},calls=[],registry=new Map();let bridge,resolveRead,resolveWorker;
 class Element{constructor(tag){this.tag=tag;this.children=[];this.listeners={};this.open=false;this.attributes={};}append(...items){this.children.push(...items);}replaceChildren(...items){this.children=items;}setAttribute(k,v){this.attributes[k]=v;}querySelector(tag){return this.children.find(e=>e.tag===tag)||null;}addEventListener(name,fn){this.listeners[name]=fn;}showModal(){this.open=true;}close(){this.open=false;}focus(){metrics.restoredFocus++;}click(){if(this.tag==='a')metrics.downloads++;}remove(){}}
 registry.set('mapLayersPanel',new Element('section'));const read=()=>deferred?new Promise(resolve=>{resolveRead=resolve;}):Promise.resolve([]);
 const ctx={console,structuredClone,URL,Blob,setTimeout:()=>1,clearTimeout(){},supabaseAdmin:admin,pendingInviteActivation:false,updateAdminUi(){},document:{baseURI:'http://localhost/',activeElement:new Element('button'),head:new Element('head'),body:new Element('body'),getElementById:id=>registry.get(id),createElement:tag=>new Element(tag)},TracksideShapeState:State,TracksideShapeData:{projects:ps=>({id:'development_projects',features:ps}),sr2t:()=>({id:'sr2t_stops',features:[]})},TracksideShapefile:{build:layers=>({zip:new Uint8Array([1,2]),manifest:layers.map(l=>({records:l.features.length,unmapped:0}))})},tracksideAppReady:Promise.resolve(),tracksideSupabase:{listPublishedProjects:read,listSR2TSites:async staff=>{calls.push({staff});return [];},listLocalBusNetworks:async()=>{metrics.networkReads++;return [];}},TracksideShapeReact:{mount:(host,b)=>{bridge=b;return{unmount(){}};}}};
 if(worker)ctx.Worker=class{postMessage({layers}){resolveWorker=()=>this.onmessage({data:{ok:true,zip:new Uint8Array([1,2]),manifest:layers.map(l=>({records:l.features.length,unmapped:0}))}});}terminate(){metrics.terminated++;}};
 ctx.window=ctx;vm.runInNewContext(source,ctx);return{ctx,metrics,calls,get bridge(){return bridge;},get dialog(){return ctx.document.body.children[0];},resolveRead:value=>resolveRead(value),resolveWorker:()=>resolveWorker(),open:async only=>{await ctx.TracksideShapeExport.open(only);await tick();}};
}
test('A normal export completes through the unchanged worker and restores controls',async()=>{const f=fixture();await f.open('development_projects');const p=f.bridge.actions.download();await tick();assert.equal(f.bridge.getSnapshot().busy,true);f.resolveWorker();await p;assert.equal(f.metrics.downloads,1);assert.equal(f.bridge.getSnapshot().busy,false);assert.match(f.bridge.getSnapshot().message,/Downloaded/);});
test('Closing while source data loads suppresses the later download',async()=>{const f=fixture({deferred:true});await f.open('development_projects');const p=f.bridge.actions.download();await tick();f.bridge.actions.close();f.resolveRead([]);await p;assert.equal(f.metrics.downloads,0);assert.equal(f.dialog.open,false);assert.equal(f.metrics.restoredFocus,1);});
test('Closing a build terminates its worker and settles the pending export',async()=>{const f=fixture();await f.open('development_projects');const p=f.bridge.actions.download();await tick();f.bridge.actions.close();await p;assert.equal(f.metrics.downloads,0);assert.equal(f.metrics.terminated,1);});
test('Role loss cancels a pending export and clears draft intent',async()=>{const f=fixture({admin:true,deferred:true});await f.open('development_projects');f.bridge.actions.setIncludeDrafts(true);const p=f.bridge.actions.download();await tick();f.ctx.supabaseAdmin=false;f.ctx.updateAdminUi();f.resolveRead([]);await p;assert.equal(f.metrics.downloads,0);assert.equal(f.bridge.getSnapshot().includeDrafts,false);assert.match(f.bridge.getSnapshot().message,/Session changed/);});
test('SR2T GIS exports stay public-only even for administrators',async()=>{for(const staff of [false,true]){const f=fixture({admin:staff,worker:false});await f.open('sr2t_stops');f.bridge.actions.setIncludeDrafts(true);await f.bridge.actions.download();assert.equal(f.calls[0].staff,false);assert.equal(f.metrics.downloads,1);}});
test('Unavailable selection cannot start a download and refresh does not restore cleared defaults',async()=>{const f=fixture();await f.open('study_area');await f.bridge.actions.download();assert.equal(f.metrics.downloads,0);f.bridge.actions.clearSelection();f.bridge.actions.refresh();assert.equal(f.bridge.getSnapshot().layers.some(l=>l.checked),false);});
test('Bus tool exports stay scoped to the active findings and restore the general map selection',async()=>{
 const f=fixture({worker:false});
 f.ctx.TracksideLocalBus={
  visibleFindings:[{project_id:'filtered'}],
  exportFindings:[{project_id:'filtered',project_name:'Filtered road work',geometry:null,stop_ids:[]}],
 };
 f.ctx.TracksideShapeData.feature=(geometry,properties)=>({geometry,properties});
 let captured;
 const build=f.ctx.TracksideShapefile.build;
 f.ctx.TracksideShapefile.build=layers=>{captured=layers;return build(layers);};
 await f.open();
 f.bridge.actions.clearSelection();
 f.bridge.actions.toggleLayer('rail_stations',true);
 f.bridge.actions.setScope('analysis');
 assert.equal(f.bridge.getSnapshot().scope,'published');
 assert.equal(f.bridge.getSnapshot().layers.some(layer=>layer.id==='bus_impacts'),false);
 await f.open('bus_impacts');
 assert.equal(f.bridge.getSnapshot().toolLayer,'bus_impacts');
 f.bridge.actions.setScope('published');
 f.bridge.actions.selectAll();
 assert.equal(f.bridge.getSnapshot().scope,'analysis');
 assert.deepEqual(Array.from(f.bridge.getSnapshot().layers,layer=>layer.id),['bus_impacts']);
 await f.bridge.actions.download();
 assert.equal(captured.length,1);
 assert.equal(captured[0].features[0].properties.project_id,'filtered');
 assert.equal(captured[0].metadata.export_scope,'analysis');
 f.bridge.actions.close();
 await f.open();
 assert.deepEqual(Array.from(f.bridge.getSnapshot().layers.filter(layer=>layer.checked),layer=>layer.id),['rail_stations']);
});
test('Current map view can omit faded pins from the same extent without changing published exports',async()=>{
 const f=fixture({worker:false});
 const runtimeFile=require('./helpers/runtime-file.cjs');
 Object.assign(f.ctx.TracksideShapeData,require(runtimeFile('trackside-shape-data.js')));
 f.ctx.TracksideLandCore=require(runtimeFile('trackside-land-core.js'));
 const matching={id:'matching',lng:-84.4,lat:33.75};
 const faded={id:'faded',lng:-84.41,lat:33.76};
 const offMap={id:'off-map',lng:-85,lat:34};
 const all=[matching,faded,offMap];
 f.ctx.lastVisibleProjects=[matching];
 f.ctx.contextProjects=[faded,offMap];
 f.ctx.projectsShownOnMap=()=>all;
 f.ctx.tracksideSupabase.listPublishedProjects=async()=>all;
 f.ctx.document.querySelectorAll=()=>[];
 f.ctx.document.querySelector=()=>null;
 f.ctx.selected=null;
 f.ctx.studyAreaGeometry=null;
 f.ctx.stationBuffer=null;
 f.ctx.map={getSize:()=>({x:600,y:600}),getBounds:()=>({
  getWest:()=>-84.5,getEast:()=>-84.3,getSouth:()=>33.7,getNorth:()=>33.8,
  contains:([lat,lng])=>lng>=-84.5&&lng<=-84.3&&lat>=33.7&&lat<=33.8,
 })};
 f.ctx.document.getElementById=id=>id==='layerProjects'?{checked:true}:null;
 let exported;
 const build=f.ctx.TracksideShapefile.build;
 f.ctx.TracksideShapefile.build=layers=>{exported=layers[0];return build(layers);};
 const ids=()=>Array.from(exported.features,feature=>feature.properties.id);
 await f.open('development_projects');
 f.bridge.actions.setScope('view');
 assert.equal(f.bridge.getSnapshot().hasFadedProjects,true);
 assert.equal(f.bridge.getSnapshot().includeFadedProjects,true);
 await f.bridge.actions.download();
 assert.deepEqual(ids(),['matching','faded']);
 assert.equal(exported.metadata.include_faded_projects,true);
 f.bridge.actions.setIncludeFadedProjects(false);
 await f.bridge.actions.download();
 assert.deepEqual(ids(),['matching']);
 assert.equal(exported.metadata.include_faded_projects,false);
 f.bridge.actions.setScope('published');
 await f.bridge.actions.download();
 assert.deepEqual(ids(),['matching','faded','off-map']);
 assert.equal(exported.metadata.include_faded_projects,undefined);
 f.bridge.actions.close();
 await f.open();
 assert.equal(f.bridge.getSnapshot().includeFadedProjects,true);
});
test('A quick download waits for review of newly discovered source gaps and reuses the selection',async()=>{
 const f=fixture({worker:false});
 const warning='Atlanta unavailable. Showing records saved Dec 14, 2026.';
 Object.assign(f.ctx.TracksideShapeData,require(require('./helpers/runtime-file.cjs')('trackside-shape-data.js')));
 let reads=0;
 f.ctx.TracksideLand={sourceResults:[],screenedRows:[{id:'example'}],async loadInfrastructure(){
  reads++;this.loadedAt=new Date();this.coverageWarning=warning;
 }};
 await f.open('public_infrastructure');
 await f.bridge.actions.download();
 assert.equal(f.metrics.downloads,0);
 assert.ok(f.bridge.getSnapshot().preview.includes(warning));
 assert.match(f.bridge.getSnapshot().message,/Review the source coverage/);
 await f.bridge.actions.download();
 assert.equal(f.metrics.downloads,1);
 assert.equal(reads,1);
 f.bridge.actions.close();
 await f.open('development_projects');
 await f.bridge.actions.download();
 assert.equal(f.metrics.downloads,2);
 assert.ok(!f.bridge.getSnapshot().preview.includes(warning));
});
test('The bus analysis preview shows coverage alongside counts before download',async()=>{
 const f=fixture({worker:false});
 const row={project_id:'x',project_name:'Sidewalk',geometry:{type:'Point',coordinates:[-84,33]},stop_ids:[]};
 f.ctx.TracksideLocalBus={visibleFindings:[row],exportFindings:[row]};
 f.ctx.TracksideLand={coverageWarning:'Fulton unavailable. Showing records saved Dec 15, 2026.'};
 f.ctx.TracksideShapeData.feature=(geometry,properties)=>({geometry,properties});
 f.ctx.TracksideShapefile.summarize=()=>({projects:1,gis_features:1});
 let preview;
 f.ctx.setTimeout=(fn,delay)=>{if(delay===110)preview=fn;return 1;};
 await f.open('bus_impacts');
 await preview();
 assert.match(f.bridge.getSnapshot().preview,/1 project · 1 GIS feature\n.*Fulton unavailable.*Dec 15/);
 assert.equal(f.metrics.downloads,0);
 await f.bridge.actions.download();
 assert.equal(f.metrics.downloads,1);
});
test('Count refreshes before download and the ZIP uses that same selection',async()=>{
 const f=fixture({worker:false});
 const runtimeFile=require('./helpers/runtime-file.cjs');
 const D=require(runtimeFile('trackside-shape-data.js')),S=require(runtimeFile('trackside-shapefile.js'));
 Object.assign(f.ctx.TracksideShapeData,D);
 f.ctx.TracksideShapefile.summarize=S.summarize;
 f.ctx.TracksideLandCore=require(runtimeFile('trackside-land-core.js'));
 f.ctx.setTimeout=(fn,delay)=>delay===110?setTimeout(fn,0):0;
 f.ctx.clearTimeout=clearTimeout;
 const matching={id:'a',lng:-84.4,lat:33.75},faded={id:'b',lng:-84.41,lat:33.76};
 f.ctx.lastVisibleProjects=[matching];
 f.ctx.contextProjects=[faded];
 f.ctx.projectsShownOnMap=()=>[matching,faded];
 let reads=0;
 f.ctx.tracksideSupabase.listPublishedProjects=async()=>{reads++;return [matching,faded];};
 f.ctx.document.querySelectorAll=()=>[];
 f.ctx.document.querySelector=()=>null;
 f.ctx.document.getElementById=id=>id==='layerProjects'?{checked:true}:null;
 Object.assign(f.ctx,{selected:null,studyAreaGeometry:null,stationBuffer:null,map:{
  getSize:()=>({x:600,y:600}),getBounds:()=>({getWest:()=>-84.5,getEast:()=>-84.3,getSouth:()=>33.7,getNorth:()=>33.8,contains:()=>true}),
 }});
 let actual;
 f.ctx.TracksideShapefile.build=layers=>{actual=S.build(layers);return actual;};
 function waitPreview(expected){
  return new Promise(resolve=>{
   if(f.bridge.getSnapshot().preview===expected){resolve();return;}
   const unsubscribe=f.bridge.subscribe(()=>{
    if(f.bridge.getSnapshot().preview===expected){unsubscribe();resolve();}
   });
  });
 }
 await f.open('development_projects');
 f.bridge.actions.setScope('view');
 await waitPreview('2 projects · 2 GIS features · 1 matching + 1 surrounding');
 f.bridge.actions.setIncludeFadedProjects(false);
 await waitPreview('1 project · 1 GIS feature');
 f.bridge.actions.close();
 await f.open();
 assert.equal(f.bridge.getSnapshot().scope,'view');
 assert.equal(f.bridge.getSnapshot().includeFadedProjects,false);
 await waitPreview('1 project · 1 GIS feature');
 const preparedReads=reads;
 await f.bridge.actions.download();
 assert.equal(reads,preparedReads);
 assert.deepEqual(actual.summary,{projects:1,gis_features:1,unmapped:0});
 f.bridge.actions.setIncludeFadedProjects(true);
 f.bridge.actions.close();
 await f.open();
 await waitPreview('2 projects · 2 GIS features · 1 matching + 1 surrounding');
 await f.bridge.actions.download();
 assert.equal(actual.summary.projects,2);
 f.bridge.actions.close();
});
test('Worker-unavailable fallback still builds and downloads',async()=>{const f=fixture({worker:false});await f.open('development_projects');await f.bridge.actions.download();assert.equal(f.metrics.downloads,1);});
(async()=>{for(const[n,fn]of tests){await fn();console.log('PASS '+n);}console.log(tests.length+' export bridge checks passed');})().catch(e=>{console.error(e);process.exitCode=1;});

