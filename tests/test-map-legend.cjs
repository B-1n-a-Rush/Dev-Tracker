const runtimeFile = require('./helpers/runtime-file.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const C=require(runtimeFile('trackside-legend-core.js'));let count=0;
function test(name,fn){fn();console.log('PASS '+name);count++;}
const g=(m,id)=>m.groups.find(g=>g.id===id);
test('Disabled layers disappear and an empty map has no invented optional layer',()=>assert.deepEqual(C.main().groups,[]));
test('Project filters retain shown statuses and identify cluster counts separately',()=>{const m=C.main({projects:true,projectStatuses:['Planning','Planning','Complete'],clustered:true});assert.deepEqual(g(m,'projects').rows.map(r=>r.label),['Planning','Complete','Grouped projects']);assert.equal(g(m,'projects').rows[2].note,'Number shows project count. Darker blue means more projects.');});
test('Station and city contexts explain faded project pins',()=>{
 const note=options=>g(C.main({projects:true,...options}),'projects').note;
 assert.match(note({stationContext:true}),/outside the selected station buffer/);
 assert.match(note({cityContext:true}),/outside the city boundary/);
 assert.match(note({stationContext:true,cityContext:true}),/outside one or more selected areas/);
 assert.match(note({routeContext:true}),/outside the selected route area/);
 assert.match(note({reachContext:true}),/outside the selected Reach zone/);
 assert.match(note({studyContext:true}),/outside the study boundary/);
});

test('Shared rail colors and solid streetcar / dashed high-capacity styles stay distinct',()=>{const m=C.main({rail:true,railRoutes:[{name:'Red / Gold',sharedColors:['#e0504f','#e9b536']}],routes:[{name:'Atlanta Streetcar',existing:true,color:'#123456'},{name:'Route LRT',mode:'LRT',dashed:true,color:'#abcdef'}]});assert.deepEqual(g(m,'rail').rows[0].colors,['#e0504f','#e9b536']);assert.equal(g(m,'service').rows[0].kind,'line');assert.equal(g(m,'rapid').rows[0].kind,'dash');assert.equal(g(m,'rapid').rows[0].color,'#abcdef');});
test('Local bus legend shows route names and keeps guidance for unavailable data',()=>{const m=C.main({bus:{enabled:true,loaded:true,verified:false,routes:[{line_name:'014 Example full name',line_color:'#205599'}],stops:true,zoom:10}});assert.equal(g(m,'bus').rows[0].label,'014 Example full name');assert.equal(g(m,'bus').note,'');assert.match(g(m,'busStops').note,/14/);assert.equal(g(C.main({bus:{enabled:true,loaded:false}}),'bus').rows.length,0);});
test('SR2T shows mapped statuses and explains linked site groups',()=>{const m=C.main({sr2t:{enabled:true,statuses:['Planning','Planning'],count:2}});assert.equal(g(m,'sr2t').rows.length,1);assert.equal(g(m,'sr2t').rows[0].kind,'walk');assert.match(g(m,'sr2t').note,/site group/);});
test('Infrastructure categories and phase styles match the actual palette',()=>{const rows=g(C.main({infrastructure:{enabled:true,categories:['Utilities','Sidewalks','Utilities']}}),'infrastructure').rows;assert.equal(rows.filter(r=>r.label==='Utilities').length,1);assert.equal(rows.find(r=>r.label==='Utilities').color,'#2670ad');assert.equal(rows.find(r=>r.label==='Other phases').kind,'dash');assert.equal(rows.find(r=>r.label==='Long-range plan').kind,'dots');});
test('Zoom-limited parcels stay labelled enabled rather than visible records',()=>{const m=C.main({parcels:true,zoom:12});assert.match(g(m,'parcels').note,/16/);assert.match(m.context,/zoomed in/);});
test('One potential bus impact remains reviewable without another project',()=>{const m=C.bus({route:{line_name:'14',line_color:'#123456'},loaded:true,potential:true});assert.equal(g(m,'impacts').rows[0].kind,'impact');assert.equal(g(m,'impacts').rows[0].color,'#123456');assert.match(g(m,'impacts').note,/does not establish/);assert.equal(g(C.bus({potential:false}),'impacts'),undefined);});
test('Walking keys use time bands and keep inventory and access limitations separate',()=>{const m=C.walking({base:true,result:true,bands:require(runtimeFile('trackside-walk-core.js')).timeBands,inventory:false});
 assert.deepEqual(m.groups[0].rows.slice(0,3).map(r=>[r.label,r.color]),[['0–5 min','#174a83'],['5–10 min','#267bba'],['10–15 min','#53a9dc']]);
 assert(!m.groups[0].rows.some(r=>r.label==='County sidewalk inventory'));assert.match(m.context,/not distance/);assert.match(m.groups[0].note,/ADA/);});
test('Hotspot unknown timing never becomes a potential overlap by itself',()=>{const m=C.hotspots({unknown:true,overlap:false});assert.deepEqual(g(m,'screening').rows.map(r=>r.label),['Timing unknown']);assert.match(g(m,'screening').note,/does not establish an overlap/);});
test('Briefing keys follow the report geometry and distinguish unknown from overlap',()=>{const m=C.briefing({route:{name:'ART',kind:'rapid',color:'#654321'},rows:[{state:'unknown'}]});assert.equal(g(m,'route').rows[0].kind,'dash');assert.deepEqual(g(m,'screening').rows.map(r=>r.label),['Other nearby infrastructure']);assert.equal(g(C.briefing({rows:[]}),'screening').rows.length,0);assert.equal(g(C.briefing({route:{kind:'rail'}}),'route').rows[0].kind,'line');});
test('Unsafe colors cannot become CSS values and names remain plain data',()=>{assert.equal(C.color('url(https://bad.test)'),'#136647');assert.equal(C.routes([{name:'<img onerror=bad()>',color:'red'}])[0].label,'<img onerror=bad()>');});
test('Legend scripts parse, coalesce updates and introduce no requests or database calls',()=>{for(const f of ['trackside-legend-core.js','trackside-map-legend.js']){const code=fs.readFileSync(runtimeFile(f),'utf8');new vm.Script(code);assert(!/fetch\(|setInterval\(|\.from\(|\.rpc\(/.test(code));}const ui=fs.readFileSync(runtimeFile('trackside-map-legend.js'),'utf8');assert(!ui.includes('innerHTML'));assert.match(ui,/requestAnimationFrame\(update\)/);assert.match(ui,/beforeprint/);assert.match(ui,/afterprint/);});
test('Modified map scripts parse',()=>{for(const f of ['trackside-local-bus.js','trackside-land.js','trackside-sr2t.js','trackside-walk.js','trackside-coordination-hotspots.js','trackside-briefing-map.js'])new vm.Script(fs.readFileSync(runtimeFile(f),'utf8'));});

function uiHarness(){
 const callbacks={},frames=[],observed=[];
 class E{
  constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.attributes={};this.style={setProperty(name,value){this[name]=value;}};this.open=false;this._text='';this.handlers={};}
  append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n);}}
  set textContent(s){this._text=String(s);this.children=[];}get textContent(){return this._text+this.children.map(c=>c.textContent).join(' ');}
  setAttribute(k,v){this.attributes[k]=String(v);}addEventListener(k,v){this.handlers[k]=v;}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}
  querySelector(sel){return this.querySelectorAll(sel)[0]||null;}
  querySelectorAll(sel){const matches=n=>sel==='details[data-key-group]'?n.tagName==='DETAILS'&&!!n.dataset.keyGroup:sel.startsWith('.')?n.className?.split(' ').includes(sel.slice(1)):false;return this.children.flatMap(n=>[...(matches(n)?[n]:[]),...n.querySelectorAll(sel)]);}
 }
 const area=new E('section'),routeOptions=new E('div'),lookup=new Map([['mapRouteOptions',routeOptions]]),doc={createElement:t=>new E(t),getElementById:id=>lookup.get(id)||null,querySelector:s=>s==='.map-area'?area:null,addEventListener(k,v){callbacks['doc:'+k]=v;}};
 const context={window:{TracksideLegendCore:C,addEventListener(k,v){callbacks[k]=v;}},document:doc,map:{getZoom:()=>10,hasLayer:()=>true,on(){}},projectLayer:{},projectsShownOnMap:()=>[{status:'Planning'}],contextProjects:[],focusedStationName:'',showRouteContext:false,showStudyContext:false,studyAreaGeometry:null,projectClusteringEnabled:false,railLayer:{},railLines:[{name:'Red',color:'#e0504f'}],stationLayer:{},brtArtRoutes:[{name:'Example BRT',mode:'BRT',dashArray:'2 6',color:'#563d8f'}],brtRouteLayers:new Map([['Example BRT',{}]]),brtLayer:{hasLayer:()=>true},isExistingTransitRoute:()=>false,requestAnimationFrame:fn=>frames.push(fn),matchMedia:()=>({addEventListener(){}}),MutationObserver:class{constructor(fn){this.fn=fn;}observe(target,opts){if(opts.attributeFilter&&opts.attributes===false)throw Error('Invalid observer options');observed.push(opts);}},Map,Set,JSON};
 vm.runInNewContext(fs.readFileSync(runtimeFile('trackside-map-legend.js'),'utf8'),context);
 const flush=()=>{while(frames.length)frames.shift()();};flush();return {context,area,callbacks,frames,flush,observed};
}
test('UI observers initialize and repeated updates coalesce into one frame',()=>{const h=uiHarness();assert.equal(h.observed.length,1);for(let i=0;i<100;i++)h.context.window.TracksideMapLegend.refresh();assert.equal(h.frames.length,1);h.flush();assert.equal(h.area.children.length,1);});
test('Main legend connects compact symbols to grouped marker and route examples',()=>{const h=uiHarness(),box=h.area.children[0],chips=box.querySelectorAll('.ts-map-mini-item');assert.equal(chips.length,6);assert.deepEqual(chips[0].querySelectorAll('.ts-key-status-dot').map(dot=>dot.style['--key-color']),['#7b61c7','#f4a261','#3d9bd1']);assert.match(chips[3].textContent,/Existing transit/);assert.equal(chips[4].hidden,true);assert.match(chips[5].textContent,/Planned transit corridor/);const sections=box.querySelectorAll('.ts-key-section');assert.deepEqual(sections.map(section=>section.children[0].textContent),['Map markers','Transit lines']);assert.equal(sections[0].querySelector('.ts-key-ring').style['--key-color'],'#14251e');const route=sections[1].querySelectorAll('.ts-key-row').find(row=>row.textContent.includes('Example BRT'));assert.equal(route.querySelector('.ts-key-dash').style['--key-color'],'#563d8f');assert.equal(route.querySelector('.ts-key-dash').style['--key-dash-repeat'],(800/18)+'%');});
test('Surrounding pins are explained only in the expanded legend while context is visible',()=>{
 const h=uiHarness(),key=h.area.children[0],refresh=()=>{h.context.window.TracksideMapLegend.refresh();h.flush();};
 const compact=key.querySelector('.ts-map-mini'),body=()=>key.querySelector('.ts-key-body');
 h.context.focusedStationName='North Avenue';
 h.context.contextProjects=[{status:'Complete'}];
 refresh();
 assert.match(compact.textContent,/Development/);
 assert.doesNotMatch(compact.textContent,/Surrounding projects/);
 assert.match(body().textContent,/Solid pins match this view/);
 assert.match(body().textContent,/outside the selected station buffer/);
 assert.ok(body().querySelector('.ts-key-faded'));
 h.context.contextProjects=[];
 refresh();
 assert.doesNotMatch(body().textContent,/Surrounding projects/);
 assert.equal(body().querySelector('.ts-key-faded'),null);
});
test('Compact legend follows the displayed local bus route layer',()=>{
 const h=uiHarness(),chip=h.area.children[0].querySelector('.ts-map-mini-bus');
 const bus={enabled:true,loaded:false,routes:[]};
 h.context.window.TracksideLocalBus={legendState:{main:bus}};
 const refresh=()=>{h.context.window.TracksideMapLegend.refresh();h.flush();};
 refresh();assert.equal(chip.hidden,true);
 bus.loaded=true;bus.routes=[{line_name:'78 Cleveland Avenue',line_color:'#345678'}];
 refresh();assert.equal(chip.hidden,false);assert.equal(chip.textContent.trim(),'Local bus');
 bus.routes=[];refresh();assert.equal(chip.hidden,true);
 bus.routes=[{line_name:'78 Cleveland Avenue',line_color:'#345678'}];bus.enabled=false;
 refresh();assert.equal(chip.hidden,true);
});
test('Printing expands keys and restores both outer and nested disclosure states',()=>{const h=uiHarness(),box=h.area.children[0],fold=box.querySelectorAll('details[data-key-group]')[0];assert.equal(box.open,false);fold.open=true;h.callbacks.beforeprint();assert.equal(box.open,true);assert.equal(fold.open,true);h.callbacks.afterprint();assert.equal(box.open,false);assert.equal(fold.open,true);h.callbacks.beforeprint();h.callbacks.beforeprint();h.callbacks.afterprint();assert.equal(box.open,false);});
test('Static briefing DOM uses plain text for source titles and no unrelated main-map layers',()=>{const h=uiHarness(),key=h.context.window.TracksideMapLegend.elementFor('briefing',{route:{name:'<img onerror=bad()>',color:'#123456',kind:'rapid'},rows:[]});assert.match(key.textContent,/<img onerror=bad\(\)>/);assert.doesNotMatch(key.textContent,/Planning|Rail stations/);assert(key.children.length>0);});

test('The printable key includes only drawn symbols and preserves their color and dash',()=>{
 class Element {
  constructor(tag){this.tag=tag;this.children=[];this.attributes={};this.style={};}
  append(...children){this.children.push(...children);}
  insertBefore(node,before){this.children.splice(this.children.indexOf(before),0,node);}
  setAttribute(key,value){this.attributes[key]=String(value);}
  getAttribute(key){return this.attributes[key];}
 }
 const document={createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag)};
 const route={kind:'rapid',name:'Example BRT',color:'#553377',dashArray:'4 6',geometry:{type:'LineString',coordinates:[[-84.4,33.7],[-84.39,33.71]]}};
 const map=require(runtimeFile('trackside-briefing-map.js')).create({document,route,tileUrl:'https://example.org/{z}/{x}/{y}',loadImage:()=>true,rows:[
  {row:{geometry:{type:'Point',coordinates:[-84.396,33.705]}},legendLabel:'Mapped project',state:'overlap'},
  {row:{geometry:{type:'Point',coordinates:[-85,34.7]}},legendLabel:'Outside frame'}
 ]});
 const [line,marker]=map.element.children.find(e=>e.className==='brief-map-key').children;
 assert.equal(line.children[0].children[0].attributes['stroke-dasharray'],'4 6');
 assert.equal(line.children[0].children[0].attributes.stroke,route.color);
 assert.equal(marker.children[0].children[0].tag,'circle');
 assert.equal(marker.children[1].textContent,'Mapped project');
 assert.equal(map.element.children.find(e=>e.className==='brief-map-key').children.length,2);
});
console.log(count+' adaptive legend checks passed');
