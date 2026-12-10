const runtimeFile = require('./helpers/runtime-file.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),C=require(runtimeFile('trackside-data-status-core.js'));const tests=[],test=(n,f)=>tests.push([n,f]);
function fixture(){let time=Date.parse('2026-11-03T12:00:00Z');const store=new Map(),storage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},r=C.create({storage,now:()=>time});return{r,storage,store,later(){time+=60000;}};}
test('Failed refresh retains the actual successful timestamp and clearly marks previous data',()=>{const f=fixture(),t=f.r.begin('infra:a');f.r.success(t,{count:4,sourceUpdated:'2026-10-01'});const first=f.r.get('infra:a').lastSuccess;f.later();f.r.failure(f.r.begin('infra:a'),{retained:true});const r=f.r.get('infra:a');assert.equal(r.lastSuccess,first);assert.notEqual(r.lastAttempt,first);assert.match(C.status(r),/previous data/);assert.equal(r.meta.count,4);});
test('First failure cannot claim cached or successfully loaded data',()=>{const {r}=fixture();r.failure(r.begin('projects'),{retained:true});assert.equal(r.get('projects').available,false);assert.equal(r.get('projects').lastSuccess,undefined);assert.doesNotMatch(C.status(r.get('projects')),/previous data/);});
test('History restored in another session does not imply current availability',()=>{const f=fixture();f.r.success(f.r.begin('routes'),{count:8});const next=C.create({storage:f.storage});assert.equal(next.get('routes').state,'idle');assert.equal(next.get('routes').available,false);assert.match(C.status(next.get('routes')),/Not checked/);next.failure(next.begin('routes'),{retained:true});assert.equal(next.get('routes').retained,false);});
test('Later success clears the retained-data flag without altering the publisher date',()=>{const f=fixture();f.r.success(f.r.begin('projects'),{sourceUpdated:'2025-01-01'});f.r.failure(f.r.begin('projects'),{retained:true});f.later();f.r.success(f.r.begin('projects'),{sourceUpdated:'2025-01-01'});assert.equal(f.r.get('projects').retained,false);assert.equal(f.r.get('projects').meta.sourceUpdated,'2025-01-01T00:00:00.000Z');});
test('Out-of-order results cannot overwrite a more recent source attempt',()=>{const {r}=fixture(),old=r.begin('routes'),fresh=r.begin('routes');r.success(fresh,{count:9});assert.equal(r.success(old,{count:1}),false);assert.equal(r.get('routes').meta.count,9);});
test('Only allowlisted public metadata survives persistence; errors, records, identities and coordinates do not',()=>{const f=fixture();f.r.success(f.r.begin('bus'),{version:'abc',verification:'unverified',count:2,sourceUpdated:'bad',password:'SECRET',staffNotes:'PRIVATE',email:'PRIVATE',coordinates:[1,2],rows:[{name:'PRIVATE'}],error:'PRIVATE'});assert.doesNotMatch(f.store.get(C.key),/SECRET|PRIVATE|coordinates|rows":\[\{\"name/);assert.equal(f.r.get('bus').meta.sourceUpdated,undefined);});
test('Corrupt or denied browser storage cannot prevent source loading',async()=>{for(const storage of [{getItem:()=>'{',setItem(){throw Error('Full');}},{getItem(){throw Error('Denied');},setItem(){throw Error('Denied');}}]){const r=C.create({storage});assert.equal(await r.observe('projects',async()=>42),42);assert.ok(r.get('projects').lastSuccess);}});
test('Observed reads preserve successful return values, errors and arguments',async()=>{const {r}=fixture(),value={data:[1]};assert.equal(await r.observe('projects',async()=>value),value);const failure=Error('Private technical error');await assert.rejects(r.observe('projects',async()=>{throw failure;}),e=>e===failure);assert.doesNotMatch(JSON.stringify(r.get('projects')),/Private/);});
test('Per-source refreshes retain failed payloads, update healthy sources and never invent first-run data',()=>{const sources=[{id:'a'},{id:'b'},{id:'c'}],cache=new Map(),first='2026-11-01',second='2026-11-03';C.retainSources(sources,[{status:'fulfilled',value:{features:['a1']}},{status:'fulfilled',value:{features:['b1']}},{status:'rejected',reason:Error('Down')}],cache,first);const next=C.retainSources(sources,[{status:'rejected',reason:Error('Down')},{status:'fulfilled',value:{features:['b2']}},{status:'rejected',reason:Error('Down')}],cache,second);assert.equal(next[0].lastSuccess,first);assert.deepEqual(next[0].value.features,['a1']);assert.equal(next[0].ok,false);assert.equal(next[0].cached,true);assert.equal(next[1].lastSuccess,second);assert.deepEqual(next[1].value.features,['b2']);assert.equal(next[2].value,undefined);assert.equal(next[2].cached,false);});
test('Public adapters leave writes and admin SR2T reads untouched, and never expose private draft counts',async()=>{let sourceCalls=0,writeCalls=0;const api=Object.freeze({enabled:true,listProjects:async()=>[{id:'draft',name:'PRIVATE',updatedAt:'2026-11-03'}],listSR2TSites:async draft=>{sourceCalls++;return draft?[{name:'PRIVATE'}]:[];},upsertProject:async()=>++writeCalls});const ctx={window:{tracksideSupabase:api,TracksideDataStatusCore:C},localStorage:{getItem:()=>null,setItem(){}},structuredClone,Date,Set,Map};vm.runInNewContext(fs.readFileSync(runtimeFile('trackside-data-status.js'),'utf8'),ctx);const wrapped=ctx.window.tracksideSupabase;assert.equal(wrapped.upsertProject,api.upsertProject);await wrapped.listProjects();assert.equal(ctx.window.TracksideDataStatus.get('projects').meta.count,undefined);await wrapped.listSR2TSites(true);assert.equal(ctx.window.TracksideDataStatus.get('sr2t').state,'idle');await wrapped.listSR2TSites(false);assert.equal(ctx.window.TracksideDataStatus.get('sr2t').meta.count,0);assert.equal(sourceCalls,2);assert.equal(writeCalls,0);assert.doesNotMatch(JSON.stringify(ctx.window.TracksideDataStatus.get('projects')),/PRIVATE/);});
test('Project labels distinguish recorded verification from the legacy saved-update fallback',()=>{const line=fs.readFileSync(runtimeFile('index.html'),'utf8').split(/\r?\n/).find(l=>l.startsWith('function projectVerificationInfo(')),ctx={Date,Number,Boolean};vm.runInNewContext(line+';this.info=projectVerificationInfo;',ctx);assert.equal(ctx.info({lastVerifiedAt:'2026-11-03',updatedAt:'2026-11-03'}).label,'Record last updated');assert.equal(ctx.info({metadata:{last_verified_at:'2026-10-01'},updatedAt:'2026-11-03'}).label,'Last verified');assert.equal(ctx.info({}).value,'Not recorded');});
for (const {type,query,actions} of [
 {type:'navigate',query:'project=demo',actions:['project','size']},
 {type:'reload',query:'project=demo&deployment=current',actions:['clear','size']},
 {type:'reload',query:'project=demo&view=shared',actions:['size']},
 {type:'back_forward',query:'project=demo',actions:['project','size']}
]) test(`Startup handles ${type} with ${query} after data and view initialization`,async()=>{
 const html=fs.readFileSync(runtimeFile('index.html'),'utf8');
 assert.match(html,/<html [^>]*data-tracker-starting/);
 assert.match(html,/<div class="shell" id="trackerShell" inert>/);
 const script=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(match=>match[1].includes('trackerStartupStatus'))?.[1];
 assert.ok(script);
 let ready,restored,onLoad;
 const nodes={
  trackerStartup:{hidden:false},trackerStartupStatus:{},trackerStartupRetry:{hidden:true,addEventListener(){}},
  trackerShell:{inert:true},placeholder:{}
 };
 const dataset={trackerStarting:''},order=[];
 const window={
  TracksideWorkspacePreview:{},
  performance:{getEntriesByType:entryType=>{assert.equal(entryType,'navigation');return [{type}];}},
  tracksideAppReady:new Promise(resolve=>{ready=resolve;}),
  TracksideMapView:{restored:new Promise(resolve=>{restored=resolve;})}
 };
 vm.runInNewContext(script,{
  window,URL,location:{href:'https://example.test/?'+query},
  document:{documentElement:{dataset},getElementById:id=>nodes[id],addEventListener:(name,fn)=>{assert.equal(name,'DOMContentLoaded');onLoad=fn;}},
  projectUrlParameter:'project',
  restoreProjectFromUrl:()=>{assert.ok(nodes.trackerShell.inert);order.push('project');return true;},
  syncSelectedProjectUrl:(id,options)=>{assert.equal(id,null);assert.equal(options.replace,true);order.push('clear');},
  map:{invalidateSize:()=>order.push('size')},
  setTimeout:()=>1,clearTimeout(){}
 });
 const boot=onLoad();
 ready();
 await Promise.resolve();
 assert.equal(nodes.trackerStartup.hidden,false);
 assert.equal(nodes.trackerShell.inert,true);
 restored();
 await boot;
 assert.deepEqual(order,actions);
 assert.equal(nodes.trackerShell.inert,false);
 assert.equal(nodes.trackerStartup.hidden,true);
 assert.equal('trackerStarting' in dataset,false);
});
test('Inline and changed external JavaScript parse, and new scripts never enter print templates',()=>{const html=fs.readFileSync(runtimeFile('index.html'),'utf8');for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g))if(!m[1].includes('src=')&&!m[1].includes('application/'))new vm.Script(m[2]);for(const file of ['trackside-data-status-core.js','trackside-data-status.js','trackside-data-status-ui.js','trackside-land.js','trackside-here.js','trackside-digest.js','trackside-project-details.js','trackside-controls-guide.js'])new vm.Script(fs.readFileSync(runtimeFile(file),'utf8'));assert.equal([...html.matchAll(/src="\.\/trackside-data-status-ui\.js/g)].length,1);assert.ok(html.indexOf('src="./trackside-data-status.js')<html.indexOf('const supabaseApi=window.tracksideSupabase'));});
(async()=>{for(const[n,f]of tests){await f();console.log('PASS '+n);}console.log(tests.length+' data status checks passed');})().catch(e=>{console.error(e);process.exitCode=1;});
