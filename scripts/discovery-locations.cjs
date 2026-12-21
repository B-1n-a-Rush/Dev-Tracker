'use strict';
// Advisory map hints only. Never copy reference geometry into an agency record or decision.
const fs=require('node:fs'),path=require('node:path');
const roads=require('./discovery-roads.cjs');
const {positionInGeometry}=require('../trackside-city-limits.js');
const {atomicWrite}=require('./check-infrastructure-source.cjs');
const aliases={street:'st',road:'rd',drive:'dr',avenue:'ave',boulevard:'blvd',highway:'hwy',lane:'ln',
 parkway:'pkwy',trail:'trl',circle:'cir',court:'ct',place:'pl',terrace:'ter',southeast:'se',northeast:'ne',
 southwest:'sw',northwest:'nw',north:'n',south:'s',east:'e',west:'w'};
const clean=value=>String(value||'').toLowerCase().replace(/\./g,'').replace(/[^a-z0-9]+/g,' ').trim()
 .split(' ').map(w=>aliases[w]||w).join(' ');
const key=name=>clean(name).replace(/ (ne|nw|se|sw)$/,'');
const quadrant=name=>clean(name).match(/ (ne|nw|se|sw)$/)?.[1];
const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
const distance=(a,b)=>Math.hypot((a[0]-b[0])*92500,(a[1]-b[1])*111200);
function bounds(points){
 const box=[Infinity,Infinity,-Infinity,-Infinity];
 for(const [x,y] of points){
  box[0]=Math.min(box[0],x);box[1]=Math.min(box[1],y);
  box[2]=Math.max(box[2],x);box[3]=Math.max(box[3],y);
 }
 return box;
}
function locations(edgeList){
 const nodes=new Map();
 for(const e of edgeList){
  nodes.set(e.from,e.coords[0]);nodes.set(e.to,e.coords.at(-1));
 }
 return nodes;
}
function junctions(main,other){
 const nodes=locations(main);
 return [...locations(other)].filter(([id,p])=>nodes.has(id)&&same(p,nodes.get(id)));
}
// Follow actual edges along one named street. A path must be unique even in the
// presence of divisions and loops. A visual crossing is not a shared junction.
function trace(edges,from,to){
 if(!from||!to||from===to)return null;
 const adj=new Map();
 for(const edge of edges)for(const id of [edge.from,edge.to]){
  if(!adj.has(id))adj.set(id,[]);
  adj.get(id).push(edge);
 }
 function pathWithout(skip){
  const queue=[from],parent=new Map([[from,null]]);
  for(const here of queue){
   for(const edge of adj.get(here)||[]){
    if(edge===skip)continue;
    const next=edge.from===here?edge.to:edge.from;
    if(parent.has(next))continue;
    parent.set(next,{edge,here});
    if(next===to){
     const path=[];
     for(let id=to;id!==from;id=parent.get(id).here)path.push(parent.get(id));
     return path.reverse();
    }
    queue.push(next);
   }
  }
  return null;
 }
 const steps=pathWithout();
 if(!steps||steps.length>150||steps.some(s=>pathWithout(s.edge)))return null;
 const coords=[];
 let length=0;
 for(const {edge,here} of steps){
  const points=here===edge.from?edge.coords:[...edge.coords].reverse();
  if(coords.length&&!same(coords.at(-1),points[0]))return null;
  for(const p of points){
   if(coords.length){
    const gap=distance(coords.at(-1),p);
    if(!gap)continue;
    if(gap<.1||gap>2000)return null;
    length+=gap;
   }
   coords.push(p);
  }
 }
 if(coords.length<2||coords.length>5000||length>12000||length<5)return null;
 return {geometry:{type:'LineString',coordinates:coords},ids:steps.map(s=>s.edge.id)};
}
function scopeOf(item){
 return item.feed==='brook'?'Brookhaven':item.jurisdiction;
}
function parse(item){
 const value=(item.limits||item.name||'').trim().replace(/[. ]+$/,'');
 const text=value.replace(/^(?:near\s+)?\d+\s+/i,'');
 const address=Number(value.match(/^(?:near\s+)?(\d+)\s+/i)?.[1]);
 const between=text.match(/^(.+?)\s+between\s+(.+?)\s+and\s+(.+)$/i);
 const from=text.match(/^(.+?)\s+from\s+(.+?)\s+to\s+(.+)$/i);
 const crossing=text.match(/^(.+?)\s+(?:at|&|\/|@)\s+(.+)$/i);
 const parts=between||from||crossing;
 return {address,main:parts?.[1]||text,start:parts?.[2],end:parts?.[3],crossing:!!crossing&&!between&&!from};
}
function index(edges){
 const streets=new Map();
 for(const road of edges){
  const k=key(road.name);
  if(!streets.has(k))streets.set(k,[]);
  streets.get(k).push(road);
 }
 return streets;
}
function findStreet(streets,input,exact=false){
 if(!input)return [];
 const words=clean(input).split(' ');
 for(let n=words.length;n>=2;n--){
  const candidate=words.slice(0,n).join(' '),q=quadrant(candidate);
  const found=streets.get(key(candidate));
  if(found){
   if(n<words.length&&!/^(?:sidewalk|intersection|multi|path|streetscape|water|sewer|project|phase|extension|parallel|storm|rehabilitation|resurfacing|greenway|safety|bridge|hwy)\b/.test(words.slice(n).join(' ')))return [];
   return found.filter(e=>!q||!quadrant(e.name)||quadrant(e.name)===q);
  }
  if(exact||q)break;
 }
 return [];
}
function center(item,streets,area){
 const p=parse(item);
 const region=area?{kind:'region',bounds:area.bounds,place:scopeOf(item)}:null;
 const main=findStreet(streets,p.main);
 if(!main.length)return region;
 const name=main[0].name;
 const start=junctions(main,findStreet(streets,p.start,!p.crossing));
 const end=junctions(main,findStreet(streets,p.end,true));
 const block=p.address?main.filter(e=>e.ranges?.some(([a,b])=>p.address>=Math.min(a,b)&&p.address<=Math.max(a,b)
  &&(a%2!==b%2||p.address%2===a%2))):[];
 const otherLimits=/\b(?:near|north of|south of|east of|west of|approximately|beyond|just|offset|ft|feet|mile|before|after)\b|[;]/i.test(item.limits||item.name);
 if(start.length===1&&end.length===1&&!otherLimits){
  const line=trace(main,start[0][0],end[0][0]);
  if(line&&block.length&&!block.some(e=>line.ids.includes(e.id))){
   return {kind:'limits',name,bounds:bounds([...line.geometry.coordinates,...block.flatMap(e=>e.coords)]),
    note:'The address block falls outside the named crossings. Check the limits with the agency.'};
  }
  if(line){
   return {kind:'alignment',name,limits:name+' between '+p.start+' and '+p.end,...line};
  }
 }
 if(block.length===1)return {kind:'block',name,bounds:bounds(block[0].coords)};
 if(start.length||end.length){
  const points=[...start,...end].map(x=>x[1]);
  const junction=p.crossing&&points.length===1;
  const missing=!start.length?p.start:!end.length?p.end:'';
  const note=junction?'Check the intersection and exact work location.':missing?
   'Could not match '+missing+' on this street. Check the named crossings.':
   'The named limits do not identify one clear route. Check the crossings and trace the verified section.';
  return {kind:junction?'junction':'limits',name,bounds:bounds(points),note};
 }
 if(!area||main.length===0)return region;
 const box=bounds(main.flatMap(e=>e.coords));
 return {kind:'street',name,bounds:box};
}
function inArea(e,area){
 const [w,s,x,y]=area.bounds;
 return e.coords.some(p=>p[0]>=w&&p[0]<=x&&p[1]>=s&&p[1]<=y&&positionInGeometry(p,area.geometry));
}
// Narrow a region-only view where a city name or a single same-phase city
// project provides a better frame. Never reuse these bounds as work limits.
function areaHint(item,report,areas){
 if(item.feed==='brook'){
  const outlines=report.items.filter(r=>r.feed==='projects'&&!r.stale&&
   r.geometry?.type==='Polygon'&&clean(r.name)===clean(item.name));
  if(outlines.length===1)return {kind:'outline',bounds:bounds(outlines[0].geometry.coordinates[0]),
   note:'Showing a same-name city project area. Check for a duplicate and verify exact work limits.'};
 }
 const county=areas.counties.find(c=>c.name===item.jurisdiction+' County');
 if(county){
  const cities=areas.cities.filter(c=>clean(item.name).startsWith(clean(c.name)+' ')&&
   positionInGeometry([(c.bounds[0]+c.bounds[2])/2,(c.bounds[1]+c.bounds[3])/2],county.geometry));
  if(cities.length===1)return {kind:'region',place:cities[0].name,bounds:cities[0].bounds};
 }
 return null;
}
function catalog(){
 const data=fs.readFileSync(path.join(__dirname,'../trackside-city-limits-data.js'),'utf8');
 return JSON.parse(data.slice(data.indexOf('{'),data.lastIndexOf('}')+1));
}
async function build(report,dir){
 const needed=report.items.filter(r=>!r.stale&&!r.geometry);
 const directory=path.join(dir,'../road-reference');
 const areas=catalog();
 const text=needed.map(r=>' '+clean(r.limits||r.name)+' ').join(' | ');
 const {edges,errors,edition,base}=await roads.load(directory,n=>text.includes(' '+key(n)+' '));
 const hints={},scopes=new Map();
 for(const item of needed){
  const scope=scopeOf(item);
  if(!scopes.has(scope)){
   const county=areas.counties.find(a=>a.name===scope+' County');
   const area=county||areas.cities.find(a=>a.name===scope);
   // Missing county data can hide a second intersection. Skip tracing in affected areas.
   const missing=errors.includes(scope)||scope==='Brookhaven'&&errors.includes('DeKalb')||
    scope==='Atlanta'&&errors.some(e=>['Fulton','DeKalb'].includes(e));
   const list=missing||!area?[]:edges.filter(e=>county?e.county===scope:inArea(e,area));
   scopes.set(scope,{area,streets:index(list)});
  }
  const {area,streets}=scopes.get(scope);
  let hint=center(item,streets,area);
  if(hint?.kind==='region')hint=areaHint(item,report,areas)||hint;
  if(hint)hints[item.id]={...hint,revision:item.revision};
 }
 const result={checked:report.checked,edition,base,errors,hints};
 atomicWrite(path.join(dir,'locations.json'),JSON.stringify(result));
 return result;
}
if(require.main===module){
 const dir=path.join(__dirname,'../work/infrastructure-refresh/discovery');
 build(JSON.parse(fs.readFileSync(path.join(dir,'latest.json'),'utf8')),dir).then(r=>{
  const counts={};
  for(const h of Object.values(r.hints))counts[h.kind]=(counts[h.kind]||0)+1;
  console.log({counts,unavailable:r.errors});
  if(r.errors.length)process.exitCode=2;
 }).catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports={build,trace,center,index,areaHint};
