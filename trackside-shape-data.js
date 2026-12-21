/* Export adapters: explicit public-profile fields; never staff notes, auth or file paths. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./trackside-land-core.js'):root.TracksideLandCore);if(typeof module==='object'&&module.exports)module.exports=api;else root.TracksideShapeData=api;})(typeof self!=='undefined'?self:globalThis,land=>{
'use strict';
const text=v=>String(v??''),feature=(geometry,properties)=>({type:'Feature',geometry,properties});
const point=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90?{type:'Point',coordinates:[...p]}:null;
function projectProps(p){return{id:p.id,name:p.name,status:p.status,project_type:p.projectType,subtypes:p.subtypes,dri:text(p.dri),area:p.area,location:p.location,program:p.program,delivery:p.delivery,residential_units:p.residentialUnits,hotel_rooms:p.hotelUnits,retail_sqft:p.retailSpaceSqFt,commercial_sqft:p.commercialSpaceSqFt,medical_sqft:p.medicalSpaceSqFt,recorded_transit:p.transit,investment:p.investment,description:p.sourceCopy||'',source_url:p.sourceUrl,source_status:p.sourceStatus,last_verified:p.lastVerifiedAt,updated_at:p.updatedAt,color:p.color,events:p.events};}
function projects(rows){return{id:'development_projects',title:'Development projects',geometryType:'Point',scope:'All published tracker records, independent of map filters. Representative project pins, not building footprints.',source:'Metro Atlanta Transit & Development Tracker published projects',features:rows.map(p=>feature(p.lat===0&&p.lng===0?null:point([p.lng,p.lat]),projectProps(p)))};}
function sr2t(sites,network={},includeDrafts=false){const selected=sites.filter(s=>!s.removed_at&&(s.is_published||includeDrafts)),features=[],siteRows=[];
for(const s of selected){const p=s.profile||{},improvements=(p.improvements||[]).map(i=>({type:text(i.type),state:text(i.state),details:text(i.details)})),common={site_id:text(s.site_id),site_name:p.name,status:p.status,phase:p.phase,jurisdiction:p.jurisdiction,location:p.location,improvements,construction_start:p.start_date,construction_finish:p.finish_date,date_certainty:p.date_certainty,verified_date:p.verified_date,source_url:p.source_url,source_title:p.source_title,public_notes:p.public_notes,is_published:!!s.is_published,version:s.version,updated_at:s.updated_at};siteRows.push({...common,stop_numbers:(p.stops||[]).map(t=>text(t.number)).join('; ')});
const stops=p.stops?.length?p.stops:[null],seen=new Set();for(const t of stops){const key=JSON.stringify([t?.stop_id,t?.number]);if(seen.has(key))continue;seen.add(key);const current=!!t&&t.match_status==='matched'&&!!network.fingerprint&&t.network_fingerprint===network.fingerprint,geom=current?point(t.coordinates):null;const state=!t?'No stop linked':t.match_status!=='matched'?'Link needs review':!current?'Stale network link':!geom?'Invalid coordinates':'Current linked stop';
features.push(feature(geom,{...common,stop_number:text(t?.number),stop_id:text(t?.stop_id),stop_name:text(t?.stop_name),link_status:t?.match_status||'unmatched',location_basis:state,network_key:text(t?.network_key),network_fingerprint:text(t?.network_fingerprint),network_verification:current?network.verification_status||'Unknown':'Unknown',network_effective_date:current?network.effective_date||'':''}));}}
return{id:'sr2t_stops',title:'Safe Routes to Transit sites / linked stops',geometryType:'Point',features,scope:'All active '+(includeDrafts?'accessible sites, including staff drafts':'published sites')+'. One record per site/stop link. Sites without a current valid link have Null Shape records. Shared site_id groups multi-stop sites. Removed sites excluded.',source:'Metro Atlanta Transit & Development Tracker SR2T inventory; active stop-reference network '+(network.fingerprint||'unavailable'),metadata:{network_verification:network.verification_status||'Unknown',network_effective_date:network.effective_date||'',drafts_included:includeDrafts},tables:[{name:'sites.csv',keys:Object.keys(siteRows[0]||{site_id:'',site_name:'',stop_numbers:''}),rows:siteRows}]};}
function localBus(network,routeModes){const local=new Set(routeModes.filter(r=>r.mode==='local_bus').map(r=>r.line_id)),routes=new Map(network.data.routes.filter(r=>local.has(r.line_id)).map(r=>[r.line_id,r])),dirs=network.data.directions.filter(d=>local.has(d.line_id)),byDir=new Map(dirs.map(d=>[d.dir_id,d])),rels=network.data.relationships.filter(r=>byDir.has(r.dir_id)),stopIds=new Set(rels.map(r=>r.stop_id)),meta={network_key:network.network_key,network_fingerprint:network.fingerprint,map_name:network.map_name,verification:network.verification_status,effective_date:network.effective_date||'',source_filename:network.source_filename,imported_at:network.imported_at},scope='Active imported local-bus network; direction/pattern geometry and IDs retained. The manifest records the version and verification status. Service calendars are unavailable.';
const relationships=rels.map(r=>({...r,line_id:byDir.get(r.dir_id).line_id})),table={name:'direction_stops.csv',keys:[...new Set(relationships.flatMap(Object.keys))],rows:relationships};
return[
{id:'local_bus_routes',title:'Local bus route alignments',geometryType:'LineString',scope,metadata:meta,source:network.source_filename,features:dirs.map(d=>{const r=routes.get(d.line_id);return feature(d.geometry,{...r.properties,...d.properties,line_id:r.line_id,line_name:r.line_name,line_color:r.line_color,dir_id:d.dir_id,dir_name:d.dir_name||d.properties?.dir_name,pattern:d.pattern||d.properties?.pattern,...meta});}),tables:[{name:'routes.csv',keys:['line_id','line_name','line_color','source_attributes'],rows:[...routes.values()].map(r=>({line_id:r.line_id,line_name:r.line_name,line_color:r.line_color,source_attributes:r.properties}))},table]},
{id:'local_bus_stops',title:'Local bus stops',geometryType:'Point',scope:'All stops related by ID to active imported local-bus directions; not the viewport/zoom subset. '+scope,metadata:meta,source:network.source_filename,features:network.data.stops.filter(s=>stopIds.has(s.stop_id)).map(s=>feature(s.geometry,{...s.properties,stop_id:s.stop_id,stop_name:s.stop_name,...meta})),tables:[table]}
];}
function gdotProps(row){
 const r=row.gdotReference||row, g=r.gdotSchedule;
 if(!g&&r.source?.kind!=='gdot')return {};
 return {gdot_funding:r.fundingSource||'Not provided',gdot_source:'GDOT GeoPI',
   notice_to_proceed:g?.notice,scheduled_completion:g?.scheduled,work_completion:g?.completed,
   progress_pct:g?.percent,construction_program_years:g?.years.join(', '),schedule_checked:g?.checkedAt,
   schedule_retained:g?.retained||false,schedule_conflict:g?.conflict||false};
}
function constructionFields(row){
 const work=land.constructionDates(row),project=land.projectDates(row);
 return {construction_start:work.start,construction_finish:work.finish,project_start:project.start,project_finish:project.finish};
}
function infrastructure(rows,results,loadedAt,includeCandidates=false){return{id:'public_infrastructure',title:'Public infrastructure',geometryType:'Point',scope:'All currently loaded and reconciled public infrastructure records, independent of map filters. This is not an exhaustive jurisdiction inventory. Unlocated records retain Null Shapes. Duplicate ART/BRT/LRT alignments excluded by the existing reconciliation are not reintroduced.',source:'Local agencies, GDOT GeoPI and ARC MTP/TIP',metadata:{retrieved_at:loadedAt||'',sources:results.map(r=>({name:r.source?.name,url:r.source?.url,ok:r.ok,cached:!!r.cached,retrieved_at:r.lastSuccess||'',count:r.count,truncated:!!r.truncated,source_updated:r.sourceUpdated||''}))},features:rows.filter(r=>includeCandidates||!((r.gdotId||r.source?.kind==='gdot')&&r.possibleMatches?.length)).map(r=>feature(r.geometry||null,{...r.raw,...gdotProps(r),id:r.id,name:r.name,agency:r.agency,jurisdiction:r.jurisdiction,municipality:r.municipality,category:r.category,source_status:r.sourceStatus,...(r.source?.kind==='discovered'?{work_limits:r.limits,date_certainty:r.date_certainty}:{}),...(r.permit?{permit_no:r.sourceId,permit_start:r.start,permit_end:r.finish}:constructionFields(r)),manual_start_certainty:r.manualSchedule?.start_certainty,manual_finish_certainty:r.manualSchedule?.finish_certainty,construction_date_source:r.manualSchedule?.source_url,agency_start:r.agencySchedule?r.agencySchedule.start:r.start,agency_finish:r.agencySchedule?r.agencySchedule.finish:r.finish,schedule_type:r.scheduleType,geometry_basis:r.geometryBasis,location_note:r.locationNote,source_url:r.projectUrl||r.source?.viewer||r.source?.url,source_layer:r.source?.url,source_updated:r.updated,geometry_updated:r.geometryUpdated,possible_duplicate:!!r.possibleMatches?.length,gdot_pi:r.identifiers?.gdotPis?.join(', '),gdot_url:r.gdotReference?.projectUrl||(r.source?.kind==='gdot'?r.projectUrl:undefined),arc_references:r.arcReferences?.map(a=>({id:a.sourceId,status:a.sourceStatus,url:a.projectUrl||a.source?.url}))}))};}
function circle(center,radius,vertices=128){const R=6371008.8,toRad=d=>d*Math.PI/180,toDeg=d=>d*180/Math.PI,a=toRad(center[0]),o=toRad(center[1]),d=radius/R,ring=[];if(!point([center[1],center[0]])||!Number.isFinite(radius)||radius<=0)throw Error('Invalid buffer');for(let i=0;i<vertices;i++){const b=i/vertices*2*Math.PI,lat=Math.asin(Math.sin(a)*Math.cos(d)+Math.cos(a)*Math.sin(d)*Math.cos(b)),lng=o+Math.atan2(Math.sin(b)*Math.sin(d)*Math.cos(a),Math.cos(d)-Math.sin(a)*Math.sin(lat));ring.push([toDeg(lng),toDeg(lat)]);}ring.push([...ring[0]]);return{type:'Polygon',coordinates:[ring]};}
function mapView(layers,bounds,prepareIntersector,accept=()=>true){
 const [west,south,east,north]=bounds;
 if(!bounds.every(Number.isFinite)||west>=east||south>=north)throw Error('The map extent is unavailable.');
 const geometry={type:'Polygon',coordinates:[[[west,south],[east,south],[east,north],[west,north],[west,south]]]};
 const intersects=prepareIntersector({bounds,geometry});
 function within(g){
  if(!g)return false;
  if(g.type==='GeometryCollection')return g.geometries.some(within);
  if(g.type==='Point'){
   const [x,y]=g.coordinates;
   return x>=west&&x<=east&&y>=south&&y<=north;
  }
  return intersects(g);
 }
 return layers.map(({tables,...layer})=>({...layer,scope:'Current map view. Enabled layers and active filters. Intersecting features kept whole; unmapped records and supplementary tables excluded.',
  metadata:{...layer.metadata,export_scope:'map_view',bounds,geometry_policy:'whole_intersections'},
  features:layer.features.filter(f=>accept(layer.id,f.properties)&&within(f.geometry))}));
}
function activityFeatures(rows){
 return rows.flatMap(row=>(row.activities||[]).filter(a=>a.validThrough&&!row.localDiscovery).map(a=>feature(a.geometry,{
  id:a.id,project_id:row.id,name:row.name,work_limits:a.limits,status:a.status,work_start:a.start,work_end:a.finish,
  valid_to:a.validThrough,source_url:a.url,source_date:a.published
 })));
}
return{point,feature,projects,projectProps,sr2t,localBus,infrastructure,activityFeatures,gdotProps,circle,mapView};
});
