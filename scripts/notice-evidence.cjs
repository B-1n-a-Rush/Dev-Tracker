'use strict';
// Declarations in an announcement are evidence for review. Never execute embedded content.
const {spawnSync}=require('node:child_process');
const A=require('../trackside-activity');
const plain=s=>String(s||'').replace(/<(script|style|nav|footer|header)\b[^>]*>[\s\S]*?<\/\1>/gi,' ')
 .replace(/<[^>]+>|&nbsp;|&#160;/gi,' ').replace(/&amp;/g,'&').replace(/&(?:n|m)dash;|&#821[12];/g,'–')
 .replace(/&#(\d{1,6});/g,(_,n)=>String.fromCodePoint(+n)).replace(/\s+/g,' ').trim();
function links(html,base){
 const result=new Map();
 for(const m of html.matchAll(/<a\b[^>]*?href=["']([^"'<>]+)["'][^>]*>([\s\S]*?)<\/a>/gi)){
  try{
   const u=new URL(m[1].replaceAll('&amp;','&'),base);
   if(A.safeUrl(u.href))result.set(u.href,plain(m[2]).slice(0,180));
  }catch{}
 }
 return [...result].map(([url,label])=>({url,label}));
}
function schedule(text,published){
 const months='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
 const parse=(m,d,y)=>{const v=[y,String(months.indexOf(m.toLowerCase().slice(0,3))+1).padStart(2,'0'),String(d).padStart(2,'0')].join('-');return A.validDate(v)?v:'';};
 const dates=[...text.matchAll(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s*(\d{1,2})(?!\d)(?:st|nd|rd|th)?(?:,?\s+(20\d\d))?/gi)];
 let start='',finish='';
 for(let i=1;i<dates.length;i++){
  const a=dates[i-1],b=dates[i],join=text.slice(a.index+a[0].length,b.index);
  if(!/^\s*,?\s*(?:to|through|until|–|—|-)\s*(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\s+)?$/i.test(join))continue;
  const year=a[3]||published?.slice(0,4);
  if(!year)continue;
  const x=parse(a[1],a[2],year),y=parse(b[1],b[2],b[3]||year);
  if(x&&y&&x<=y){start=x;finish=y;break;}
 }
 // Use an explicitly dated, single-day advisory only when the duration starts
 // with that day and has no language implying a longer or overnight window.
 if(!start&&dates.length===1&&dates[0][3]){
  const a=dates[0],before=text.slice(0,a.index),after=text.slice(a.index+a[0].length);
  if(/Date\s*&\s*Duration:\s*(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\s*)?$/i.test(before)
    &&!/\b(?:through|overnight|until|beginning|continue|days?|weeks?|months?)\b|p\.?m\.?.{1,22}a\.?m/i.test(after.split(/Details:/i)[0]))
   start=finish=parse(a[1],a[2],a[3]);
 }
 const span=text.match(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+20\d\d\s*(?:to|through|until|–|-)\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+20\d\d/i)?.[0]||'';
 // A month-only completion remains text. Do not invent a last day.
 if(!start&&span){
  const a=dates.find(d=>/begins?|launch|start/i.test(text.slice(Math.max(0,d.index-100),d.index+60))&&span.toLowerCase().startsWith(d[1].toLowerCase()));
  if(a)start=parse(a[1],a[2],a[3]||span.match(/20\d\d/)[0]);
 }
 const hours=text.match(/\b(?:normal construction|operational|work(?:ing)?|construction) hours.{0,175}/i)?.[0].split(/(?<=\.)\s+(?=[A-Z][a-z]+\s)|Details:|Traffic Control:/)[0]?.trim()||'';
 return {start,finish,window:span,hours};
}
function article(n,html){
 const published=html.match(/(?:article:published_time|datePublished)[^>]{1,55}?(\d{4}-\d\d-\d\d)/i)?.[1]||n.published;
 const body=html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1]||html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1]||html;
 let text=plain(body);
 const at=text.toLowerCase().indexOf(n.headline.toLowerCase());
 if(at>=0)text=text.slice(at);
 if(/FOR IMMEDIATE RELEASE/i.test(text))text=text.split(/FOR IMMEDIATE RELEASE/i).pop();
 text=text.replace(/[\w.+-]+@[\w.-]+/g,'').replace(/\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/g,'');
 if(n.kind==='dwm'&&text.includes('Location:'))text=text.slice(text.indexOf('Location:'));
 text=text.split(/(?:Related (?:News|Articles|Posts)|More News|Latest (?:News|Posts)|Other News|Contact Us|###|For more information|Department of Watershed Management Administrative Offices)/i)[0].slice(0,18000);
 const limits=text.match(/Location:\s*(.{4,225}?)(?=\s+(?:Date|Time|Details|Duration|Traffic Control|Hours)\b)/i)?.[1];
 const documents=links(body,n.url).filter(d=>/\.pdf\b|\.png\b|\.jpg\b|\/DocumentCenter\/View\//i.test(d.url)&&new URL(d.url).origin===new URL(n.url).origin);
 for(const m of body.matchAll(/<img\b[^>]+>/gi)){
  if(!/\b(map|alignment|detour|work zone)\b/i.test(m[0]))continue;
  const src=m[0].match(/\bsrc=["']([^"'<>]+)["']/i)?.[1];if(!src)continue;
  try{const url=new URL(src,n.url);if(A.safeUrl(url.href)&&url.origin===new URL(n.url).origin)documents.push({url:url.href,label:'Published map'});}catch{}
 }
 return {...n,text,published,limits,documents:documents.slice(0,5).map(d=>({...d,label:d.label||'Supporting document'})),...schedule(text,published)};
}
function defaultPython(){
 const path=require('node:path'),fs=require('node:fs');
 const exe=path.join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe');
 return fs.existsSync(exe)?exe:'python';
}
async function pdf(url,origin,range=[1,25]){
 const u=new URL(url);
 if(u.origin!==new URL(origin).origin||!A.safeUrl(url))throw Error('External document requires manual review');
 const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)});
 if(!res.ok||Number(res.headers.get('content-length'))>48000000)throw Error('PDF unavailable or too large');
 const chunks=[];let count=0;
 for await(const data of res.body){count+=data.length;if(count>48000000)throw Error('PDF too large');chunks.push(data);}
 const bytes=Buffer.concat(chunks);
 if(bytes.subarray(0,5).toString()!=='%PDF-')throw Error('Not a PDF');
 const result=spawnSync(process.env.TRACKER_PYTHON||defaultPython(),['-I','-c',
  'from pypdf import PdfReader\nimport sys,io,json\nr=PdfReader(io.BytesIO(sys.stdin.buffer.read()))\nprint(json.dumps([(i+1,r.pages[i].extract_text()[:10000]) for i in range(int(sys.argv[1])-1,min(int(sys.argv[2]),len(r.pages)))]))',...range.map(String)],
  {input:bytes,encoding:'utf8',timeout:30000,maxBuffer:8000000,windowsHide:true});
 if(result.status!==0)throw Error('PDF extraction failed. Check Python and pypdf.');
 const pages=JSON.parse(result.stdout);
 if(!pages.some(p=>p[1].trim()))throw Error('Image-only PDF requires map review');
 return pages;
}
async function enrich(n,read,coverage){
 try{
  const full=article(n,await read(n.url));
  if(!full.published||!full.text)throw Error('Missing article text or publication date');
  for(const doc of full.documents.filter(d=>/\.pdf\b/i.test(d.url)).slice(0,2)){
   try{
    const pages=await pdf(doc.url,n.url);
    const relevant=pages.filter(p=>/\b(?:closures?|detour|work hours|construction|project limits)\b/i.test(p[1]));
    if(relevant.length){
     const detail=plain(relevant[0][1]).slice(0,1000);
     doc.label+=' · p. '+relevant[0][0];doc.excerpt=detail.slice(0,320);
     full.text+=' '+detail;
     const timing=schedule(detail,full.published);
     if(!full.window&&!full.start&&timing.start&&timing.finish)Object.assign(full,timing);
     else if(timing.start&&full.start&&timing.start!==full.start||timing.finish&&full.finish&&timing.finish!==full.finish)full.ambiguous=true;
    }
   }catch(e){coverage.push({source:doc.url,error:e.message});}
  }
  return full;
 }catch(e){coverage.push({source:n.url,error:e.message});return {...n,ambiguous:true};}
}
module.exports={plain,links,article,schedule,enrich,pdf};
