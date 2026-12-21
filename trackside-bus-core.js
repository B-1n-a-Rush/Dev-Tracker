/* Ongoing bus service is not a construction schedule. Full-resolution screening in WGS84 / UTM 16N. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./trackside-land-core.js'):root.TracksideLandCore,typeof module==='object'&&module.exports?require('./trackside-coordination-core.js'):root.TracksideCoordinationCore);if(typeof module==='object'&&module.exports)module.exports=api;else root.TracksideBusCore=api;})(typeof globalThis!=='undefined'?globalThis:this,function(D,C){
'use strict';
const label='Potential impact—review needed',statuses=C.statuses,day=86400000;
const norm=s=>String(s||'').toLowerCase().replace(/\broad\b/g,'rd').replace(/\bstreet\b/g,'st').replace(/\bhighway\b/g,'hwy').replace(/\bparkway\b/g,'pkwy').replace(/\bboulevard\b/g,'blvd').replace(/\bavenue\b/g,'ave').replace(/[^a-z0-9]/g,'');
function mode(route,reference,overrides={}){const override=overrides[route.line_id];if(override&&['local_bus','rapid_bus','rail','streetcar','unknown'].includes(override.mode)&&override.evidence?.trim())return{mode:override.mode,evidence:override.evidence,source_url:override.source_url||'',basis:'Staff mode confirmation'};const match=String(route.line_name).match(/^(\S+)\s+(.+)$/),candidate=reference?.routes?.find(r=>r.route_short_name===match?.[1]&&norm(r.route_long_name)===norm(match?.[2]));if(!candidate)return{mode:'unknown',evidence:'No exact route-code and normalized-name match in the saved MARTA GTFS mode reference.',basis:'Unresolved'};return{mode:candidate.route_type==='1'?'rail':candidate.route_type==='0'?'streetcar':candidate.route_type==='3'?(candidate.route_short_name==='A'?'rapid_bus':'local_bus'):'unknown',evidence:'GTFS route '+candidate.route_id+' · route_type '+candidate.route_type+' · checked '+reference.checked_at,source_url:reference.source_url,basis:'MARTA GTFS route code + name'};}
function routes(data,reference,overrides={}){return data.routes.map(r=>({...r,number:r.line_name.split(/\s+/)[0],...mode(r,reference,overrides)}));}
// WGS84 ellipsoid, EPSG:32616. Suitable for the Atlanta regional study extent.
function project(p){if(!Array.isArray(p)||!p.slice(0,2).every(Number.isFinite)||p[0]<-90||p[0]>-80||p[1]<30||p[1]>37)throw Error('Screening currently supports the Atlanta regional extent (90–80°W, 30–37°N).');const a=6378137,e2=.0066943799901413165,k=.9996,rad=Math.PI/180,lat=p[1]*rad,lng=p[0]*rad,lng0=-87*rad,ep=e2/(1-e2),n=a/Math.sqrt(1-e2*Math.sin(lat)**2),t=Math.tan(lat)**2,c=ep*Math.cos(lat)**2,A=Math.cos(lat)*(lng-lng0),M=a*((1-e2/4-3*e2**2/64-5*e2**3/256)*lat-(3*e2/8+3*e2**2/32+45*e2**3/1024)*Math.sin(2*lat)+(15*e2**2/256+45*e2**3/1024)*Math.sin(4*lat)-35*e2**3/3072*Math.sin(6*lat));return[500000+k*n*(A+(1-t+c)*A**3/6+(5-18*t+t*t+72*c-58*ep)*A**5/120),k*(M+n*Math.tan(lat)*(A*A/2+(5-t+9*c+4*c*c)*A**4/24+(61-58*t+t*t+600*c-330*ep)*A**6/720))];}
function parts(g){if(!g)return[];if(g.type==='GeometryCollection')return(g.geometries||[]).flatMap(parts);if(g.type==='Point')return[[g.coordinates]];if(g.type==='MultiPoint')return g.coordinates.map(p=>[p]);if(g.type==='LineString')return[g.coordinates];if(['MultiLineString','Polygon'].includes(g.type))return g.coordinates;if(g.type==='MultiPolygon')return g.coordinates.flat();return[];}
function ring(p,r){let inside=false;for(let i=0,j=r.length-1;i<r.length;j=i++)if((r[i][1]>p[1])!==(r[j][1]>p[1])&&p[0]<(r[j][0]-r[i][0])*(p[1]-r[i][1])/(r[j][1]-r[i][1])+r[i][0])inside=!inside;return inside;}
function contains(g,p){if(g.type==='GeometryCollection')return g.geometries.some(x=>contains(x,p));const polygons=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];return polygons.some(poly=>ring(p,poly[0])&&!poly.slice(1).some(r=>ring(p,r)));}
function projectedGeometry(g){if(!g) return null;if(g.type==='GeometryCollection')return{type:g.type,geometries:g.geometries.map(projectedGeometry)};function walk(c){return typeof c[0]==='number'?project(c):c.map(walk);}return{type:g.type,coordinates:walk(g.coordinates)};}
function bbox(g){const points=parts(g).flat();return points.reduce((b,p)=>[Math.min(b[0],p[0]),Math.min(b[1],p[1]),Math.max(b[2],p[0]),Math.max(b[3],p[1])],[Infinity,Infinity,-Infinity,-Infinity]);}
function nearest(p,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],den=dx*dx+dy*dy,t=den?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/den)):0;const q=[a[0]+t*dx,a[1]+t*dy];return{distance:Math.hypot(p[0]-q[0],p[1]-q[1]),t,q};}
function segmentDistance(a,b,c,d){const dx=b[0]-a[0],dy=b[1]-a[1],ex=d[0]-c[0],ey=d[1]-c[1],den=dx*ey-dy*ex;if(Math.abs(den)>1e-14){const t=((c[0]-a[0])*ey-(c[1]-a[1])*ex)/den,u=((c[0]-a[0])*dy-(c[1]-a[1])*dx)/den;if(t>=0&&t<=1&&u>=0&&u<=1)return{distance:0,t};}const candidates=[{...nearest(a,c,d),t:0},{...nearest(b,c,d),t:1},nearest(c,a,b),nearest(d,a,b)];return candidates.reduce((a,b)=>a.distance<b.distance?a:b);}
function geometrySegments(g){return parts(g).flatMap(line=>line.length===1?[[line[0],line[0]]]:line.slice(1).map((p,i)=>[line[i],p]));}
function nearSegment(a,b,g,segments){if(contains(g,a))return{distance:0,t:0};if(contains(g,b))return{distance:0,t:1};let min={distance:Infinity,t:0};for(const[c,d]of segments){const v=segmentDistance(a,b,c,d);if(v.distance<min.distance)min=v;if(!min.distance)break;}return min;}
function projectedDistance(ga,gb){const sb=geometrySegments(gb);let min=Infinity;for(const[u,v]of geometrySegments(ga)){min=Math.min(min,nearSegment(u,v,gb,sb).distance);if(!min)return 0;}if(parts(gb).some(x=>contains(ga,x[0])))return 0;return min;}
function distance(a,b){return projectedDistance(projectedGeometry(a),projectedGeometry(b));}
const workGeometryCache=new WeakMap(),workOverlapCache=new WeakMap();
function workGeometry(geometry){
  if(!workGeometryCache.has(geometry)){
    const projected=projectedGeometry(geometry);
    workGeometryCache.set(geometry,{projected,bounds:bbox(projected)});
  }
  return workGeometryCache.get(geometry);
}
function workAreasOverlap(a,b){
  if(!a||!b)return false;
  let hits=workOverlapCache.get(a);
  if(hits?.has(b))return hits.get(b);
  const reverse=workOverlapCache.get(b);
  if(reverse?.has(a))return reverse.get(a);
  if(!hits){hits=new WeakMap();workOverlapCache.set(a,hits);}
  const first=workGeometry(a),second=workGeometry(b);
  const [left,bottom,right,top]=first.bounds;
  const [otherLeft,otherBottom,otherRight,otherTop]=second.bounds;
  const envelopesIntersect=left<=otherRight&&otherLeft<=right&&bottom<=otherTop&&otherBottom<=top;
  const overlap=envelopesIntersect&&projectedDistance(first.projected,second.projected)===0;
  hits.set(b,overlap);
  return overlap;
}
function sharedWorkArea(projects){
  for(let i=0;i<projects.length;i++){
    if(projects[i].point_fallback)continue;
    for(let j=i+1;j<projects.length;j++){
      if(!projects[j].point_fallback&&workAreasOverlap(projects[i].geometry,projects[j].geometry))return true;
    }
  }
  return false;
}
class Grid{constructor(size=500){this.size=size;this.cells=new Map();this.all=[];}put(item,b){this.all.push(item);const[x,y,X,Y]=b.map(v=>Math.floor(v/this.size));if((X-x+1)*(Y-y+1)>10000){this.overflow??=[];this.overflow.push(item);return;}for(let i=x;i<=X;i++)for(let j=y;j<=Y;j++){const k=i+','+j;if(!this.cells.has(k))this.cells.set(k,[]);this.cells.get(k).push(item);}}query(b,r){const[x,y,X,Y]=[b[0]-r,b[1]-r,b[2]+r,b[3]+r].map(v=>Math.floor(v/this.size));if((X-x+1)*(Y-y+1)>10000)return this.all;const out=new Set(this.overflow||[]);for(let i=x;i<=X;i++)for(let j=y;j<=Y;j++)for(const v of this.cells.get(i+','+j)||[])out.add(v);return[...out];}}
function buildIndex(data,reference,overrides={}){const list=routes(data,reference,overrides),bus=new Set(list.filter(r=>r.mode==='local_bus').map(r=>r.line_id)),directions=new Map(data.directions.filter(d=>bus.has(d.line_id)).map(d=>[d.dir_id,d])),segments=new Grid(),stops=new Grid(),stopMap=new Map(data.stops.map(s=>[s.stop_id,s])),stopDirs=new Map();for(const rel of data.relationships){if(!directions.has(rel.dir_id))continue;if(!stopDirs.has(rel.stop_id))stopDirs.set(rel.stop_id,new Set());stopDirs.get(rel.stop_id).add(rel.dir_id);}for(const d of directions.values())for(const[lineIndex,line]of d.geometry.coordinates.entries())for(let i=1;i<line.length;i++){const a=project(line[i-1]),b=project(line[i]),item={dir_id:d.dir_id,line_id:d.line_id,a,b,coordinates:[line[i-1],line[i]],segment_id:lineIndex+':'+(i-1)};segments.put(item,[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])]);}for(const[stop_id,dirs]of stopDirs){const s=stopMap.get(stop_id),p=project(s.geometry.coordinates);stops.put({stop_id,p,dirs:[...dirs]},[p[0],p[1],p[0],p[1]]);}return{data,routes:list,directions,segments,stops,stopMap};}
function location(row){const geometry=row.workLimitsGeometry||row.footprintGeometry||row.geometry,point=/Point$/.test(geometry?.type||''),planning=!(row.workLimitsGeometry||row.footprintGeometry)&&(row.source?.kind==='arc'||/planning area|representative/i.test(row.geometryBasis||''));return{geometry,confidence:point?'low':planning?'medium':(row.workLimitsGeometry||row.footprintGeometry)&&/Polygon/.test(geometry?.type||'')?'high':'medium',basis:row.reviewedActivity?'Reviewed work limits':row.workLimitsGeometry||row.footprintGeometry?'Published work limits / footprint':row.geometryBasis||(/Polygon/.test(geometry?.type||'')?'Published polygon; work limits require review':point?'Representative point; extent unknown':'Published project corridor'),pointFallback:point};}
function phases(row){
 const specific=Array.isArray(row.constructionPhases)&&row.constructionPhases.length?row.constructionPhases:null,given=specific||(Array.isArray(row.phases)&&row.phases.length?row.phases:null),constructionScope=!!specific||/construction/i.test(row.scheduleType||'')&&!/project start|not provided|not published|unknown/i.test(row.scheduleType||'');
 const {start,finish}=D.constructionDates(row);
 if(row.permit){
  const w=C.constructionWindow(start,finish);
  return [{id:'permit',name:row.source?.kind==='traffic-permit'?'Traffic control permit':'Permitted utility work',start,finish,first:w.start?.first??null,last:w.finish?.last??null,
    kind:w.kind,timing_scope:'permit',certainty:'permitted',scheduleType:row.scheduleType}];
 }
 const knownSource=['atlanta','clayton','fulton','splost','watershed','gdot'].includes(row.source?.kind);
 const hasDates=!!(D.dateRange(start)||D.dateRange(finish));
 const hasConstructionTiming=row.source?.kind==='gdot'?hasDates:constructionScope||(knownSource&&hasDates);
 const list=given||[{name:hasConstructionTiming?'Published construction window':'Published project schedule (construction timing unknown)',start,finish,date_certainty:row.date_certainty||(/actual/i.test(row.scheduleType||'')?'confirmed':'estimated')}];
 return list.map((p,i)=>{const start=p.construction_start??p.start??null,finish=p.construction_finish??p.finish??null,w=C.constructionWindow(start,finish),scope=specific||p.construction_start!==undefined||given&&!/design|planning|acquisition/i.test(p.phase||p.name||'')?'construction':hasConstructionTiming?'construction':'project-context';return{id:String(p.id??i),name:p.name||p.phase||'Construction phase',start,finish,first:w.start?.first??null,last:w.finish?.last??null,kind:w.kind,timing_scope:scope,certainty:p.date_certainty==='confirmed'&&!w.approximate&&scope==='construction'?'confirmed':'estimated',scheduleType:p.scheduleType||row.scheduleType||'Construction dates; verify with source'};});
}
function stable(value){if(Array.isArray(value))return'['+value.map(stable).join(',')+']';if(value&&typeof value==='object')return'{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+stable(value[k])).join(',')+'}';return JSON.stringify(value);}
function fingerprint(value){let a=0x811c9dc5,b=0x9e3779b9;for(const c of stable(value)){a=Math.imul(a^c.charCodeAt(0),0x01000193);b=Math.imul(b^c.charCodeAt(0),0x85ebca6b);}return(a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0');}
function screen(index,rows,options={}){const threshold=Number(options.distanceMeters??76.2);if(!Number.isFinite(threshold)||threshold<0||threshold>1609.344)throw Error('Screening distance must be between 0 and 1 mile.');const findings=[],coverage={unmapped:0,invalidGeometry:0,excluded:0};const selectedDirs=new Set([...index.directions.values()].filter(d=>(!options.route||d.line_id===options.route)&&(!options.direction||d.dir_name===options.direction)&&(!options.pattern||d.pattern===options.pattern)).map(d=>d.dir_id));const seen=new Set();for(const row of rows){if(seen.has(row.id))continue;seen.add(row.id);if(row.studyOnly||(row.complete&&!options.includeCompleted)||(row.longRange&&!options.includeLongRange)||D.isImportedRapidTransit(row)||row.possibleMatches?.length&&!options.includeDuplicates){coverage.excluded++;continue;}const loc=location(row);if(!loc.geometry){coverage.unmapped++;continue;}let g;try{g=projectedGeometry(loc.geometry);}catch{coverage.invalidGeometry++;continue;}const box=bbox(g),gs=geometrySegments(g),byRoute=new Map();const entry=dir=>{const d=index.directions.get(dir);if(!byRoute.has(d.line_id))byRoute.set(d.line_id,new Map());const m=byRoute.get(d.line_id);if(!m.has(dir))m.set(dir,{dir_id:dir,dir_name:d.dir_name,pattern:d.pattern,distance_m:Infinity,segments:[],stops:[]});return m.get(dir);};
for(const s of index.segments.query(box,threshold)){if(!selectedDirs.has(s.dir_id))continue;const near=nearSegment(s.a,s.b,g,gs);if(near.distance>threshold)continue;const e=entry(s.dir_id);e.distance_m=Math.min(e.distance_m,near.distance);e.segments.push({segment_id:s.segment_id,coordinates:s.coordinates,distance_m:near.distance,anchor:s.coordinates[0].map((n,i)=>n+(s.coordinates[1][i]-n)*near.t)});}
for(const s of index.stops.query(box,threshold)){const active=s.dirs.filter(d=>selectedDirs.has(d));if(!active.length)continue;const n=nearSegment(s.p,s.p,g,gs);if(n.distance>threshold)continue;for(const dir of active){const e=entry(dir);e.distance_m=Math.min(e.distance_m,n.distance);e.stops.push({stop_id:s.stop_id,distance_m:n.distance});}}
for(const[line_id,dirs]of byRoute){const alignments=[...dirs.values()].sort((a,b)=>a.dir_id.localeCompare(b.dir_id)),windows=phases(row),stop_ids=[...new Set(alignments.flatMap(d=>d.stops.map(s=>s.stop_id)))].sort(),nearest=alignments.flatMap(d=>d.segments).sort((a,b)=>a.distance_m-b.distance_m)[0],stop=index.stopMap.get(stop_ids[0]);const match={network_key:index.data.network_key,line_id,project_id:row.id,project_name:row.name,...(row.permit?{permit:row.permit,permitDetails:row.description}:{}),...(row.gdotSchedule?{gdotSchedule:row.gdotSchedule,fundingSource:row.fundingSource}:{}),agency:row.agency||'Agency not published',jurisdiction:row.jurisdiction||'Not published',jurisdictions:row.jurisdictions||[row.jurisdiction].filter(Boolean),category:row.category,source_status:row.sourceStatus||'',source_url:row.projectUrl||row.source?.viewer||row.source?.url||'',geometry:loc.geometry,geometry_confidence:loc.confidence,geometry_basis:loc.basis,point_fallback:loc.pointFallback,distance_m:Math.min(...alignments.map(d=>d.distance_m)),screening_distance_m:threshold,reason:alignments.some(d=>d.segments.length)?'Alignment intersects or is within the screening distance of the published project location':'Related stop is within the screening distance; alignment proximity needs review',alignments,stop_ids,windows,anchor:nearest?.anchor||stop?.geometry.coordinates||null,label,warnings:['Proximity does not establish a closure, detour, delay or interruption. Crossings, bridges and work limits require review.','Service calendars and operating hours were not supplied; no 24-hour operation is assumed.']};if(loc.pointFallback)match.warnings.push('Low-confidence point location: work limits and affected route length are unknown.');if(row.possibleMatches?.length)match.warnings.push('Possible duplicate infrastructure scope included.');match.match_fingerprint=fingerprint({geometry:loc.geometry,windows,...(row.permit?{permit:row.permit}:{}),threshold,alignments:alignments.map(d=>({dir_id:d.dir_id,dir_name:d.dir_name,pattern:d.pattern,segments:d.segments.map(s=>s.coordinates),stops:d.stops})),agency:match.agency,jurisdictions:match.jurisdictions});findings.push(match);}}
findings.sort((a,b)=>a.line_id.localeCompare(b.line_id)||a.project_name.localeCompare(b.project_name));return{findings,coverage};}
function dateMatches(f,start,finish){const a=D.dateRange(start),b=D.dateRange(finish);if(start&&!a||finish&&!b||a&&b&&a.first>b.last)throw Error('Check the date range.');return f.windows.some(w=>w.timing_scope==='project-context'||w.kind==='invalid'||(!b||w.first===null||w.first<=b.last)&&(!a||w.last===null||w.last>=a.first));}
function reviewState(f,review){const changed=!!review&&review.reviewed_match_fingerprint!==f.match_fingerprint;return{status:review?.status||'unreviewed',decision:changed?'potential':review?.bus_decision||'potential',needsRecheck:changed};}
function filter(findings,opts={},reviews=new Map()){return findings.filter(f=>(!opts.route||f.line_id===opts.route)&&(!opts.jurisdiction||f.jurisdictions.includes(opts.jurisdiction))&&(!opts.agency||f.agency===opts.agency)&&(!opts.category||f.category===opts.category)&&dateMatches(f,opts.start,opts.finish)&&(!opts.status||reviewState(f,reviews.get(f.project_id+'|'+f.line_id)).status===opts.status)&&(!opts.decision||reviewState(f,reviews.get(f.project_id+'|'+f.line_id)).decision===opts.decision));}
function simultaneous(findings,{start='',finish=''}={}){const result=[],byRoute=new Map(),rangeStart=D.dateRange(start)?.first??-Infinity,rangeEnd=D.dateRange(finish)?.last??Infinity;for(const f of findings){if(!byRoute.has(f.line_id))byRoute.set(f.line_id,[]);byRoute.get(f.line_id).push(f);}for(const[line_id,items]of byRoute){const events=new Map();const put=(at,item,delta)=>{if(!events.has(at))events.set(at,[]);events.get(at).push({item,delta});};for(const f of items)for(const w of f.windows){if(w.kind!=='complete'||w.timing_scope==='project-context')continue;const a=Math.max(w.first,rangeStart),b=Math.min(w.last,rangeEnd);if(a>b)continue;const item={f,w,key:f.project_id+'|'+w.id};put(a,item,1);put(b+1,item,-1);}const times=[...events.keys()].sort((a,b)=>a-b),active=new Map();for(let i=0;i<times.length-1;i++){const t=times[i];for(const e of events.get(t)){if(e.delta===1)active.set(e.item.key,e.item);else active.delete(e.item.key);}const projects=[...new Map([...active.values()].map(x=>[x.f.project_id,x.f])).values()].sort((a,b)=>a.project_id.localeCompare(b.project_id));if(projects.length<2)continue;const physical=sharedWorkArea(projects)?'Some published project geometries overlap in the same area':'Different route sections / physical overlap not established';const v={line_id,first:t,last:times[i+1]-1,project_ids:projects.map(p=>p.project_id),certainty:projects.some(p=>p.permit)?'includes permit windows':[...active.values()].every(x=>x.w.certainty==='confirmed')?'confirmed dates':'estimated / uncertain dates',physical};const prev=result.at(-1);if(prev&&prev.line_id===line_id&&prev.last+1===v.first&&stable(prev.project_ids)===stable(v.project_ids)&&prev.certainty===v.certainty)prev.last=v.last;else result.push(v);}}return result;}
function routeKey(networkKey,lineId){return'bus:'+networkKey+':'+lineId;}
// Screen once for the whole review inbox. Reuse the local impact tool's
// projection and segment test without creating full route analysis records.
function reviewContext({data,reference,overrides,projects,sites=[],corridors=[]}){
 const threshold=76.2; // Same 250 feet as the two construction tools.
 const index=data?buildIndex(data,reference,overrides||{}):null;
 const names=new Map(index?.routes.map(r=>[r.line_id,r.line_name]));
 const extra=new Grid();
 for(const site of sites)for(const coord of site.points){
  const p=project(coord);
  extra.put({a:p,b:p,site},[...p,...p]);
 }
 for(const corridor of corridors)for(const [a,b] of geometrySegments(projectedGeometry(corridor.geometry))){
  extra.put({a,b,corridor},[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])]);
 }
 const byDistance=list=>[...list.values()].sort((a,b)=>a.distance-b.distance||a.name.localeCompare(b.name,'en',{numeric:true}));
 const nearest=(items,id,name,distance)=>{
  if(!items.has(id)||items.get(id).distance>distance)items.set(id,{id,name:String(name||id),distance});
 };
 return projects.map(({id,geometry})=>{
  if(!geometry)return {id,unmapped:true};
  try{
   const g=projectedGeometry(geometry),box=bbox(g),segments=geometrySegments(g);
   if(!segments.length||!box.every(Number.isFinite))return {id,unmapped:true};
   const routes=new Map(),stops=new Map(),sr2t=new Map(),capital=new Map();
   const measure=(a,b)=>nearSegment(a,b,g,segments).distance;
   if(index){
    for(const s of index.segments.query(box,threshold)){
     const d=measure(s.a,s.b);
     if(d<=threshold)nearest(routes,s.line_id,names.get(s.line_id),d);
    }
    for(const s of index.stops.query(box,threshold)){
     const d=measure(s.p,s.p);
     if(d>threshold)continue;
     const stop=index.stopMap.get(s.stop_id);
     nearest(stops,s.stop_id,stop.stop_name||stop.properties?.stop_name,d);
     for(const dir of s.dirs){
      const line=index.directions.get(dir).line_id;
      nearest(routes,line,names.get(line),d);
     }
    }
   }
   for(const {a,b,site,corridor} of extra.query(box,threshold)){
    const d=measure(a,b);
    if(d<=threshold){
     const feature=site||corridor;
     nearest(site?sr2t:capital,feature.id,feature.name,d);
    }
   }
   return {id,routes:byDistance(routes),stops:byDistance(stops),sr2t:byDistance(sr2t),capital:byDistance(capital)};
  }catch{return {id,unmapped:true};}
 });
}
return{reviewContext,label,statuses,mode,routes,project,parts,bbox,distance,buildIndex,location,phases,screen,fingerprint,filter,dateMatches,reviewState,simultaneous,routeKey};
});
