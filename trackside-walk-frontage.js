/* Resolve a project to a parcel and select starts on mapped frontage sidewalks. */
(function(root,factory){
 if(typeof module==='object'&&module.exports)module.exports=factory(require('./trackside-walk-core.js'),require('./trackside-parcel-search-core.js'));
 else root.TracksideWalkFrontage=factory(root.TracksideWalkCore,root.TracksideParcelSearchCore);
})(globalThis,function(C,P){
 'use strict';
 const streetTypes=new Set(['ST','RD','AVE','BLVD','DR','LN','CT','CIR','PKWY','HWY','PL','TER','TRL','WAY']);
 const directions=new Set(['N','S','E','W','NE','NW','SE','SW']);
 const matchToleranceM=2;
 const maxParcelDistanceM=250;
 function address(value){
  const text=String(value||'').trim();
  const parsed=text.length>=3&&text.length<=160?P.parse(text):null;
  if(!parsed)return null;
  const street=parsed.street.slice();
  const direction=directions.has(street.at(-1))?street.pop():'';
  const type=street.pop();
  return streetTypes.has(type)&&street.length?{house:parsed.house,street,type,direction}:null;
 }
 function sameAddress(a,b){
  if(!a||!b||a.house!==b.house||a.type!==b.type||a.direction&&b.direction&&a.direction!==b.direction)return false;
  const first=a.street[0],last=a.street.at(-1);
  return a.street.join(' ')===b.street.join(' ')||
   (a.street.length===2&&b.street.length===3&&first===b.street[0]&&last===b.street[2]);
 }
 function rings(geometry){
  const polygons=geometry?.type==='MultiPolygon'?geometry.coordinates:geometry?.type==='Polygon'?[geometry.coordinates]:[];
  if(!Array.isArray(polygons))return [];
  const outer=polygons.map(polygon=>polygon?.[0]);
  let vertices=0;
  for(const ring of outer){
   if(!Array.isArray(ring)||ring.length<4||(vertices+=ring.length)>6000||!ring.every(C.valid))return [];
   if(!ring[0].every((value,i)=>value===ring.at(-1)[i]))return [];
  }
  return outer;
 }
 function nearParcel(geometry,point){
  const outer=rings(geometry);
  if(!outer.length)return false;
  if(P.contains(geometry,point))return true;
  return outer.some(ring=>ring.slice(1).some((b,i)=>C.project(point,ring[i],b).distance<=maxParcelDistanceM));
 }
 function linkedParcel(project,point){
  const matches=(project.parcels||[]).map(parcel=>parcel.geometry?.geometry||parcel.geometry)
   .filter(geometry=>rings(geometry).length&&P.contains(geometry,point));
  return matches.length===1?matches[0]:null;
 }
 function create(client=P.createClient({timeout:6000})){
  const pending=new WeakMap();
  async function find(project,point){
   const value=[project.location,project.name].find(value=>address(value));
   if(!value)return linkedParcel(project,point);
   const desired=address(value);
   const result=await client.search(value);
   if(result.limited)return null;
   const matches=result.rows.filter(row=>sameAddress(desired,address(row.title)));
   if(matches.length!==1)return matches.length===0&&!result.failures.length?linkedParcel(project,point):null;
   const parcel=await client.resolve(matches[0]);
   return nearParcel(parcel.feature.geometry,point)?parcel.feature.geometry:null;
  }
  return {
   forProject(project,point){
    if(!project||!C.valid(point))return Promise.resolve(null);
    const key=point.join(',');
    const saved=pending.get(project);
    if(saved?.key===key&&Date.now()-saved.at<60000)return saved.result;
    const result=find(project,point).catch(()=>null);
    pending.set(project,{key,at:Date.now(),result});
    return result;
   }
  };
 }
 function overlaps(a,b,c,d,pad){
  return [0,1].every(i=>Math.max(a[i],b[i])+pad>=Math.min(c[i],d[i])&&Math.max(c[i],d[i])+pad>=Math.min(a[i],b[i]));
 }
 function starts(graph,geometry){
  const exterior=rings(geometry),starts=[];
  if(!exterior.length)return starts;
  const boundaries=[];
  for(const ring of exterior){
   for(let i=1;i<ring.length;i++){
    const a=ring[i-1],b=ring[i],meters=C.distance(a,b);
    if(meters>=1)boundaries.push({a,b,meters});
   }
  }
  for(const edge of graph.edges){
   if(edge.tags.footway!=='sidewalk'||edge.tags.bridge==='yes'||edge.tags.tunnel==='yes'||
    Number(edge.tags.layer||0)!==0)continue;
   const a=graph.nodes.get(edge.a).point,b=graph.nodes.get(edge.b).point;
   let best=null;
   for(const boundary of boundaries){
    if(!overlaps(a,b,boundary.a,boundary.b,0.00003))continue;
    const from=C.project(boundary.a,a,b),to=C.project(boundary.b,a,b);
    const width=Math.abs(to.t-from.t)*edge.meters;
    if(width<Math.min(3,edge.meters*.6,boundary.meters*.6))continue;
    const t=(from.t+to.t)/2;
    const point=a.map((value,i)=>value+(b[i]-value)*t);
    const distance=C.project(point,boundary.a,boundary.b).distance;
    // Confirm an aligned sidewalk span, rather than a point where two lines merely meet.
    const reach=Math.min(Math.abs(to.t-from.t)/2,1/edge.meters);
    const neighbors=[t-reach,t+reach].map(at=>a.map((value,i)=>value+(b[i]-value)*at));
    if(distance>matchToleranceM||neighbors.some(p=>C.project(p,boundary.a,boundary.b).distance>matchToleranceM))continue;
    if(!best||distance<best.distance)best={point,t,distance};
   }
   if(best)starts.push({edge,hit:{point:best.point,t:best.t,distance:0}});
  }
  return starts;
 }
 return {create,starts};
});
