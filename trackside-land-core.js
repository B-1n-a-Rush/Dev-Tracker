/* Public GIS normalization and screening. No project-record writes. */
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TracksideLandCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';
  const DAY = 86400000;
  function text(v) {
    if (v === null || v === undefined) return '';
    const s = String(v).trim();
    return /^(null|undefined|n\/a|<null>|-)$/i.test(s) ? '' : s;
  }
  function pick(p, names) { for (const n of names) if (text(p[n])) return p[n]; return null; }
  function numeric(v) { if (!text(v)) return null; const n = Number(String(v).replace(/[$,\s]/g, '')); return Number.isFinite(n) ? n : null; }
  function http(v) { try { const u = new URL(text(v)); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; } }
  function parcel(feature, source) {
    const p = feature.properties || feature.attributes || {};
    const row = {
      id: text(pick(p, ['PARCELID','ParcelID','LOWPARCELID','PARCEL_ID'])),
      address: text(pick(p, ['SITEADDRESS','SITEADDRES','Address'])), jurisdiction: source.name,
      owner: [pick(p,['OWNERNME1','OWNERNME','Owner']),p.OWNERNME2].map(text).filter(Boolean).join(' / '),
      mailing: text(pick(p,['PSTLADDRESS','PSTLADDRES','OwnerAddr1'])),
      acres: numeric(pick(p,['LandAcres','ACERAGE','ACREAGE','GIS_ACRES'])),
      landUse: text(pick(p,['LANDUSED','CLASSDSCRP','LANDUSE','LUCode'])),
      zoning: text(pick(p,['ZONING','ZONE'])),
      assessed: numeric(pick(p,['CNTASSDVAL','ASSESSVAL','TotAssess'])),
      appraised: numeric(pick(p,['APPRVAL','TotAppr'])),
      taxYear: text(p.TaxYear), buildingArea: numeric(pick(p,['SQRFT','BLDGS1SQFT'])),
      yearBuilt: text(p.YEARBUILT), existingUnits: numeric(pick(p,['LivUnits','APARTMENTS'])),
      saleDate: text(p.SALEDATE), salePrice: numeric(p.SALEPRICE),
      propertyCard: http(p.PROPCARD), taxCard: http(p.TAXCARD),
      geometry: feature.geometry, raw: p, source
    };
    if (!row.id) row.id = 'Record ' + (pick(p,['OBJECTID','ObjectId','OBJECTID_1']) || 'unknown');
    return row;
  }
  function geometryKey(g) { return JSON.stringify(g,(_,v)=>typeof v==='number'?Math.round(v*1e6)/1e6:v); }
  function groupParcels(features) {
    const groups = new Map();
    for (const f of features) { if (!f.geometry) continue; const k=geometryKey(f.geometry); if (!groups.has(k)) groups.set(k,[]); groups.get(k).push(f); }
    return [...groups.values()];
  }
  // UTC date arithmetic preserves year and month precision. Ambiguous dates stay unknown.
  function dateRange(value) {
    const raw=text(value); if (!raw || /^(tbd|tba|unknown|not set|pending|0)$/i.test(raw)) return null;
    let first,last,precision='day';
    if (/^\d{4}$/.test(raw)) {
      const y=Number(raw); if(y<1900||y>2200)return null;
      first=Date.UTC(y,0,1);last=Date.UTC(y,11,31);precision='year';
    } else if (/^\d{4}-\d{2}$/.test(raw)) {
      const [y,m]=raw.split('-').map(Number);if(m<1||m>12)return null;
      first=Date.UTC(y,m-1,1);last=Date.UTC(y,m,0);precision='month';
    } else if (/^[A-Za-z]+[,.]?\s+\d{4}$/.test(raw)) {
      const d=new Date(raw.replace(/[,.]/,'')+' 1 UTC');if(!Number.isFinite(d.getTime()))return null;
      first=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1);last=Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0);precision='month';
    } else {
      let time;
      if(typeof value==='number'||/^\d{12,13}$/.test(raw))time=Number(value);
      else if(/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        time=Date.parse(raw+'T00:00:00Z');if(!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==raw)return null;
      } else if(/^\d{1,2}\/\d{2}\/\d{4}$/.test(raw)&&Number(raw.split('/')[1])>12) {
        const [m,d,y]=raw.split('/');return dateRange(y+'-'+m.padStart(2,'0')+'-'+d);
      } else if(/^\d{1,2}-[A-Za-z]{3}-\d{4}$/.test(raw))time=Date.parse(raw+' UTC');
      else if(/^\d{4}-\d{2}-\d{2}T/.test(raw))time=Date.parse(raw);
      else return null;
      if(!Number.isFinite(time))return null;
      const d=new Date(time),y=d.getUTCFullYear();if(y<1900||y>2200)return null;
      first=last=Date.UTC(y,d.getUTCMonth(),d.getUTCDate());
    }
    return {first,last:last+DAY-1,precision,raw};
  }
  function dateLabel(value) {
    const r=dateRange(value);if(!r)return typeof value==='number'||text(value)==='0'?'Not published':text(value)||'Not published';
    const opts={timeZone:'UTC',year:'numeric'};
    if(r.precision!=='year')opts.month='short';if(r.precision==='day')opts.day='numeric';
    return new Date(r.first).toLocaleDateString('en-US',opts);
  }
  function schedule(start,finish,referenceStart,referenceFinish) {
    const a=dateRange(start),b=dateRange(finish),c=dateRange(referenceStart),d=dateRange(referenceFinish);
    if(!c||!d)return 'reference-needed';if(c.first>d.last)return 'invalid-reference';
    if(!a||!b)return 'unknown';if(a.first>b.last)return 'invalid';
    return a.first<=d.last&&b.last>=c.first?'overlap':'outside';
  }
  function constructionDates(row) {
    // The manual schedule has already been merged with the eligible agency dates.
    if(row.reviewedActivity||row.manualSchedule)return {start:row.start??null,finish:row.finish??null};
    const kind=row.source?.kind;
    let start=row.start??null,finish=row.finish??null;
    if(kind==='fulton'||kind==='clayton')start=null;
    if(kind==='splost'||kind==='watershed'){
      start=pick(row.raw||{},['CONSTRUCTION_START_DATE'])??null;
      finish=pick(row.raw||{},['CONSTRUCTION_COMPLETION_DATE'])??null;
    }
    if(kind==='arc'||kind==='clayton-resurfacing')start=finish=null;
    // Some inventories publish N/A in date columns. Keep the raw source
    // record intact but treat the field as missing in every screening tool.
    const optional=v=>/^(?:not applicable|n\/?a|not (?:currently )?published|not available|none|unknown|tbd|tba|not set|pending|0|[-–—])$/i.test(text(v))?null:v;
    return {start:optional(start),finish:optional(finish)};
  }
  // Overall project dates are context only, even when a reviewed construction window exists.
  function projectDates(row) {
    const p=row.raw||{},kind=row.source?.kind;
    if(kind==='fulton')return {start:p.estimated_start_date_for??null,finish:null};
    if(kind==='splost'||kind==='watershed')return {
      start:pick(p,['DateStart','start','AnticipatedStartDate','FIRST_AnticipatedStartDate']),
      finish:pick(p,['DateFinish','finish'])
    };
    return {start:null,finish:null};
  }
  function category(value) {
    const v=text(value).toLowerCase();
    if(/water|sewer|utility|storm|pump|drain/.test(v))return 'Utilities';
    if(/trail|multi.?use|multipurpose|greenway/.test(v))return 'Trails & paths';
    if(/sidewalk|pedestrian|ada/.test(v))return 'Sidewalks';
    if(/bike|bicycle/.test(v))return 'Bikeways';
    if(/streetscape|safe street|complete street/.test(v))return 'Streetscape';
    if(/signal|traffic|safety|operational/.test(v))return 'Signals & safety';
    if(/road|resurfac|pav|bridge|street repair|intersection/.test(v))return 'Roads & bridges';
    return 'Other';
  }
  function completeStatus(status) {
    return /complete|closeout|closed|cancel/i.test(status)&&!(/not\s+complete/i.test(status));
  }
  function infrastructurePhase(status) {
    if(/construction work program|pre.?construct|planning|design|procure|not started|scop/i.test(status))return 'Planning / design';
    return /construct|in progress|active/i.test(status)?'Construction':'Planning / design';
  }
  function applyAtlantaProjectPage(row,page) {
    if(row.source.kind!=='atlanta'||!page||page.id!==row.sourceId)return row;
    const url=http(page.url);
    if(!url||!page.gis)return row;
    const dates=constructionDates(row);
    const currentDate=value=>{const date=dateRange(value);return date?new Date(date.first).toISOString().slice(0,10):null;};
    // Let a later GIS revision supersede the date comparison made during this audit.
    const sameSchedule=page.gis.start.includes(currentDate(dates.start))&&page.gis.finish.includes(currentDate(dates.finish));
    const startFromPage=sameSchedule&&!!dateRange(page.start);
    const finishFromPage=sameSchedule&&!!dateRange(page.finish);
    const start=startFromPage&&currentDate(dates.start)!==page.start?page.start:dates.start;
    const finish=finishFromPage&&currentDate(dates.finish)!==page.finish?page.finish:dates.finish;
    const windowStart=dateRange(start),windowFinish=dateRange(finish);
    const usable=!(windowStart&&windowFinish&&windowStart.first>windowFinish.last);
    const sourceStatus=page.phase&&page.gis.phase.includes(row.sourceStatus||null)?page.phase:row.sourceStatus;
    return {...row,
      start:usable?start:dates.start,finish:usable?finish:dates.finish,
      sourceStatus,complete:completeStatus(sourceStatus),phase:infrastructurePhase(sourceStatus),
      projectUrl:url,
      agencyDateSources:{start:usable&&startFromPage?url:null,finish:usable&&finishFromPage?url:null}
    };
  }
  function gdotCategory(kind,name){
    if(/crossing|signal|safety|roundabout|operational improvement|lighting|signing|pavement marking|warning device/i.test(kind))return 'Signals & safety';
    if(/shared use path|trail/i.test(kind))return 'Trails & paths';
    if(/sidewalk|pedestrian|bike.*ped|bicycle.*ped/i.test(kind))return 'Sidewalks';
    if(/transit/i.test(kind))return 'Transit';
    if(/drain|utility|pipe/i.test(kind))return 'Utilities';
    if(/pavement|patching|road|bridge|resurfac|interchange|turn lane|widen|ramp|rehab|realign|concrete|lane|median|reconstruct|base|grade/i.test(kind))return 'Roads & bridges';
    return category(kind+' '+name);
  }
  function gdotProject(feature,source){
    const p=feature.properties||{},sourceId=text(p.PROJECT_ID).toUpperCase(),sourceStatus=text(p.STATUS);
    const cities=text(p.CITIES).split(',').map(text).filter(v=>v&&!/^not city$/i.test(v)).join(', ');
    const jurisdictions=arcJurisdictions({COUNTY:p.COUNTIES,CITY:cities});
    // GeoPI encodes even county centroids as polylines. Only mapped alignments qualify.
    if(!piId(sourceId)||!jurisdictions.some(j=>j!=='Atlanta')||!/^TPRO\s*Web$/i.test(text(p.GEOMETRY_SOURCE))||
      !['Under Construction','Construction Work Program'].includes(sourceStatus))return null;
    const name=text(p.PROJECT_NAME)||'GDOT PI '+sourceId,kind=text(p.PRIMARY_WORK_TYPE)||text(p.PROJECT_TYPE);
    const studyOnly=/scoping|special studies|preliminary engineering|administrative|rights?[- ]of[- ]way/i.test(kind)||/\b(study|scoping|(?:PE|RW|ROW) only)\b/i.test(name);
    const geometry=feature.geometry||null;
    if(geometry&&(!['LineString','MultiLineString'].includes(geometry.type)||!geometryParts(geometry).length||
      !geometryParts(geometry).every(line=>line.length>1&&line.every(p=>Number.isFinite(p[0])&&Number.isFinite(p[1]))&&line.some(p=>p[0]!==line[0][0]||p[1]!==line[0][1]))))return null;
    return {id:source.id+':'+sourceId,sourceId,sourceStatus,name,kind,category:gdotCategory(kind,name),
      agency:source.agency,jurisdiction:jurisdictions.join(' / '),jurisdictions,municipality:cities,
      phase:studyOnly?'Planning / design':infrastructurePhase(sourceStatus),studyOnly,complete:false,longRange:false,
      dataSource:'GDOT GeoPI',fundingSource:text(p.FUNDING_SOURCE)||null,program:null,
      scheduleType:'GDOT schedule unavailable',start:null,finish:null,
      description:text(p.PROJECT_DESCR),updated:p.USER_DT,geometry,geometryBasis:source.geometryBasis,
      locationNote:studyOnly?'Study or design only. Field construction is unconfirmed.':'',
      projectUrl:'https://www.dot.ga.gov/applications/geopi/Pages/Dashboard.aspx?ProjectID='+encodeURIComponent(sourceId),raw:p,source};
  }
  // A notice authorizes work. Its date is a screening boundary, not an observed
  // field start. A CST year is context only, never a pair of construction dates.
  function applyGdotSchedule(row,page,today=new Date().toISOString().slice(0,10)){
    if(row.source.kind!=='gdot'||!page||page.pi!==row.sourceId)return row;
    const actual=page.completed&&page.completed<=today?page.completed:null;
    const notice=page.notice||null,finish=actual||page.scheduled||null;
    const years=page.years||[];
    const scheduleType=actual?'GDOT work completion reported':notice||finish?'GDOT contract schedule':
      years.length?'GDOT construction program year only':'GDOT construction dates unavailable';
    return {...row,gdotSchedule:page,scheduleType,
      start:notice,finish,
      agencyDateSources:{start:notice?row.projectUrl:null,finish:finish?row.projectUrl:null},
      date_certainty:'estimated'};
  }
  function gdotExportValues(row){
    const source=row.gdotReference||row,g=source.gdotSchedule;
    return [source.fundingSource,g?.notice,g?.scheduled,g?.completed,g?.percent,g?.years.join(', ')];
  }
  // Dates on this feed are timestamps at midnight Eastern or plain calendar days.
  const permitCalendar=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
  function permitDay(value){
    if(typeof value==='number')return dateRange(value)?permitCalendar.format(value):null;
    return /^\d{4}-\d{2}-\d{2}$/.test(value)&&dateRange(value)?value:null;
  }
  function cityProject(feature,source){
    const p=feature.properties||{},name=text(p.PROJECT_NAME),number=text(p.PROJECT_NUMBER);
    const status=text(p.ActiveStatus),code=text(p.PROJECT_PHASE).toUpperCase();
    if(!name||!['Active','Future','Temporarily Suspended'].includes(status)||code==='REMOVED'||/^no$/i.test(text(p.PublicWebsite)))return null;
    const phase=status==='Temporarily Suspended'?'On hold':({CST:'Construction',COMPLETE:'Completed','ROW/UTILITY':'Right of way / utility'})[code]||code||'Unknown';
    // Program numbers can span multiple intersections. Never collapse unnamed or unnumbered jobs by proximity.
    const key=name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
    const sourceId=number&&key?number+'-'+key:source.id+'-'+p.OBJECTID;
    const kind=text(p.PROJECT_TYPE)||text(p.Category);
    return {source,sourceId,id:source.group+':'+sourceId,name,kind,category:category([p.Category,kind,name].join(' ')),
      sourceStatus:phase,phase:infrastructurePhase(phase),complete:completeStatus(phase),longRange:false,
      jurisdiction:'Fulton',municipality:'Sandy Springs',agency:source.agency,program:'Sandy Springs capital projects',
      fundingSource:text(p.FundingSource),description:text(p.DESCRIPTION),limits:name,updated:p.last_edited_date,
      geometry:feature.geometry,geometryBasis:source.geometryBasis,locationNote:source.coverage,
      scheduleType:'City project phase only',start:null,finish:null,raw:p};
  }
  function utilityPermit(feature,source){
    const traffic=source.kind==='traffic-permit';
    const p=feature.properties||{},sourceId=text(p.PERMIT_NUMBER).toUpperCase(),status=text(p.APPLICATION_STATUS).toLowerCase();
    if(!/^[A-Z0-9-]+$/.test(sourceId)||!['approved','current'].includes(status))return null;
    const start=permitDay(p.START_DATE),finish=permitDay(p.END_DATE);
    if(!start||!finish||finish<start)return null;
    const raw=Object.fromEntries(source.outFields.split(',').map(k=>[k,p[k]]));
    const street=text(p.LOCATION_NAME),agency=text(p.COMPANY_NAME)||source.agency||'Organization not listed';
    const limits=[street,text(p.CROSS_STREET_1),text(p.CROSS_STREET_2)].filter(Boolean).join(' · ');
    const permit=traffic?{number:sourceId,sidewalk:/sidewalk/i.test(p.LSSC_CLOSURE_TYPE),lanes:[text(p.LSSC_CLOSURE_TYPE),text(p.LANES_CLOSED)&&'Lanes listed '+text(p.LANES_CLOSED)].filter(Boolean).join(' · '),hours:text(p.TIME)}:{number:sourceId,sidewalk:p.CLOSE_SIDEWALK===1,lanes:text(p.LANE_CLOSURE_TYPE),hours:text(p.TIME_RESTRICTION)};
    return {id:source.id+':'+sourceId,sourceId,source,raw,permit,agency,street,limits,activity:text(p.PROJECT_TITLE||p.PROJECT_NAME),
      name:(street||agency)+' · '+sourceId,kind:traffic?'Traffic control':'Permitted utility work',category:traffic?'Traffic control permits':'Utility work permits',
      jurisdiction:source.jurisdiction,municipality:'Atlanta',sourceStatus:status==='current'?'Current permit':'Approved permit',
      geometry:feature.geometry,geometryBasis:source.geometryBasis,updated:p.LAST_EDITED_DATE,
      scheduleType:traffic?'Traffic control permit':'Permitted utility work',start,finish,complete:false,longRange:false,
      description:[text(p.PROJECT_TITLE||p.PROJECT_NAME),limits,permit.lanes,permit.sidewalk?'Sidewalk closure listed':'',permit.hours].filter(Boolean).join(' · ')};
  }
  // Group streets by permit without drawing a link across gaps or combining with capital projects.
  function permitInventory(features,source,today){
    const groups=new Map(),conflicts=new Set();
    let invalid=0,expired=0;
    for(const f of features){
      const row=utilityPermit(f,source),g=f.geometry;
      const lines=g?.type==='LineString'?[g.coordinates]:g?.type==='MultiLineString'?g.coordinates:null;
      if(!row||!Array.isArray(lines)||!lines.length||!lines.every(line=>Array.isArray(line)&&line.length>=2&&line.every(p=>
        Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90))){
        invalid++;continue;
      }
      if(dateRange(row.finish).last<today){expired++;continue;}
      const group=groups.get(row.id);
      if(!group)groups.set(row.id,{row,lines:[...lines],lanes:new Set([row.permit.lanes]),streets:new Set([row.street]),hours:new Set([row.permit.hours])});
      else{
        if(group.row.start!==row.start||group.row.finish!==row.finish||group.row.agency!==row.agency){
          conflicts.add(row.id);continue;
        }
        group.lines.push(...lines);
        group.lanes.add(row.permit.lanes);
        group.streets.add(row.street);group.hours.add(row.permit.hours);
        if(row.permit.sidewalk)group.row.raw.CLOSE_SIDEWALK=1;
        if(row.updated>group.row.updated){group.row.updated=row.updated;group.row.raw.LAST_EDITED_DATE=row.updated;}
      }
    }
    const merged=[];
    for(const [id,{row,lines,lanes,streets,hours}] of groups){
      if(conflicts.has(id))continue;
      if(source.kind==='traffic-permit'){
        row.raw.LSSC_CLOSURE_TYPE=[...lanes].filter(Boolean).join(' / ');
        row.raw.LANES_CLOSED=null;
        if(streets.size>1)row.raw.LOCATION_NAME=[...streets].filter(Boolean).join(' / ');
        if(hours.size>1)row.raw.TIME='Hours vary by segment. Check the permit.';
      }else row.raw.LANE_CLOSURE_TYPE=[...lanes].filter(Boolean).join(' / ');
      merged.push({type:'Feature',properties:row.raw,geometry:lines.length===1?{type:'LineString',coordinates:lines[0]}:{type:'MultiLineString',coordinates:lines}});
    }
    return {features:merged,invalid,expired,conflicts:conflicts.size};
  }
  function infrastructure(feature,source) {
    if(source.kind==='sandy')return cityProject(feature,source);
    if(source.kind==='utility-permit'||source.kind==='traffic-permit')return utilityPermit(feature,source);
    if(source.kind==='gdot')return gdotProject(feature,source);
    if(source.kind==='arc')return arcInfrastructure(feature,source);
    const p=feature.properties||{};
    const fulton=source.kind==='fulton',clayton=source.kind==='clayton',resurfacing=source.kind==='clayton-resurfacing';
    const name=text(pick(p,['FUNDING_PROJECT_NAME','PROJECT_NAME_1','projName','ProjectName','project_name_title','Name','Street']))||'Unnamed project';
    const sourceStatus=text(pick(p,fulton?['current_stage_of_project']:clayton?['Stage','Status']:['RATL_STATUS','status','CurrentStatus','FIRST_CurrentStatus','Status']));
    const id=text(pick(p,['projNumber','PROJECT_NUMBER','project_id','OBJECTID','ObjectId','id']));
    const kind=resurfacing?'Road resurfacing':text(pick(p,['PROJECT_CATEGORY','projType','ProjectType','FIRST_ProjectType','project_type']))||(clayton?'Road improvements':'');
    const complete=completeStatus(sourceStatus);
    const start=fulton?p.estimated_start_date_for:pick(p,['CONSTRUCTION_START_DATE','DateStart','start','AnticipatedStartDate','FIRST_AnticipatedStartDate']);
    const finish=fulton?p.estimated_construction:clayton?pick(p,complete?['ActComplDate','EstComplDate']:['EstComplDate']):pick(p,['CONSTRUCTION_COMPLETION_DATE','DateFinish','finish']);
    return {
      id:source.id+':'+id,sourceId:id,name,sourceStatus,category:category(kind+' '+name),kind,complete,
      phase:infrastructurePhase(sourceStatus),
      jurisdiction:source.jurisdiction,agency:source.agency,start:start??null,finish:finish??null,
      duration:text(pick(p,['AnticipatedDuration','FIRST_AnticipatedDuration'])),
      scheduleType:fulton?'Estimated project start / construction finish':clayton?(complete&&text(p.ActComplDate)?'Actual completion; start not published':'Estimated completion; start not published'):resurfacing?'Construction window not published':source.kind==='atlanta'?'Anticipated construction':source.kind==='splost'?'Published project schedule':'Anticipated project schedule',
      description:text(pick(p,['Description','FIRST_Description','PROJECT_NAME_1','project_description'])),
      limits:[p.ON_STREET||p.Street,p.FROM_STREET||p.FromStart,p.TO_STREET||p.ToEnd].map(text).filter(Boolean).join(' · '),
      municipality:text(pick(p,['Municipality','FIRST_Municipality','city'])),contractor:text(pick(p,['Contractor','FIRST_Contractor','ConstFirm','construction_firm_selected'])),
      cost:pick(p,['Cost','ApproximateCost','FIRST_ApproxCost',...(complete?['ActCost','EstCost']:['EstCost']),'EstimCost','budget']),
      updated:pick(p,['LAST_UPDATE','lastupdate','EditDate']),geometry:feature.geometry,raw:p,source,
      geometryBasis:fulton?'Representative project point(s)':source.geometryBasis||'Published GIS alignment / location',
      locationNote:text(p._location_note),geometryUpdated:text(p._location_updated_at),
      program:text(p.initiatve_type||p.Funding||source.programYear),
      activity:resurfacing?[text(p.CurActivit)&&'Current: '+text(p.CurActivit)+(text(p.CurActDate)?' ('+dateLabel(p.CurActDate)+')':''),text(p.SchActivit)&&'Scheduled: '+text(p.SchActivit)+(text(p.SchActDate)?' ('+dateLabel(p.SchActDate)+')':'')].filter(Boolean).join(' · '):'',
      projectUrl:http(p.Link||p.link_to_external_website?.url||p.link_to_external_website)
    };
  }
  function projectKey(value){return text(value).toUpperCase().replace(/\s+/g,'').replace(/-0+(\d+)$/,'-$1');}
  // Join only official IDs; city-wide program pins are not project-specific alignments.
  function joinFulton(records,locations){
    const byId=new Map(),recordCounts=new Map();
    for(const p of locations){const key=projectKey(p.project_id);if(key){if(!byId.has(key))byId.set(key,[]);byId.get(key).push(p);}}
    for(const p of records){const key=projectKey(p.project_id);recordCounts.set(key,(recordCounts.get(key)||0)+1);}
    const generic=v=>/city[ -]?wide|county[ -]?wide|various|to be determined|project management|quick response|program[ -]?wide|^resurfacing$|^operations and safety$|^pedestrian improvements$|^maintenance and safety enhancements$|^pedestrian\/bike\/landscape\/streetscape projects$/i.test(text(v));
    return records.map(p=>{
      const key=projectKey(p.project_id),matches=byId.get(key)||[];let reason='';
      if(!key||recordCounts.get(key)>1)reason='Missing or ambiguous official project ID';
      else if(generic(p.project_name_title)||matches.some(m=>generic(m.project_na)))reason='Area-wide program; no project-specific alignment';
      else if(!matches.length)reason='No matching published project-location ID';
      const points=matches.map(m=>m.the_geom).filter(g=>g?.type==='Point'&&g.coordinates?.length>=2&&g.coordinates.slice(0,2).every(Number.isFinite)&&Math.abs(g.coordinates[0])<=180&&Math.abs(g.coordinates[1])<=90);
      const unique=[...new Map(points.map(g=>[JSON.stringify(g.coordinates),g])).values()];
      if(!reason&&!unique.length)reason='Published location is missing or invalid';
      return {type:'Feature',geometry:reason?null:unique.length===1?unique[0]:{type:'MultiPoint',coordinates:unique.map(g=>g.coordinates)},properties:{...p,_location_note:reason||'Representative points, not a full construction alignment; nearby work may be missed.',_location_updated_at:matches.map(m=>text(m.editdate)).filter(Boolean).sort().at(-1)||''}};
    });
  }
  // Uploaded route shapefiles are the map's authority for ART/BRT/LRT alignments.
  // Inspect the project name/type, not incidental references in descriptions or limits.
  function isImportedRapidTransit(row){
    if(row.permit)return false;
    const name=text(row.name),kind=text(row.kind),p=row.raw||{};
    const mode=text(pick(p,['TRANSIT_MODE','Transit_Mode','transit_mode','Mode','mode']));
    if(/\bfacilit(?:y|ies)\b|\bsidewalks?\b|\bpedestrian\b|\bbikeways?\b|\butilities\b|\bsewer\b|\bwater\b/i.test(kind)&&!/\b(?:BRT|ART|LRT)\b|\brapid transit\b|\blight rail\b/i.test(kind))return false;
    if(/\b(?:BRT|ART|LRT)\b|\bbus[\s-]+rapid[\s-]+transit\b|\barterial[\s-]+rapid[\s-]+transit\b|\blight[\s-]+rail(?:[\s-]+transit)?\b|\bstreetcar\b|\btramway\b/i.test(kind+' '+mode))return true;
    if(/\b(?:BRT|LRT)\b|\bbus[\s-]+rapid[\s-]+transit\b|\barterial[\s-]+rapid[\s-]+transit\b|\blight[\s-]+rail(?:[\s-]+transit)?\b|\bstreetcar\b|\btramway\b/i.test(name))return true;
    const transitProject=/^transit$/i.test(text(p.PRJ_GROUP))||/\btransit\b/i.test(kind);
    return transitProject&&/\bART\b/i.test(name);
  }
  function arcJurisdictions(p){
    const counties=text(p.COUNTY).split(/[,;/|]+/).map(v=>v.trim().replace(/\s+county$/i,'').toLowerCase());
    const cities=text(p.CITY).split(/[,;/|]+/).map(v=>v.trim().replace(/^city of\s+/i,'').toLowerCase());
    const result=[];if(cities.includes('atlanta'))result.push('Atlanta');
    for(const [key,label]of [['fulton','Fulton'],['dekalb','DeKalb'],['clayton','Clayton']])if(counties.includes(key))result.push(label);
    return result;
  }
  function arcInfrastructure(feature,source){
    const p=feature.properties||{},jurisdictions=arcJurisdictions(p),status=text(p.STATUS),id=text(p.ARCID)||text(p.OBJECTID);
    return {id:source.id+':'+id,sourceId:id,name:text(p.PRJ_DESC)||'ARC project '+id,sourceStatus:status,kind:text(p.PRJ_TYPE),category:p.PRJ_GROUP==='Transit'?'Transit':category(text(p.PRJ_TYPE)+' '+text(p.PRJ_DESC)),
      complete:/^completed$/i.test(status),longRange:/^long range$/i.test(status),phase:/^completed$/i.test(status)?'Complete':'Planning / design',
      jurisdiction:jurisdictions.join(' / '),jurisdictions,agency:text(p.SPONSOR)||'Atlanta Regional Commission',municipality:text(p.CITY),
      start:null,finish:null,duration:'',scheduleType:'ARC programming status; construction dates not provided',description:text(p.PRJ_DESC),limits:text(p.EXTENTS),contractor:'',cost:null,
      updated:pick(p,['EditDate','last_edited_date']),geometry:feature.geometry,raw:p,source,geometryBasis:'ARC planning/project area — not a construction footprint',
      locationNote:'ARC publishes project-area polygons, not surveyed construction footprints. Full extents are retained for cross-county projects.',
      geometryUpdated:pick(p,['EditDate','last_edited_date']),program:'ARC MTP / TIP',activity:'',projectUrl:http(p.Fact_Sheet_Link)};
  }
  function arcId(v){const s=text(v).toUpperCase().replace(/\s+/g,'');const m=s.match(/^([A-Z]{1,5})-?(\d+)([A-Z0-9-]*)$/);return m?m[1]+'-'+m[2].replace(/^0+(?=\d)/,'')+m[3]:'';}
  function piId(v){
    const s=text(v).toUpperCase().replace(/\s/g,'').replace(/-$/,'');
    if(/^\d{6,7}$/.test(s))return s.padStart(7,'0');
    return /^(?:[A-Z]\d{6}|\d{2}[A-Z]\d{3})$/.test(s)?s:'';
  }
  function officialIdentifiers(row){
    const arcIds=new Set(),gdotPis=new Set();
    // The description may cite a separate phase's PI.
    if(row.source?.kind==='gdot')return {arcIds:[],gdotPis:[piId(row.sourceId)].filter(Boolean)};
    for(const [k,value]of Object.entries(row.raw||{})){
      const key=k.toUpperCase().replace(/[^A-Z0-9]/g,'');
      if(['ARCID','ARCPROJECTID','ARCPROJECTNUMBER'].includes(key))for(const v of text(value).split(/[,;/|]+/)){const id=arcId(v);if(id)arcIds.add(id);}
      if(['GDOTPI','GDOTPINUMBER','PINUMBER','PINO','PROJECTPI'].includes(key))for(const v of text(value).split(/[,;/|]+/)){const id=piId(v);if(id)gdotPis.add(id);}
    }
    for(const m of (text(row.description)+' '+text(row.name)).matchAll(/\b(?:GDOT\s+)?PI(?:\s*(?:#|No\.?|Number))?\s*[:#-]?\s*([A-Z]\d{6}|\d{2}[A-Z]\d{3}|\d{6,7})\b/gi))gdotPis.add(piId(m[1]));
    for(const m of text(row.name).matchAll(/\bGDOT\s*#?\s*([A-Z]\d{6}|\d{6,7})\b/gi))gdotPis.add(piId(m[1]));
    for(const value of [row.raw?.Link,row.projectUrl])try{const u=new URL(value);if(/(^|\.)dot\.ga\.gov$/i.test(u.hostname))for(const [key,v]of u.searchParams)if(/^(projectid|pi)$/i.test(key)&&piId(v))gdotPis.add(piId(v));}catch{}
    return {arcIds:[...arcIds],gdotPis:[...gdotPis].filter(Boolean)};
  }
  function projectPhase(name){const m=text(name).toUpperCase().match(/\bPH(?:ASE)?\.?\s*[-:]?\s*([0-9]+[A-Z]?|IV|III|II|I|[A-Z])\b/);return m?({I:'1',II:'2',III:'3',IV:'4'}[m[1]]||m[1]):'';}
  function nameTokens(name){return [...new Set(text(name).toLowerCase().replace(/\brd\b/g,'road').replace(/\bave\b/g,'avenue').replace(/\bblvd\b/g,'boulevard').replace(/\bpkwy\b/g,'parkway').replace(/\bst\b/g,'street').replace(/[^a-z0-9]+/g,' ').split(/\s+/).filter(v=>v&&!/^(the|of|and|from|to|at|in|for|project|improvements?|construction|road|street|avenue|boulevard|parkway|phase|widening|sidewalks?)$/.test(v)))];}
  // A PI identifies a project, not an individual GIS segment. Keep its disconnected
  // parts separate, including when the service repeats a line in reverse order.
  function groupGdot(rows){
    const byPi=new Map();
    for(const row of rows){
      const pi=piId(row.sourceId);
      if(!pi||!row.geometry)continue;
      if(!byPi.has(pi))byPi.set(pi,{row,lines:new Map()});
      const group=byPi.get(pi);
      for(const line of geometryParts(row.geometry)){
        const forward=JSON.stringify(line),reverse=JSON.stringify([...line].reverse());
        const key=forward<reverse?forward:reverse;
        if(!group.lines.has(key))group.lines.set(key,line);
      }
    }
    return [...byPi.values()].sort((a,b)=>a.row.sourceId.localeCompare(b.row.sourceId,'en')).map(({row,lines})=>{
      const parts=[...lines.values()];
      const geometry=parts.length===1?{type:'LineString',coordinates:parts[0]}:{type:'MultiLineString',coordinates:parts};
      return {...row,geometry,identifiers:officialIdentifiers(row)};
    });
  }
  function gdotTokens(name){
    return nameTokens(text(name).replace(/\b(?:fm|cr|cs|sr|us|ga|locs?|inc|lci|vru|ne|sw|nw|se|ext|btw|dr|hwy|highway|drive|intersection|resurfacing|signals?|installation)\b/gi,' '))
      .filter(word=>word.length>1&&!/^\d+$/.test(word));
  }
  function gdotBounds(geometry){
    const box=[Infinity,Infinity,-Infinity,-Infinity];
    for(const line of geometryParts(geometry))for(const [x,y] of line){
      box[0]=Math.min(x,box[0]);box[1]=Math.min(y,box[1]);box[2]=Math.max(x,box[2]);box[3]=Math.max(y,box[3]);
    }
    return box;
  }
  function possibleGdotMatch(row,other,tokens,box){
    const target=other.row;
    if(!target.geometry||target.possibleMatches?.length)return false;
    const b=other.box;
    if(b[0]>box[2]+.003||b[2]<box[0]-.003||b[1]>box[3]+.003||b[3]<box[1]-.003)return false;
    const sameName=other.name===text(row.name).toLowerCase();
    if(!sameName){
      if(!tokens.length||!other.tokens.length)return false;
      // Resurfacing or a water line on the same road is not a sidewalk project.
      if(row.category!==target.category&&/resurfac|water|sewer|drainage/i.test(target.kind))return false;
      const shared=tokens.filter(t=>other.tokens.includes(t)).length;
      if(!shared||shared<2&&(row.category!==target.category||shared<Math.min(tokens.length,other.tokens.length)))return false;
    }
    return geometryDistance(row.geometry,target.geometry)<=(sameName?250:100);
  }
  function reconcileGdot(result,raw){
    const projects=groupGdot(raw),stats={projects:projects.length,linked:0,held:0,added:0};
    result.gdot=stats;
    if(!projects.length)return result;
    const byPi=new Map(),existing=result.rows.map(row=>{
      const refs=[row,...(row.arcReferences||[])];
      const pis=new Set(refs.flatMap(r=>r.identifiers.gdotPis));
      for(const pi of pis){
        if(!byPi.has(pi))byPi.set(pi,[]);
        byPi.get(pi).push(row);
      }
      return {row,tokens:gdotTokens(row.name),box:gdotBounds(row.geometry),name:text(row.name).toLowerCase()};
    });
    const totals=new Map();
    for(const g of projects)for(const target of byPi.get(piId(g.sourceId))||[])totals.set(target,(totals.get(target)||0)+1);
    const added=[];
    for(const g of projects){
      const pi=piId(g.sourceId),official=byPi.get(pi)||[],target=official[0];
      // Preserve the existing project key for watches, reviews and manual dates.
      // Do not merge conflicting phases, one-to-many PIs or remote locations.
      if(official.length===1&&totals.get(target)===1&&
        !(projectPhase(g.name)&&projectPhase(target.name)&&projectPhase(g.name)!==projectPhase(target.name))&&
        (!target.geometry||geometryDistance(g.geometry,target.geometry)<=1609.344)){
        // An ARC project already held for comparison should have one review
        // card, even when GeoPI also publishes its exact PI.
        if(target.possibleMatches?.length){
          target.gdotReference=g;
          target.gdotId=g.id;
          stats.held++;
          continue;
        }
        const previous={...target};
        const useGdot=!target.complete&&(target.source.kind==='arc'||target.source.id==='clayton-gdot');
        if(useGdot){
          Object.assign(target,g,{id:previous.id,identitySourceId:previous.source.id,geometryUpdated:null,
            arcReferences:previous.source.kind==='arc'?[previous]:previous.arcReferences,
            localReference:previous.source.kind==='arc'?null:previous});
        }else{
          target.gdotReference=g;
          if(!target.geometry){target.geometry=g.geometry;target.geometryBasis=g.geometryBasis;target.locationNote='Alignment supplied by GDOT.';}
        }
        target.jurisdictions=[...new Set([...(previous.jurisdictions||[previous.jurisdiction]),...g.jurisdictions])];
        target.identifiers={arcIds:previous.identifiers.arcIds,gdotPis:[...new Set([...previous.identifiers.gdotPis,pi])]};
        target.gdotId=g.id;
        stats.linked++;
        continue;
      }
      const tokens=gdotTokens(g.name),box=gdotBounds(g.geometry);
      const candidates=official.length?official:existing.filter(o=>possibleGdotMatch(g,o,tokens,box)).map(o=>o.row);
      // A second PI on the same named segment can be a different work package.
      if(!candidates.length)for(const prior of added)if(prior.name===g.name&&geometryDistance(prior.geometry,g.geometry)<=100)candidates.push(prior);
      if(candidates.length){
        const reason=official.length?'Shared GDOT PI with ambiguous scope or location. Verify before combining.':'Similar name and nearby alignment. Check the work limits and phase.';
        g.possibleMatches=candidates.map(r=>({id:r.id,name:r.name,reason}));
        stats.held++;
      }else{stats.added++;added.push(g);}
      result.rows.push(g);
    }
    return result;
  }
  // A shared corridor or contract number alone does not identify the work.
  function localDuplicates(rows){
    const previous=[];
    for(const row of [...rows].sort((a,b)=>Number(a.source.kind==='sandy')-Number(b.source.kind==='sandy'))){
      const terms=nameTokens(row.name),phase=projectPhase(row.name),matches=[];
      if(row.geometry&&terms.length){
        for(const other of previous){
          if(!other.geometry||row.id===other.id||row.source.kind===other.source.kind&&row.source.kind!=='sandy')continue;
          if(row.category!==other.category&&![row.category,other.category].includes('Other'))continue;
          const otherPhase=projectPhase(other.name);
          if(phase&&otherPhase&&phase!==otherPhase)continue;
          const tokens=nameTokens(other.name),same=terms.filter(t=>tokens.includes(t)).length;
          const exact=text(row.name).toLowerCase()===text(other.name).toLowerCase();
          const numbered=row.source.kind==='sandy'&&text(row.raw.PROJECT_NUMBER)&&
            text(row.raw.PROJECT_NUMBER).toUpperCase()===text(other.raw?.project_id).toUpperCase();
          if(!exact&&!(numbered&&same)&&!(same>=2&&same/Math.max(tokens.length,terms.length)>=.75))continue;
          const d=geometryDistance(row.geometry,other.geometry);
          if(d>(numbered||exact?250:100)||!Number.isFinite(d))continue;
          matches.push({id:other.id,name:other.name,reason:'Similar scope and location within '+Math.ceil(d)+' m. Check project identifiers and limits.'});
        }
      }
      if(matches.length)row.possibleMatches=matches;
      else previous.push(row);
    }
  }
  function reconcileInfrastructure(input){
    const permits=input.filter(r=>r.permit);
    const excludedRapidTransitRows=input.filter(isImportedRapidTransit),retained=input.filter(r=>!r.permit&&!isImportedRapidTransit(r));
    const locals=retained.filter(r=>r.source.kind!=='arc'&&r.source.kind!=='gdot').map(r=>({...r,arcReferences:[],identifiers:officialIdentifiers(r)}));
    localDuplicates(locals);
    const arcs=retained.filter(r=>r.source.kind==='arc'&&arcJurisdictions(r.raw).length).map(r=>({...r,identifiers:officialIdentifiers(r)}));
    const piCounts=new Map();for(const r of arcs)for(const id of r.identifiers.gdotPis)piCounts.set(id,(piCounts.get(id)||0)+1);
    const additions=[];let matched=0;
    for(const arc of arcs){
      const official=locals.filter(r=>r.identifiers.arcIds.some(id=>arc.identifiers.arcIds.includes(id))||r.identifiers.gdotPis.some(id=>arc.identifiers.gdotPis.includes(id)));
      const safe=official.filter(r=>{
        const explicit=r.identifiers.arcIds.length===1&&arc.identifiers.arcIds.includes(r.identifiers.arcIds[0]);
        const uniquePi=r.identifiers.gdotPis.some(id=>arc.identifiers.gdotPis.includes(id)&&piCounts.get(id)===1);
        const a=projectPhase(r.name),b=projectPhase(arc.name);
        return (explicit||uniquePi)&&!(a&&b&&a!==b)&&(!r.geometry||!arc.geometry||geometryDistance(r.geometry,arc.geometry)<=1609.344);
      });
      if(official.length===1&&safe.length===1){
        const target=safe[0];target.arcReferences.push(arc);
        target.jurisdictions=[...new Set([...(target.jurisdictions||[target.jurisdiction]),...arc.jurisdictions])];
        if(!target.geometry&&arc.geometry){target.geometry=arc.geometry;target.geometryBasis=arc.geometryBasis;target.geometryUpdated=arc.updated;target.locationNote='ARC project area used; the local feed has no mapped project-specific location.';}
        matched++;continue;
      }
      let candidates=official.map(r=>({id:r.id,name:r.name,reason:'Shared official identifier; phase, location or multiple records need review'}));
      if(!candidates.length){
        const tokens=nameTokens(arc.name);
        candidates=locals.filter(r=>{
          const other=nameTokens(r.name),shared=tokens.filter(t=>other.includes(t)).length;
          if(shared<2||shared/Math.max(1,Math.min(tokens.length,other.length))<0.8)return false;
          if(r.geometry&&arc.geometry)return geometryDistance(r.geometry,arc.geometry)<=250;
          return tokens.slice().sort().join('|')===other.slice().sort().join('|')&&(arc.jurisdictions.includes(r.jurisdiction));
        }).map(r=>({id:r.id,name:r.name,reason:'Similar project name and nearby geometry; not an identity confirmation'}));
      }
      if(candidates.length)arc.possibleMatches=candidates;additions.push(arc);
    }
    const result={rows:[...locals,...additions],excludedRapidTransitRows,matchedArcCount:matched,possibleArcCount:additions.filter(r=>r.possibleMatches?.length).length,newArcCount:additions.filter(r=>!r.possibleMatches?.length).length};
    const projects=reconcileGdot(result,retained.filter(r=>r.source.kind==='gdot'));
    projects.rows.push(...permits);
    return projects;
  }
  function geometryParts(g) {
    if(!g)return [];if(g.type==='GeometryCollection')return g.geometries.flatMap(geometryParts);if(g.type==='Point')return [[g.coordinates]];if(g.type==='MultiPoint')return g.coordinates.map(p=>[p]);
    if(g.type==='LineString')return [g.coordinates];if(g.type==='MultiLineString'||g.type==='Polygon')return g.coordinates;
    if(g.type==='MultiPolygon')return g.coordinates.flat();return [];
  }
  function ringContains(p,ring) {
    let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++) {
      const a=ring[i],b=ring[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;
    }return inside;
  }
  function contains(g,p) {
    const polys=g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[];
    return polys.some(poly=>ringContains(p,poly[0])&&!poly.slice(1).some(r=>ringContains(p,r)));
  }
  function pointSegmentSquared(p,a,b) {
    const dx=b[0]-a[0],dy=b[1]-a[1],den=dx*dx+dy*dy;
    const t=den?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/den)):0;
    return (p[0]-a[0]-t*dx)**2+(p[1]-a[1]-t*dy)**2;
  }
  function segmentsCross(a,b,c,d) {
    const tolerance=1e-7;
    // Separated segment envelopes cannot cross, including endpoint tolerance.
    if(Math.max(a[0],b[0])+tolerance<Math.min(c[0],d[0])||Math.max(c[0],d[0])+tolerance<Math.min(a[0],b[0])
      ||Math.max(a[1],b[1])+tolerance<Math.min(c[1],d[1])||Math.max(c[1],d[1])+tolerance<Math.min(a[1],b[1]))return false;
    const cross=(p,q,r)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);
    const x=cross(a,b,c),y=cross(a,b,d),z=cross(c,d,a),w=cross(c,d,b);
    if(((x>0&&y<0)||(x<0&&y>0))&&((z>0&&w<0)||(z<0&&w>0)))return true;
    const limit=tolerance*tolerance;
    return pointSegmentSquared(a,c,d)<limit||pointSegmentSquared(b,c,d)<limit||pointSegmentSquared(c,a,b)<limit||pointSegmentSquared(d,a,b)<limit;
  }
  // Local planar screening distance, including crossings between sparse vertices.
  function geometryDistance(a,b) {
    const pa=geometryParts(a),pb=geometryParts(b);if(!pa.length||!pb.length)return Infinity;
    if(pa.some(part=>contains(b,part[0]))||pb.some(part=>contains(a,part[0])))return 0;
    const lat=(pa[0][0][1]+pb[0][0][1])/2*Math.PI/180;
    const longitudeScale=Math.cos(lat),project=p=>[p[0]*111195*longitudeScale,p[1]*111195];
    const projectedA=pa.map(part=>part.map(project)),projectedB=pb.map(part=>part.map(project));
    let minSquared=Infinity;
    for(const px of projectedA)for(const py of projectedB) {
      for(let i=0;i<px.length;i++)for(let j=0;j<py.length;j++) {
        if(i&&j&&segmentsCross(px[i-1],px[i],py[j-1],py[j]))return 0;
        minSquared=Math.min(minSquared,(px[i][0]-py[j][0])**2+(px[i][1]-py[j][1])**2);
        if(i)minSquared=Math.min(minSquared,pointSegmentSquared(py[j],px[i-1],px[i]));
        if(j)minSquared=Math.min(minSquared,pointSegmentSquared(px[i],py[j-1],py[j]));
      }
    }return Math.sqrt(minSquared);
  }
  function prepareIntersector(area) {
    const parts=geometryParts(area.geometry),buckets=new Map(),bucket=y=>Math.floor(y*200);
    for(const ring of parts)for(let i=1;i<ring.length;i++){
      const a=ring[i-1],b=ring[i];
      for(let j=bucket(Math.min(a[1],b[1]));j<=bucket(Math.max(a[1],b[1]));j++){
        if(!buckets.has(j))buckets.set(j,[]);
        buckets.get(j).push([a,b]);
      }
    }
    const [west,south,east,north]=area.bounds;
    function intersects(geometry){
      if(geometry?.type==='GeometryCollection')return geometry.geometries.some(intersects);
      const subject=geometryParts(geometry).filter(part=>part.length);
      if(!subject.length)return false;
      let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
      for(const part of subject)for(const [x,y] of part){
        x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
      }
      if(x1<west||x0>east||y1<south||y0>north)return false;
      if(subject.some(part=>contains(area.geometry,part[0]))||parts.some(part=>contains(geometry,part[0])))return true;
      for(const part of subject)for(let i=1;i<part.length;i++){
        const a=part[i-1],b=part[i];
        for(let j=bucket(Math.max(south,Math.min(a[1],b[1])));j<=bucket(Math.min(north,Math.max(a[1],b[1])));j++){
          if(buckets.get(j)?.some(([c,d])=>segmentsCross(a,b,c,d)))return true;
        }
      }
      return false;
    }
    return intersects;
  }
  function coverageState(results,{outside=false,loading=false}={}){
    if(outside)return 'outside';
    if(loading)return 'loading';
    if(!results.length)return 'idle';
    if(!results.some(r=>r.ok||r.cached))return 'failed';
    return results.some(r=>!r.ok||r.truncated)?'partial':'covered';
  }
  return {coverageState,text,pick,numeric,http,parcel,groupParcels,dateRange,dateLabel,schedule,constructionDates,projectDates,category,completeStatus,infrastructurePhase,infrastructure,permitInventory,applyAtlantaProjectPage,applyGdotSchedule,gdotExportValues,projectKey,joinFulton,geometryDistance,prepareIntersector,arcJurisdictions,projectPhase,officialIdentifiers,reconcileInfrastructure,isImportedRapidTransit};
});
