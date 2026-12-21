'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const A=require('../trackside-activity'),D=require('../trackside-infrastructure-dates');
const {inventory}=require('./activity-inventory.cjs');
const {atomicWrite}=require('./check-infrastructure-source.cjs');
const dir=path.join(__dirname,'../work/infrastructure-refresh/activity');
const digest=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const plain=s=>String(s||'').replace(/<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>/gi,' ')
 .replace(/<[^>]+>|&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/&#821[12];/g,'-').replace(/\s+/g,' ').trim();
const normalized=s=>plain(s).toLowerCase().replace(/\b(rd|st|dr|ave|blvd|pkwy|hwy)\b/g,v=>({rd:'road',st:'street',dr:'drive',ave:'avenue',blvd:'boulevard',pkwy:'parkway',hwy:'highway'})[v]).replace(/[^a-z0-9]+/g,' ').trim();
const skip=new Set('new road street county lane boulevard drive avenue interstate parkway highway from over bridge park north south east west main trail phase city construction locations georgia atlanta sidewalk sidewalks improvements project water sewer rehabilitation replacement installation section safety program widening intersection paving resurfacing dekalb fulton clayton county traffic service citywide services design extension locations station lines corridor utility maintenance multi'.split(' '));
const tokens=s=>[...new Set(normalized(s).split(' ').filter(w=>w.length>=4&&!skip.has(w)&&!/^(\d+|[a-z]?\d{2,})$/.test(w)))];
const feeds=[
 ['GDOT','https://www.dot.ga.gov/DriveSmart/_api/web/lists/getbytitle(%27MetroAtlantaRegion%27)/items?%24top=500','gdot'],
 ['Atlanta DOT','https://atldot.atlantaga.gov/advisories/','atlanta'],
 ['DeKalb County','https://dekalbcountyga.gov/news','dekalb'],
 ['Fulton County','https://www.fultoncountyga.gov/news','fulton'],
 ['ASTRA Group','https://astragroupinc.com/feed/','contractor'],
 ['Brasfield & Gorrie','https://www.brasfieldgorrie.com/feed/','contractor'],
 ['Rough Draft Atlanta','https://roughdraftatlanta.com/feed/','news']
];
const gdotViewer='https://www.dot.ga.gov/GDOT/Pages/WeekendLaneClosures.aspx';
async function read(url,headers={}){
 const res=await fetch(url,{headers,signal:AbortSignal.timeout(16000),redirect:'error'});
 if(!res.ok)throw Error('HTTP '+res.status);
 const value=await res.text();
 if(value.length>5000000)throw Error('Source too large');
 return value;
}
function parseFeed([publisher,url,kind],body){
 const agency=kind!=='news'&&kind!=='contractor',base={kind,publisher,agency};
 if(kind==='gdot'){
  const data=JSON.parse(body).d;
  if(!Array.isArray(data?.results)||data.__next)throw Error('Incomplete advisory list');
  return data.results.filter(r=>/fulton|dekalb|clayton/i.test([r.County_x0020_1,r.County_x0020_2].join(' '))).map(r=>({
   ...base,url:gdotViewer,pi:plain(r.Title),headline:plain(r.Description),text:plain([r.Work_x0020_to_x0020_be_x0020_Per,r.Lanes_x0020_Affected,r.Direction,r.Start_x0020_Time,r.End_x0020_Time,r.Duration_x0020_Cont_x002e__x0020].filter(Boolean).join(' · ')),
   published:r.Created?.slice(0,10),start:r.Begin_x0020_Date?.slice(0,10),finish:r.End_x0020_Date?.slice(0,10)
  }));
 }
 if(!agency){
  return [...body.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map(([,item])=>{
   const tag=k=>plain(item.split('<'+k+'>')[1]?.split('</'+k+'>')[0]?.replace(/<!\[CDATA\[|\]\]>/g,''));
   const date=Date.parse(tag('pubDate'));
   return {...base,url:tag('link'),headline:tag('title'),text:tag('description').slice(0,500),published:Number.isFinite(date)?A.iso(date):''};
  });
 }
 const found=new Map();
 for(const [,link,html] of body.matchAll(/<a\b[^>]*\bhref=["']([^"'<>]+)["'][^>]*>([\s\S]*?)<\/a>/gi)){
  let u;try{u=new URL(link,url);}catch{continue;}
  if(u.origin!==new URL(url).origin)continue;
  const stamp=u.pathname.match(/^\/news\/(\d{4})[-/](\d\d)[-/](\d\d)\//i);
  if(kind==='atlanta'?!u.pathname.startsWith('/traffic-advisory/'):!stamp)continue;
  const headline=plain(html);
  if(headline.length<8)continue;
  found.set(u.href,{...base,url:u.href,headline,text:'',published:stamp?stamp.slice(1).join('-'):''});
 }
 return [...found.values()];
}
function match(p,n){
 if(n.kind==='gdot'){
  const id=p.gdotId?.replace(/^gdot:/,'')||(p.source.kind==='gdot'?p.sourceId:'');
  if(!id||!/^M?\d{6,8}$/i.test(n.pi)||n.pi!==String(id))return null;
  return 'Exact GDOT project ID '+id;
 }
 if(n.agency&&n.kind!==({atlanta:'atlanta',fulton:'fulton',watershed:'dekalb',splost:'dekalb'})[p.source.kind])return null;
 const s=normalized(n.headline+' '+n.text),words=new Set(s.split(' '));
 const unique=tokens(p.name),hits=unique.filter(w=>words.has(w));
 const road=normalized(p.name).match(/\b(?:[a-z0-9]+ ){1,3}(?:street|road|drive|avenue|boulevard|parkway|highway)\b/g)||[];
 const address=road.find(r=>tokens(r).length&&(' '+s+' ').includes(' '+r+' '));
 if(address)return 'Street name · '+address;
 if(hits.some(w=>w.length>=6)&&/water main|sewer|resurfac|sidewalk|bridge/i.test(p.name)&&
  ['water main','sewer','resurfac','sidewalk','bridge'].some(k=>normalized(p.name).includes(k)&&s.includes(k)))
  return 'Name and scope · '+hits.join(' ');
 return null;
}
function classify(n,asOf){
 const s=n.headline+' '+n.text;
 if(!A.validDate(n.published)||n.published>asOf||n.published<A.add(asOf,-90)||!A.safeUrl(n.url))return null;
 if(n.finish&&(!A.validDate(n.finish)||n.finish<asOf||!A.validDate(n.start)||n.finish<n.start))return null;
 const blocked=/cancel+ed|complete repairs|restore service|postpon|suspend|on hold|reopen|completed|work has ended|no longer|not (?:yet )?(?:started|underway|begun)|delayed|reschedul/i.test(s);
 const active=!blocked&&n.kind!=='gdot'&&n.published>=A.add(asOf,-14)&&
  /\b(?:work (?:is )?(?:underway|under way|in progress)|crews (?:are |have )?(?:working|begun|started)|construction (?:has (?:begun|started)|is underway))\b/i.test(s)&&
  !/\b(?:proposed|may begin|will begin|expected to|scheduled to|weather permitting)\b/i.test(s);
 if(!blocked&&!active&&n.kind!=='gdot'&&!/closure|closed|road work|detour|lane shift|begins?|installation|repairs|construction|resurfac|paving/i.test(s))return null;
 if(!active&&!blocked&&/funding|planning meeting|request for proposals|bids?|awarded|permit application|public hearing/i.test(s))return null;
 return {claim:blocked?'verify':active?'active':'scheduled',blocked,confidence:blocked?'Low':active&&n.agency&&/\b(?:from|between)\b/i.test(s)?'High':'Medium'};
}
function finding(p,n,reason,asOf){
 const assessment=classify(n,asOf);
 if(n.kind!=='gdot'&&n.published<A.add(asOf,-30)&&!n.finish)return null;
 if(!assessment)return null;
 if(!n.agency||reason.startsWith('Street name')||n.ambiguous){
  assessment.claim='verify';assessment.confidence='Low';
  if(n.ambiguous)reason+=' · multiple projects match this notice';
 }
 const limits=n.headline.slice(0,280),excerpt=plain(n.text||n.headline).slice(0,450);
 const id=digest([p.id,n.publisher,n.url,normalized(limits),n.start,n.finish,normalized(excerpt),n.published]);
 return {id,infrastructure_id:p.id,project_name:p.name,source_name:n.publisher,source_url:n.url,
  evidence:{...assessment,limits,excerpt,published:n.published,start:n.start||'',finish:n.finish||'',match:reason,
   timing:p.timing.label,near:p.near,phase:p.sourceStatus||'',schedule:D.scheduleSummary(p)},
  checked_at:new Date().toISOString(),priority:p.timing.rank+(p.near.sr2t?2:0)+(p.near.stops?1:0)};
}
function choose(rows,notices,asOf,history={},limit=30,rechecks=new Set()){
 const candidates=[],matched=new Map();
 for(const p of rows){
  const timing=A.cadence(p,asOf);if(!timing)continue;
  const matches=notices.flatMap(n=>{
   const reason=match(p,n);
   if(!reason||n.finish&&n.finish<asOf||n.published&&n.published<A.add(asOf,-90))return [];
   if(n.kind!=='atlanta'&&!classify(n,asOf))return [];
   if(matched.has(n)&&matched.get(n)!==p.id)n.ambiguous=true;
   matched.set(n,p.id);
   return [{notice:n,reason}];
  });
  const last=history[p.id],next=last&&A.add(last,timing.interval);
  const recheck=rechecks.has(p.id);
  if(next&&next>asOf&&!matches.length&&!recheck)continue;
  // Rotate ties among previously unchecked jobs without letting age eclipse a dated ID match.
  const age=last?Math.max(0,(Date.parse(asOf)-Date.parse(next))/86400000):
   2+(Date.parse(asOf)/86400000+parseInt(digest(p.id).slice(0,6),16))%7;
  const score=timing.rank*10+['routes','stops','sr2t','capital'].reduce((n,k)=>n+(p.near[k]?2:0),0)+
   (recheck?240:0)+(matches.some(m=>m.notice.kind==='gdot')?150:
    matches.some(m=>m.notice.agency&&m.notice.published&&m.reason.startsWith('Name and scope'))?125:
    matches.length?30:0)+(p.near.sr2t?1:0)+Math.min(90,age*5);
  candidates.push({...p,timing,matches,score,recheck});
 }
 candidates.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
 const selected=new Set(),take=(filter,n)=>{for(const p of candidates)if(selected.size<limit&&!selected.has(p)&&filter(p)){selected.add(p);if(!--n)break;}};
 // Authoritative notices can surface a job even when its dates are missing.
 take(p=>p.recheck,6);
 take(p=>p.matches.length,10);
 for(const kind of ['atlanta','gdot','fulton','watershed'])take(p=>p.source.kind===kind,2);
 take(p=>p.timing.rank===6,3);
 take(p=>p.timing.rank===5,1);
 take(p=>p.timing.rank===7,3);
 take(p=>p.timing.rank===4,1);
 take(p=>p.timing.rank===2,1);
 take(p=>[3,1].includes(p.timing.rank),1);
 take(()=>true,limit);
 return [...selected].sort((a,b)=>b.score-a.score);
}
async function run(){
 fs.mkdirSync(dir,{recursive:true});
 const asOf=A.today(),readFile=(name,fallback)=>fs.existsSync(path.join(dir,name))?JSON.parse(fs.readFileSync(path.join(dir,name),'utf8')):fallback;
 const history=readFile('history.json',{}),coverage=[];
 // Optional vetted publisher and contractor RSS feeds are local operator configuration.
 const extra=readFile('publishers.json',[]);
 if(!Array.isArray(extra)||extra.length>15||extra.some(e=>!e.publisher||!A.safeUrl(e.url)||!['contractor','news'].includes(e.kind)))throw Error('Invalid publisher configuration');
 const allFeeds=feeds.concat(extra.map(e=>[e.publisher,e.url,e.kind]));
 const [data,sources]=await Promise.all([inventory(),Promise.all(allFeeds.map(async feed=>{
  try{
   const body=await read(feed[1],feed[2]==='gdot'?{accept:'application/json;odata=verbose'}:{});
   const list=parseFeed(feed,body);
   if(!list.length)throw Error('No readable notices');
   coverage.push({source:feed[0],count:list.length});
   return list;
  }catch(e){coverage.push({source:feed[0],error:e.message});return [];}
 }))]);
 if(!sources.flat().length||!data.rows.length)throw Error('No usable sources. Previous report retained.');
 const dueHistory=Object.fromEntries(Object.entries(history).filter(([,last])=>last!==asOf));
 const decisions=Object.values(readFile('decisions.json',{}));
 const rechecks=new Set(decisions.filter(row=>['approved','deferred'].includes(row.decision)&&A.state(row,asOf)==='pending').map(row=>row.infrastructure_id));
 const projects=choose(data.rows,sources.flat(),asOf,dueHistory,30,rechecks),findings=new Map();
 const details=new Map();
 for(const p of projects){
  for(const {notice:n,reason} of p.matches){
   if(n.kind==='atlanta'){
    if(!details.has(n.url)){
     try{
      const article=await read(n.url);
      const published=article.match(/(?:article:published_time|datePublished)[^>]{1,55}?(\d{4}-\d\d-\d\d)/i)?.[1];
      const content=plain(article.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1]||'');
      details.set(n.url,{published,text:content.split(/\bWhat\s+/).pop().slice(0,500)});
      if(!published)coverage.push({source:n.url,error:'Publication date missing'});
     }catch(e){coverage.push({source:n.url,error:e.message});details.set(n.url,{});}
    }
    Object.assign(n,details.get(n.url));
   }
   const item=finding(p,n,reason,asOf);
   if(item)findings.set(item.id,item);
  }
 }
 const report={rechecks:[...rechecks],schema:'tracker.activity.1',checked_at:new Date().toISOString(),coverage,feeds:data.feeds,warnings:data.warnings,transit:data.transit,
  projects:projects.map(p=>({id:p.id,name:p.name,agency:p.agency,timing:p.timing,near:p.near,score:p.score,recheck:p.recheck,parts:A.parts(p.geometry).length})),
  findings:[...findings.values()]};
 const partial=data.warnings.length||coverage.some(s=>s.error);
 if(!partial)for(const p of projects)history[p.id]=asOf;
 const json=JSON.stringify(report,null,2)+'\n';
 atomicWrite(path.join(dir,report.checked_at.replace(/[:.]/g,'-')+'.json'),json);
 atomicWrite(path.join(dir,'latest.json'),json);
 if(!partial){atomicWrite(path.join(dir,'history.json'),JSON.stringify(history));atomicWrite(path.join(dir,'last-complete.json'),json);}
 console.log(JSON.stringify({projects:projects.length,findings:findings.size,coverage,warnings:data.warnings,transit:data.transit,partial:!!partial}));
 if(partial)process.exitCode=2;
}
if(require.main===module)run().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={choose,match,classify,finding,parseFeed};
