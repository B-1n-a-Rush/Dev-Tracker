// Source coverage and discovery review share the existing administrator session.
(function(){
'use strict';
const $=id=>document.getElementById(id),inbox=$('adminDiscovery'),dashboard=$('adminSourceHealth');
if(!inbox||!dashboard)return;
const local=location.origin==='http://127.0.0.1:4219';
const shared=window.tracksideSupabase?.sharedReviewEnabled===true,enabled=shared||local;
const land=()=>window.TracksideLand;
const A=window.TracksideActivity,D=window.TracksideInfrastructureDates;
const node=(tag,text,cls)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;};
function action(text,click,main=false){
 const b=node('button',text,'land-button'+(main?' ds-primary':''));b.type='button';b.addEventListener('click',click);return b;
}
function select(options,value){
 const el=node('select');for(const [key,label] of options)el.add(new Option(label,key));el.value=value;return el;
}
function label(title,control){const el=node('label',null,'ds-field');el.append(node('span',title),control);return el;}
function input(type,value=''){const el=node('input');el.type=type;el.value=value;return el;}
function link(text,url){const el=node('a',text+' ↗','land-link');if(A.safeUrl(url)){el.href=url;el.target='_blank';el.rel='noopener noreferrer';}return el;}
function stamp(value){
 const d=value&&new Date(value);return d&&Number.isFinite(+d)?d.toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}):'No successful check';
}
let active=false,current='',ticket=0,report=null,mini=null,query='',scope='',state='pending',locationFilter='',page=0;
const expanded=new Set();
let returnTo='';
const labels={gis:'GIS available',suggestion:'Suggested alignment',needed:'Location needed',saved:'Location saved'};
function locationKind(item){
 if(item.geometry)return 'gis';
 if(item.review?.geometry&&item.state==='approved')return 'saved';
 return item.location?.kind==='alignment'?'suggestion':'needed';
}
function locationBadge(item){
 const kind=locationKind(item);
 return node('span',labels[kind],'ds-location ds-'+kind);
}
function guidance(item){
 if(item.review?.geometry)return 'The blue location is your last edit. Verify it against the current source.';
 const h=item.location;
 if(item.geometry?.type==='LineString')return 'Check the gray agency line. Use it as drawn or adjust it before approval.';
 if(item.geometry?.type==='MultiLineString')return 'The source has separate sections. Trace only the continuous section you can verify.';
 if(item.geometry)return 'The gray outline shows the project area. Verify the actual work limits before drawing.';
 if(h?.kind==='alignment')return 'Dashed orange shows a suggested street centerline. Verify both ends and the side of the street before using it.';
 if(h?.note)return h.note;
 if(h?.kind==='block')return 'Zoomed to the likely address block. Verify the exact location and project limits.';
 if(h?.kind==='street')return 'Showing '+h.name+'. Check the source for exact work limits.';
 if(h?.kind==='region')return 'Showing '+h.place+'. No unique street match. Check the agency source before drawing.';
 return 'No mapped location. Check the agency source for an address or work limits.';
}
function closeMap(){mini?.remove();mini=null;}
async function reviewReport(body){
 if(!active)throw Error('Sign in as a Tracker administrator.');
 if(shared)return window.tracksideSupabase.sharedReview('discovery',body);
 const session=await window.tracksideSupabase?.getSession();
 if(!active||!local||!session?.access_token)throw Error('Sign in as a local Tracker administrator.');
 const response=await fetch('/__trackside/infrastructure/discovery',{method:body?'POST':'GET',redirect:'error',cache:'no-store',
  headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json','X-Trackside-Review':'1'},body:body?JSON.stringify(body):undefined});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||!Array.isArray(data.items))throw Error(data.message||'Local discovery report unavailable. Check the pilot server.');
 return data;
}
function apply(data){
 report=data;
 // Shared approvals can be previewed in the review map. Only the released
 // snapshot may be used in common map, screening and export layers.
 if(shared)land().setPublished(report.published);
 else land().setDiscoveries(report.items.filter(i=>i.state==='approved'));
}
function row(title,description,status,issue=false){
 const card=node('article',null,'ds-row'),head=node('div',null,'ds-head');
 head.append(node('strong',title),node('span',status,'ds-pill'+(issue?' ds-issue':'')));
 card.append(head,node('p',description));return card;
}
function health(error){
 const L=land(),sources=L.sourceResults,rows=L.infrastructureRows||[];
 const header=node('div',null,'ds-head');header.append(node('h2','Source health'),action('Refresh sources',()=>load(true)));
 dashboard.replaceChildren(header,node('p','Times are Eastern. Map feeds refresh here. Discovery and activity show the latest shared scan. Counts below are source records before reconciliation.'));
 if(error)dashboard.append(node('p',error,'land-banner'));
 const issues=sources.filter(s=>!s.ok||s.truncated).length+(report?.health.filter(s=>s.error).length||0)+(report?.pilot?.coverage.filter(s=>s.error).length||0);
 const jobs=rows.filter(r=>!r.permit&&!r.possibleMatches?.length&&!r.complete&&!r.localDiscovery);
 const dates=jobs.filter(r=>{const d=window.TracksideLandCore.constructionDates(r);return !d.start||!d.finish;});
 dashboard.append(node('p',sources.length?issues+' feeds needing attention · '+dates.length+' projects missing one or both dates · '+rows.filter(r=>r.possibleMatches?.length).length+' possible duplicates':'Infrastructure feeds have not loaded.','ds-summary'));
 for(const s of [...sources].sort((a,b)=>Number(a.ok&&!a.truncated)-Number(b.ok&&!b.truncated))){
  const status=!s.ok?s.cached?'Saved copy':'Unavailable':s.truncated?'Partial':'Available';
  const text=[s.count+' records',s.checkedAt?'Checked '+stamp(s.checkedAt):'',!s.ok&&s.lastSuccess?'Last success '+stamp(s.lastSuccess):'',s.sourceUpdated?'Edited '+stamp(s.sourceUpdated):'',s.error].filter(Boolean).join(' · ');
  const card=row(s.source.name,text,status,!s.ok||s.truncated);
  if(s.source.viewer)card.append(link('Agency source',s.source.viewer));
  dashboard.append(card);
 }
 if(!report)return;
 dashboard.append(node('h3','Project discovery'));
 if(report.roadWarning)dashboard.append(node('p',report.roadWarning,'land-banner'));
 for(const s of report.health){
  dashboard.append(row(s.name,[s.count!=null?s.count+' leads':'',s.manual?'Manually indexed planning documents':s.checked?'Checked '+stamp(s.checked):stamp(s.success),s.error&&s.success?'Last success '+stamp(s.success):'',s.error].filter(Boolean).join(' · '),
    s.manual?'Reference':s.error?'Check source':'Checked',!!s.error));
 }
 const p=report.pilot;
 if(p){
  dashboard.append(node('h3','Construction activity'),node('p',stamp(p.checked)+' · '+p.projects+' projects screened · '+p.findings+' findings'));
  for(const message of p.warnings)dashboard.append(node('p',message,'land-banner'));
  for(const item of p.coverage)dashboard.append(row(item.source,'Checked '+stamp(p.checked)+' · '+(item.error||item.count+' notices'),item.error?'Unavailable':'Checked',!!item.error));
 }
}
async function load(force=false){
 const id=++ticket,root=current===inbox.id?inbox:dashboard;
 closeMap();root.replaceChildren(node('p','Checking infrastructure sources…'));
 let error='',data=null;
 const work=land().loadInfrastructure(force);
 if(enabled)try{data=await reviewReport();}catch(e){error=e.message;}
 try{await work;}catch(e){error=error||'Map sources unavailable. Retry the check.';}
 if(id!==ticket||!active)return;
 if(data)apply(data);
 else if(enabled){report=null;land().setDiscoveries([]);}
 if(root===dashboard)health(error);
 else if(error||!report?.checked)root.replaceChildren(node('h2','New infrastructure'),node('p',error||'Run the discovery check to build a review list.'),action('Retry',()=>load()));
 else list();
}
function publicationActions(item){
 const box=node('div',null,'ds-release');
 const p=item.publication,live=p?.project,approved=item.state==='approved';
 if(!shared||!live&&!approved)return box;
 const label=live?(!approved?'Published · needs review':p.version===item.version?'Published':'Published · changes pending'):'Approved · private';
 box.append(node('span',label,'ds-pill'+(live&&!approved?' ds-issue':'')));
 const feedback=node('span',null,'land-banner');feedback.hidden=true;feedback.setAttribute('role','alert');
 async function change(publish){
  const saved=publish?item.review:live;
  const title=publish?item.name:live.name;
  const warning=publish?'This shares the saved location, agency, work limits, estimated dates and source with everyone. Unsaved edits are excluded.':'Remove this project from the public map, construction tools and future exports? Its review stays saved.';
  if(!window.confirm([publish?(live?'Publish saved changes?':'Publish to the public map?'):'Unpublish this project?',title,saved.limits,warning].join('\n\n')))return;
  const root=box.closest('.ds-row')||inbox;
  const controls=[...root.querySelectorAll('button:not(:disabled)')];
  controls.forEach(b=>b.disabled=true);
  const before=ticket;
  try{
   const next=await reviewReport({id:item.id,version:item.version,revision:item.revision,sequence:p?.sequence||0,state:publish?'publish':'unpublish'});
   if(!active||before!==ticket)return;
   apply(next);
   list((publish?'Published to Public infrastructure · ':'Removed from the public map · ')+title);
  }catch(error){
   if(!active||before!==ticket)return;
   feedback.textContent=error.message+' Refresh the report to confirm the current status.';
   feedback.hidden=false;
  }finally{controls.forEach(b=>b.disabled=false);}
 }
 if(approved&&(!live||p.version!==item.version))box.append(action(live?'Publish changes':'Publish to public map',()=>change(true),true));
 if(live)box.append(action('Unpublish',()=>change(false)));
 box.append(feedback);return box;
}
function list(note='',justApproved=null){
 closeMap();
 const head=node('div',null,'ds-head');
 head.append(node('h2','New infrastructure'),action('Refresh report',()=>load()));
 inbox.replaceChildren(head,node('p',(shared?'Shared admin review · ':'Local review · ')+stamp(report.checked)+(shared?'. Approval saves a private preview. Publish to include a project in Public infrastructure, construction impacts and GIS exports.':'. Approvals are private. Work dates remain estimates.')));
 if(note){
  const result=node('p',note,'ds-summary');result.setAttribute('role','status');
  inbox.append(result);
  if(justApproved&&shared)inbox.append(publicationActions(justApproved));
  result.scrollIntoView({block:'nearest'});
 }
 const errors=report.health.filter(s=>s.error);
 if(report.roadWarning)inbox.append(node('p',report.roadWarning,'land-banner'));
 if(errors.length)inbox.append(node('p','Incomplete coverage · '+errors.map(s=>s.name).join(', '),'land-banner'));
 const fields=node('div',null,'ds-fields'),q=input('search',query),f=select([['','All sources'],...report.health.map(s=>[s.key,s.name])],scope);
 const filter=select([['pending','Needs review'],['approved',shared?'Approved':'On admin map'],...(shared?[['published','Published']]:[]),['duplicate','Duplicate'],['deferred','Deferred'],['rejected','Rejected'],['stale','Source changed or unavailable'],['','All decisions']],state);
 const kinds=Object.entries(labels).filter(([k])=>report.items.some(r=>locationKind(r)===k));
 if(!kinds.some(([k])=>k===locationFilter))locationFilter='';
 const locationChoice=select([['','All locations'],...kinds],locationFilter);
 fields.append(label('Find a project or street',q),label('Source',f),label('Location',locationChoice),label('Decision',filter));
 const content=node('div'),count=node('p',null,'ds-summary');count.setAttribute('role','status');
 inbox.append(fields,count,content);
 const draw=()=>{
  const matches=report.items.filter(r=>(state==='published'?!!r.publication?.project:!state||r.state===state)&&(!scope||r.feed===scope)&&(!locationFilter||locationKind(r)===locationFilter)&&[r.name,r.agency,r.limits].join(' ').toLowerCase().includes(query.toLowerCase()))
   .sort((a,b)=>Number(a.feed==='walk')-Number(b.feed==='walk')||Number(!!b.start)-Number(!!a.start)||a.name.localeCompare(b.name));
  const groups=D.discoveryGroups(matches);
  page=Math.min(page,Math.max(0,Math.ceil(groups.length/15)-1));
  const start=page*15;
  count.textContent=groups.length?matches.length+' findings · '+groups.length+' review groups · showing '+(start+1)+'–'+Math.min(start+15,groups.length):'No matches for these filters.';
  content.replaceChildren();
  for(const group of groups.slice(start,start+15)){
   const {key,label,members,kind}=group;
   let parent=content;
   if(members.length>1){
    const details=node('details',null,'ds-group');
    details.open=expanded.has(key);
    details.addEventListener('toggle',()=>{if(details.isConnected){if(details.open)expanded.add(key);else expanded.delete(key);}});
    const summary=node('summary'),issues=members.filter(m=>m.changed||m.suspended||m.stale).length;
    summary.append(node('strong',label),node('span',members.length+' findings','ds-pill'));
    if(issues)summary.append(node('span',issues+' to verify','ds-pill ds-issue'));
    details.append(summary,node('p',members[0].agency+' · '+(kind==='street'?'Same street':kind==='project'?'Same project ID':'Same title')+'. Check each location and decision separately.'));
    content.append(details);
    parent=details;
   }
   for(const [i,item] of members.entries()){
    const number=members.length>1?(i+1)+' · ':'';
    const card=row(number+item.name,[item.agency,item.limits||item.basis,item.matches.length?item.matches.length+' possible matches':''].filter(Boolean).join(' · '),
     item.changed?'Changed':item.state,item.changed||item.stale||item.suspended);
    const info=card.querySelector('.ds-head');
    if(item.state==='pending'&&!item.changed&&!item.suspended)info.querySelector('.ds-pill').remove();
    info.append(locationBadge(item));
    const open=action('Review on map',()=>{returnTo=item.id;edit(item,group);});
    open.setAttribute('aria-label','Review on map · '+number+item.name);
    card.append(open,link('Source',item.url));
    if(shared&&(item.publication?.project||item.state==='approved')&&item.id!==justApproved?.id)card.append(publicationActions(item));
    parent.append(card);
    if(returnTo===item.id&&!note)open.focus();
   }
  }
  returnTo='';
  if(page)content.append(action('Previous',()=>{page--;draw();count.scrollIntoView({block:'nearest'});}));
  if((page+1)*15<groups.length)content.append(action('Next',()=>{page++;draw();count.scrollIntoView({block:'nearest'});}));
 };
 const update=()=>{if(justApproved){inbox.querySelector(':scope > .ds-release')?.remove();justApproved=null;}page=0;scope=f.value;locationFilter=locationChoice.value;query=q.value.trim();state=filter.value;draw();};
 q.oninput=filter.onchange=locationChoice.onchange=f.onchange=update;draw();
}
function edit(item,group){
 const {review:prior}=item,d=prior||{},id=++ticket;
 const head=node('div',null,'ds-head');head.append(action('← All discoveries',()=>{ticket++;list();}),link('Agency source',item.url));
 if(item.document)head.append(link('Supporting document',item.document));
 inbox.replaceChildren(head,node('h2',item.name),node('p',[item.agency,item.published,item.basis,item.hours&&!item.basis?.includes(item.hours)?item.hours:''].filter(Boolean).join(' · ')));
 if(shared&&(item.publication?.project||item.state==='approved'))inbox.append(publicationActions(item));
 if(item.suspended||item.stale||item.changed)inbox.append(node('p','This source changed or mentions a schedule change. Recheck the original notice and limits.','land-banner'));
 if(item.matches.length)inbox.append(node('p','Possible matches · '+item.matches.map(m=>m.name).join(' • '),'land-banner'));
 const box=node('div',null,'ds-map'),actions=node('div',null,'ds-actions'),hint=node('p');
 box.setAttribute('aria-label','Edit the verified location');hint.setAttribute('role','status');
 const mode=select([['LineString','Trace work limits'],['Point','Exact project point']],d.geometry?.type||'LineString');
 const match=item.location,suggestion=match?.kind==='alignment'?match.geometry:null;
 const original=item.geometry||suggestion;
 const guide=node('div',null,'ds-guide');
 guide.append(locationBadge(item),node('span',guidance(item)));
 if(match&&!['region','outline'].includes(match.kind))guide.append(link('Census roads '+report.roadEdition,'https://www2.census.gov/geo/tiger/TIGER'+report.roadEdition+'/EDGES/'));
 const context=group.members.filter(m=>m!==item&&m.geometry&&!m.stale);
 const showContext=input('checkbox');
 if(group.members.length>1){
  guide.append(node('strong','Finding '+(group.members.indexOf(item)+1)+' of '+group.members.length+' · decisions apply only to this finding.'));
  if(context.length){
   const control=node('label',null,'ds-check');
   control.append(showContext,node('span','Show other locations in this group ('+context.length+') in purple'));
   guide.append(control);
  }
 }
 inbox.append(guide);
 let pts=d.geometry?structuredClone(mode.value==='Point'?[d.geometry.coordinates]:d.geometry.coordinates):[];
 const coords=node('textarea');coords.rows=2;coords.placeholder='33.7490, -84.3880';
 inbox.append(box,actions,hint,label('Latitude, longitude · one vertex per line',coords));
 const line=()=>mode.value==='LineString';
 function draw(){
  if(!mini)return;
  drawn.clearLayers();
  checked.checked=false;
  const path=pts.map(([x,y])=>[y,x]);
  if(line()&&path.length>1)L.polyline(path,{color:'#0f5398',weight:5}).addTo(drawn);
  path.forEach((p,i)=>{
   const m=L.marker(p,{draggable:true,title:'Location '+(i+1),icon:L.divIcon({className:'ds-vertex',iconSize:[14,14]})}).addTo(drawn);
   m.on('dragend',()=>{const pos=m.getLatLng();pts[i]=[pos.lng,pos.lat];draw();});
  });
  coords.value=path.map(p=>p.join(', ')).join('\n');
  hint.textContent=pts.length?pts.length+(pts.length===1?' point':' points')+' · Drag blue points to adjust.':
   suggestion?'Check the suggestion or click the map to draw your own line.':'Click on the map to set the location, or enter coordinates below.';
 }
 const parse=(saving=false)=>{
  const rows=coords.value.trim().split(/\r?\n/).filter(Boolean).map(s=>s.split(',').map(x=>x.trim()?Number(x):NaN).reverse());
  if(rows.length>5000||rows.some(p=>p.length!==2||!p.every(Number.isFinite)||p[0]<-85.1||p[0]>-83.8||p[1]<33.2||p[1]>34.4)||!line()&&rows.length>1){hint.textContent='Check coordinates and location type.';return false;}
  const unchanged=JSON.stringify(rows)===JSON.stringify(pts);
  if(saving&&unchanged)return true;
  pts=rows;draw();
  if(saving){hint.textContent='Check the updated coordinates on the map and confirm the location.';return false;}
  return true;
 };
 mode.onchange=()=>{pts=[];draw();};
 actions.append(mode,action('Undo point',()=>{pts.pop();draw();}),action('Clear',()=>{pts=[];draw();}),action('Apply coordinates',()=>{if(parse()&&pts.length)mini.fitBounds(drawn.getBounds(),{maxZoom:17});}));
 if(original?.type==='LineString'&&!item.stale){
  actions.prepend(action(suggestion?'Use suggested line':'Use source line',()=>{
   if((pts.length||coords.value.trim())&&!window.confirm('Replace your current drawing with this line?'))return;
   mode.value='LineString';pts=structuredClone(original.coordinates);
   if(suggestion&&!limits.value.trim())limits.value=match.limits;
   checked.checked=false;draw();
   if(drawn)mini.fitBounds(drawn.getBounds(),{padding:[26,26],maxZoom:17,animate:false});
  },true));
 }
 let drawn;
 requestAnimationFrame(()=>{
  if(ticket!==id||!box.isConnected)return;
  mini=L.map(box,{scrollWheelZoom:false});
  L.tileLayer(cartoBasemapUrl,{attribution:'© OpenStreetMap contributors © CARTO',maxZoom:20}).addTo(mini);
  drawn=L.featureGroup().addTo(mini);
  const extent=L.latLngBounds([]);
  if(original){
   const style=suggestion?{color:'#ac4d05',weight:5,dashArray:'9 6',opacity:1}:{color:'#62738b',weight:4,dashArray:'5 5'};
   extent.extend(L.geoJSON(original,{style,interactive:false}).addTo(mini).getBounds());
  }
  if(d.geometry)extent.extend(L.geoJSON(d.geometry).getBounds());
  if(!extent.isValid()&&match?.bounds){
   const [w,s,e,n]=match.bounds;
   extent.extend([s,w]);extent.extend([n,e]);
  }
  if(context.length){
   const others=L.featureGroup();
   for(const m of context)L.geoJSON(m.geometry,{style:{color:'#784ca2',weight:3,opacity:.8,fillOpacity:.08},
     pointToLayer:(_,p)=>L.circleMarker(p,{radius:6,color:'#784ca2',interactive:false}),interactive:false}).addTo(others);
   showContext.onchange=()=>{
    if(!mini||ticket!==id)return;
    const bounds=L.latLngBounds([]);
    if(extent.isValid())bounds.extend(extent);
    if(drawn.getBounds().isValid())bounds.extend(drawn.getBounds());
    if(showContext.checked){
     others.addTo(mini);
     if(others.getBounds().isValid())bounds.extend(others.getBounds());
    }else mini.removeLayer(others);
    if(bounds.isValid())mini.fitBounds(bounds,{padding:[28,28],maxZoom:17,animate:false});
   };
  }
  if(extent.isValid())mini.fitBounds(extent,{maxZoom:match?.kind==='limits'?16:17,padding:[28,28],animate:false});
  else mini.setView([33.76,-84.39],10);
  mini.on('click',e=>{if(!line())pts=[];pts.push([e.latlng.lng,e.latlng.lat]);draw();});
  draw();guide.scrollIntoView({block:'start'});
 });
 const fields=node('div',null,'ds-fields');
 const limits=input('text',d.limits||item.limits||''),url=input('url',d.url||item.url);
 const start=input('date',item.changed?item.start:d.start??item.start),finish=input('date',item.changed?item.finish:d.finish??item.finish);
 const category=select(['Utilities','Sidewalks','Trails & paths','Roads & bridges','Signals & safety','Bikeways','Streetscape','Other'].map(k=>[k,k]),d.category||item.category);
 const recheck=input('date',A.add(A.today(),7));recheck.min=A.add(A.today(),1);recheck.max=A.add(A.today(),30);
 fields.append(label('Work limits or exact address',limits),label('Evidence URL',url),label('Work type',category),label('Estimated start',start),label('Estimated finish',finish),label('Recheck by',recheck));
 const checked=input('checkbox'),check=node('label',null,'ds-check');check.append(checked,'I verified the location and scope, checked for duplicates and left uncertain dates blank.');
 const existing=input('text',prior?.existing||'');
 if(item.matches.length){
  const candidates=select([['','Choose a possible match'],...item.matches.map(m=>[m.id,m.name])],'');
  candidates.onchange=()=>{existing.value=candidates.value;};fields.append(label('Related project',candidates));
 }
 const distinct=input('checkbox');
 if(item.matches.length){
  const verify=node('label',null,'ds-check');verify.append(distinct,'I checked these potential matches and this is a separate project.');
  inbox.append(verify);
 }
 const status=node('p',null,'land-banner');status.setAttribute('role','alert');status.hidden=true;
 const buttons=node('div',null,'ds-actions');
 inbox.append(fields,check,label('Existing project ID or name if duplicate',existing),status,buttons);
 if(item.stale){status.hidden=false;status.textContent='Review paused until this record is available again.';return;}
 async function save(decision){
  if(decision==='approved'){
   if(!parse(true))return;
   if(pts.length<(line()?2:1)){
    status.hidden=false;status.textContent=suggestion?'Use the suggested line or draw a location before approving.':'Draw a location or enter verified coordinates before approving.';return;
   }
  }
  const changes={category:category.value,limits:limits.value,url:url.value,start:start.value,finish:finish.value,
   geometry:{type:mode.value,coordinates:line()?pts:pts[0]},verified:checked.checked,distinct:distinct.checked,
   existing:existing.value,recheck:recheck.value};
  const controls=buttons.querySelectorAll('button');controls.forEach(b=>b.disabled=true);
  try{
   const next=await reviewReport({id:item.id,version:item.version,revision:item.revision,state:decision,changes});
   if(ticket!==id||!active)return;
   apply(next);list((shared?'Saved to shared review · ':'Saved locally · ')+item.name+' · '+decision,
    decision==='approved'?next.items.find(i=>i.id===item.id):null);
  }catch(e){status.hidden=false;status.textContent=e.message;controls.forEach(b=>b.disabled=false);}
 }
 for(const [key,title] of [['approved',shared?'Approve privately':'Approve for admin map'],['duplicate','Mark duplicate'],['deferred','Defer'],['rejected','Reject']])if(!item.publication?.project||key==='approved')buttons.append(action(title,()=>save(key),key==='approved'));
 if(item.publication?.project)inbox.append(node('p','Save any revised approval, then publish changes to update the public version. Unpublish before deferring, rejecting or marking a duplicate.'));
}
window.TracksideSourceAdmin={
 sync(value){
  active=value;dashboard.hidden=!active;inbox.hidden=!active||!enabled;
  if(!active){expanded.clear();returnTo='';ticket++;current='';query=scope=locationFilter='';state='pending';page=0;closeMap();report=null;inbox.replaceChildren();dashboard.replaceChildren();land()?.setDiscoveries([]);}
 },
 select(id){
  const next=active&&[inbox.id,dashboard.id].includes(id)?id:'';
  if(current===next)return;
  ticket++;closeMap();current=next;
  if(next)void load();
 }
};
})();
