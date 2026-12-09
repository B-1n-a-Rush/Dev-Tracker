const runtimeFile = require('./helpers/runtime-file.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const C=require(runtimeFile('trackside-digest-core.js')),N=require(runtimeFile('trackside-news-core.js'));
const tests=[],test=(name,fn)=>tests.push([name,fn]),now='2026-11-03T12:00:00Z';
const project=(id,x=-84.4)=>C.project({id,name:'Project '+id,longitude:x,latitude:33.75,status:'Planning'});
const article=(id='1',project_id='a',published_at='2026-10-31T12:00:00Z')=>({id,project_id,published_at,title:'Source-backed coverage '+id,url:'https://example.org/'+id,publisher:'Publisher',reviewed_at:now});
const watch=()=>({id:'w',name:'My watch',createdAt:now,scope:{type:'projects',ids:['a']},baseline:{}});
const snap=(w,rows,ok=true)=>C.snapshot(w,{at:now,groups:{projects:{ok:true,items:[project('a'),project('b')]},news:ok?{ok:true,items:rows.map(a=>C.news(a,project(a.project_id)))}:{ok:false,error:'Offline'}}});
test('Recent filter uses publication date, includes exact boundary, excludes future, unknown and old dates',()=>{
 const rows=[article(),article('2','b','2026-10-04T12:00:00Z'),article('3','c',null),article('4','d','2026-11-04T00:00:00Z'),article('5','e','2026-09-20')];
 assert.deepEqual([...N.recentIds(rows,30,Date.parse(now))],['a','b']);assert.deepEqual([...N.recentIds(rows,90,Date.parse(now))],['a','b','e']);
});
test('Unsafe links are excluded; duplicate URLs are deduplicated within each project, not across projects',()=>{
 const a=article(),b={...a,id:'2'},c={...a,id:'3',project_id:'b'};
 assert.equal(N.sorted([a,b,c,{...a,id:'4',url:'javascript:alert(1)'}]).length,2);
});
test('Adding and removing infrastructure coverage preserves unread development changes for the same area',async()=>{
 const geometry={type:'Point',coordinates:[-84.4,33.75]};
 const w={...watch(),scope:{type:'station',geometry,radius:804.672,projectsOnly:true}};
 const comparison=(watch,changed)=>C.snapshot(watch,{at:now,groups:{
  projects:{ok:true,items:[changed?C.project({id:'a',name:'Project a',longitude:-84.4,latitude:33.75,status:'Construction'}):project('a')]},
  'infra:example':{ok:true,items:[]}
 }});
 const reviewed=C.reviewed(w,await comparison(w,false));
 const broader={...reviewed,scope:C.scope({...w.scope,projectsOnly:false})};
 const current=await comparison(broader,true),updated=C.preserveSourceBaselines(broader,current);
 const delta=C.changes(updated,current);
 assert.equal(updated.reviewedAt,reviewed.reviewedAt);
 assert.deepEqual(updated.baseline.projects,reviewed.baseline.projects);
 assert.ok(updated.baseline['infra:example']);
 assert.equal(delta.coverageChanged,false);
 assert.equal(delta.items.length,1);
 assert.deepEqual(delta.items[0].fields.map(f=>f.key),['status']);
 const narrower={...updated,scope:w.scope};
 const narrow=await comparison(narrower,true);
 assert.equal(C.changes(C.preserveSourceBaselines(narrower,narrow),narrow).items.length,1);
 const moved={...broader,scope:{...broader.scope,radius:1609.344}};
 const movedSnapshot=await comparison(moved,true);
 assert.equal(C.changes(C.preserveSourceBaselines(moved,movedSnapshot),movedSnapshot).coverageChanged,true);
});
test('Project watch includes only articles for its saved project',async()=>{const s=await snap(watch(),[article(),article('2','b')]);assert.equal(s.groups.news.items.length,1);assert.equal(s.groups.news.items[0].values.projectId,'a');});
test('Spatial watch joins news to project location, retaining only nearby coverage',async()=>{const w=watch();w.scope={type:'station',geometry:{type:'Point',coordinates:[-84.4,33.75]},radius:804.672};const s=await C.snapshot(w,{at:now,groups:{news:{ok:true,items:[C.news(article(),project('a')),C.news(article('2','b'),project('b',-85))]}}});assert.equal(s.groups.news.items.length,1);});
test('Existing watches migrate without declaring their entire article history newly discovered',async()=>{const w=watch(),s=await snap(w,[article()]),delta=C.changes(w,s);assert.equal(delta.items.length,0);assert.ok(delta.initial.includes('news'));const base=C.reviewed(w,s);assert.equal(C.changes(base,s).items.length,0);assert.equal(C.parse(JSON.stringify({version:1,watches:[base]}))[0].baseline.news.items.length,1);});
test('An older publication newly approved after baseline is a coverage update, not a change of project facts',async()=>{let w=watch();w=C.reviewed(w,await snap(w,[]));const s=await snap(w,[article('old','a','2025-02-01')]),d=C.changes(w,s);assert.equal(d.items.length,1);assert.equal(d.items[0].kind,'new-coverage');assert.equal(d.items[0].record.type,'news');assert.deepEqual(d.items[0].fields,[]);assert.equal(C.changes(C.reviewed(w,s,[d.items[0].key]),s).items.length,0);});
test('Failed article fetch retains review baseline and never marks missing coverage removed',async()=>{let w=watch();w=C.reviewed(w,await snap(w,[article()]));const s=await snap(w,[],false),reviewed=C.reviewed(w,s);assert.deepEqual(reviewed.baseline.news,w.baseline.news);assert.equal(C.changes(w,s).errors[0].group,'news');});
test('Automatic bookmark synchronization preserves news review state for retained projects',async()=>{let w=watch();w.id=C.savedWatchId;w=C.reviewed(w,await snap(w,[article()]));const result=C.syncBookmarks([w],['a','b'],[project('a'),project('b')],now);assert.deepEqual(result.watches[0].baseline.news,w.baseline.news);const removed=C.syncBookmarks(result.watches,['b'],[],now);assert.equal(removed.watches[0].baseline.news.items.length,0);});
function client(fail=false){const calls=[],ctx={console,URL,URLSearchParams,Date,JSON,setTimeout:()=>1,clearTimeout(){},localStorage:{getItem:()=>null,setItem(){},removeItem(){}},TRACKSIDE_SUPABASE_CONFIG:{url:'https://fixture.supabase.co',publishableKey:'test',syncEnabled:true},fetch:async(url,options)=>{calls.push({url,options});const u=new URL(url),offset=Number(u.searchParams.get('offset')||0);if(fail&&offset)return{ok:false,status:500,text:async()=>'{"message":"Offline"}'};return{ok:true,status:200,text:async()=>JSON.stringify(offset? [article('101')]:Array.from({length:100},(_,i)=>article(String(i))))};}};ctx.window=ctx;vm.runInNewContext(fs.readFileSync(runtimeFile('supabase-data.js'),'utf8'),ctx);return{api:ctx.tracksideSupabase,calls};}
test('Approved article reads page beyond 100 and expose no review notes, evidence, or reviewer identity',async()=>{const h=client(),rows=await h.api.listApprovedNewsHistory();assert.equal(rows.length,101);assert.equal(h.calls.length,2);for(const c of h.calls){const u=new URL(c.url);assert.equal(u.searchParams.get('review_status'),'eq.approved');assert.doesNotMatch(u.searchParams.get('select'),/reviewed_by|evidence|review_note/);assert.ok(!c.options.method||c.options.method==='GET');}const p=client();await p.api.listProjectNewsHistory('a&bad=x');assert.equal(new URL(p.calls[0].url).searchParams.get('project_id'),'eq.a&bad=x');});
test('Later page failure rejects the entire fetch instead of silently truncating coverage',async()=>{await assert.rejects(()=>client(true).api.listApprovedNewsHistory(),/Offline/);});
test('Switching between cached date filters stays ready, synchronizes matches and does not refetch',async()=>{
 const nodes={recentNewsFilter:{value:'all'},recentNewsStatus:{textContent:''},retryRecentNews:{hidden:true}};for(const node of Object.values(nodes))node.addEventListener=(event,fn)=>node[event]=fn;
 const recent=article('1','a',new Date(Date.now()-86400000).toISOString());
 let calls=0;const ctx={Date,Set,Promise,console,document:{getElementById:id=>nodes[id]},render(){},TracksideNewsCore:N,tracksideSupabase:{listApprovedNewsHistory:async()=>{calls++;return [recent];}}};ctx.window=ctx;vm.runInNewContext(fs.readFileSync(runtimeFile('trackside-news.js'),'utf8'),ctx);
 await ctx.TracksideNews.load();for(const days of ['90','30']){nodes.recentNewsFilter.value=days;nodes.recentNewsFilter.change();await new Promise(setImmediate);assert.equal(ctx.TracksideNews.matches('a'),true);assert.match(nodes.recentNewsStatus.textContent,/Articles published/);}assert.equal(calls,1);ctx.TracksideNews.clear();assert.equal(ctx.TracksideNews.matches('missing'),true);
});
test('Map links retain the news range and older links default to no publication filter',()=>{const M=require(runtimeFile('trackside-map-view-core.js')),base={v:1,map:[33.75,-84.4,12],filters:{news:'90'}};assert.equal(M.decode(M.encode(base)).filters.news,'90');assert.equal(M.normalize({v:1,map:base.map}).filters.news,'all');});
(async()=>{for(const[name,fn]of tests){await fn();console.log('PASS '+name);}console.log(tests.length+' news checks passed');})().catch(e=>{console.error(e);process.exitCode=1;});
