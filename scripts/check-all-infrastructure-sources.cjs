const fs = require('node:fs');
const path = require('node:path');
const { atomicWrite, reviewStore, runtimeFile } = require('./check-infrastructure-source.cjs');
const catalog = require(runtimeFile('trackside-infrastructure-sources.js'));
const { captureProjectPages } = require('./check-atlanta-project-pages.cjs');
const { captureRegional, projectRecord } = require('./check-regional-infrastructure-feeds.cjs');
const dates=require(runtimeFile('trackside-infrastructure-dates.js'));
const land=require(runtimeFile('trackside-land-core.js'));
const { refreshGdot } = require('./refresh-gdot-schedules.cjs');
const { writeMonitoringImport } = require('./infrastructure-review-import.cjs');

const root = path.resolve(__dirname,'..');
const sortValues = values => [...new Set(values)].sort((a,b)=>String(a??'').localeCompare(String(b??''),'en'));
const stable = value => JSON.stringify(value);

function combine(records) {
  const groups=new Map();
  for(const record of records) {
    if(!groups.has(record.id)) groups.set(record.id,[]);
    groups.get(record.id).push(record);
  }
  return [...groups].sort(([a],[b])=>a.localeCompare(b,'en')).map(([id,items])=>{
    const keys=sortValues(items.flatMap(x=>Object.keys(x.fields)));
    const fields=Object.fromEntries(keys.map(key=>[key,sortValues(items.map(item=>item.fields[key]??null))]));
    return {id,name:sortValues(items.map(x=>x.name)).join(' / '),fields};
  });
}

function differences(before, after) {
  const previous=new Map(before.map(row=>[row.id,row]));
  const current=new Map(after.map(row=>[row.id,row]));
  const items=[];
  for(const id of new Set([...previous.keys(),...current.keys()])) {
    const old=previous.get(id),next=current.get(id);
    const fields=[...new Set([...Object.keys(old?.fields??{}),...Object.keys(next?.fields??{})])];
    const changes=fields.filter(key=>stable(old?.fields[key])!==stable(next?.fields[key]))
      .map(field=>({field,before:old?.fields[field]??[],after:next?.fields[field]??[]}));
    if(old&&next&&old.name!==next.name) changes.unshift({field:'Project name',before:[old.name],after:[next.name]});
    if(!old||!next||changes.length) items.push({id,name:(next||old).name,
      kind:!old?'new':!next?'missing':'changed',changes});
  }
  return items;
}

// Re-evaluate the date boundary even if a feed did not edit its records.
// Persist the issue separately so a normal baseline doesn't look like a change.
function flagScheduleChecks(rows,old,changes,checkedAt) {
  const prior=new Map((old||[]).map(r=>[r.id,r]));
  const changed=new Map(changes.map(c=>[c.id,c]));
  const today=dates.atlantaDay(new Date(checkedAt));
  for(const row of rows){
    const f=row.fields;
    if(!Object.hasOwn(f,'Construction finish'))continue;
    const values=key=>(f[key]||[]).filter(v=>v!=null&&v!=='');
    const phase=values('Published phase')[0]||'';
    const parts=['Construction start','Construction finish','Published phase'];
    const actual=values('Work completion')[0];
    // These endpoints have already passed the feed-specific construction
    // date rules. Design dates and activity dates must never be substituted.
    const project={sourceStatus:phase,complete:land.completeStatus(phase),longRange:/^long range$/i.test(phase),
      start:values(parts[0])[0],finish:values(parts[1])[0],segmentConflict:parts.some(k=>values(k).length>1),
      ...(actual?{source:{kind:'clayton'},raw:{ActComplDate:actual}}:{})};
    const timing=dates.constructionOutlook(project,today);
    if(!timing.issue)continue;
    row.scheduleIssue=timing.issue;
    const previous=prior.get(row.id);
    if(previous?.scheduleIssue===timing.issue)continue;
    let change=changed.get(row.id);
    if(!change){
      change={id:row.id,name:row.name,kind:'changed',changes:[],scheduleOnly:true};
      changes.push(change);
    }
    change.reason=timing.reason+' '+timing.action;
    change.changes.unshift({field:'Schedule review',before:previous?.scheduleIssue?[dates.outlookLabels[previous.scheduleIssue]]:[],after:[timing.label]});
    for(const field of [...parts,'Work completion','Project page']){
      if(!values(field).length||change.changes.some(c=>c.field===field))continue;
      change.changes.push({field,before:previous?.fields[field]||[],after:f[field]});
    }
  }
}

// The Atlanta GIS checker already handles ordinary changes against the reviewed
// snapshot. Add only clock-driven checks for projects without equivalent evidence.
function atlantaScheduleChecks(features,previous,pages,gis,checkedAt){
  const source=catalog.find(s=>s.id==='atl-capital');
  const records=features.map(f=>projectRecord(f.properties,source)).filter(Boolean);
  const entry=compareSource({id:source.id,name:source.name,url:source.viewer},previous,
    {status:'fulfilled',value:{records}},checkedAt);
  const covered=new Set([...(gis?.changes||[]),...(pages?.changes||[])].map(c=>c.id));
  if(entry.changes)entry.changes=entry.changes.filter(c=>!covered.has(c.id));
  return entry;
}

function compareSource(source, previous, capture, checkedAt) {
  if(capture.status==='rejected') {
    const error=capture.reason;
    const message=[error?.message??'Check failed',error?.cause?.code].filter(Boolean).join(' · ').slice(0,500);
    return {...source,status:'failed',checkedAt,message,
      lastSuccessfulCheck:previous?.lastSuccessfulCheck??null,records:previous?.records??null,
      retainedChanges:previous?.changes??previous?.retainedChanges??[], alert:previous?.status!=='failed'||previous.message!==message};
  }
  const rows=combine(capture.value.records);
  // The city removes expired permits from its rolling inventory. Monitor the
  // feed's health without creating missing-project or construction review items.
  const permits=['atl-utility','atl-traffic'].includes(source.id);
  if(!rows.length || (!permits && previous?.records?.length>=20 && rows.length<previous.records.length*.75)) {
    return compareSource(source,previous,{status:'rejected',reason:Error('The source inventory shrank unexpectedly. Verify coverage before accepting removals.')},checkedAt);
  }
  const old=previous?.records;
  let changes=old&&!permits&&source.id!=='atl-capital'?differences(old,rows):[];
  if(!permits&&source.id!=='gdot'&&(source.id==='atl-project-pages'||catalog.some(s=>s.id===source.id)))
    flagScheduleChecks(rows,old,changes,checkedAt);
  if(source.id==='gdot'){
    // A first schedule capture is a baseline, not hundreds of new project events.
    // Already overdue schedules still need one initial review.
    const initial=rows.some(r=>Object.hasOwn(r.fields,'Schedule review'))&&!old?.some(r=>Object.hasOwn(r.fields,'Schedule review'));
    if(initial){
      const baselineFields=new Set(['Program','Funding source','Schedule review','Notice to proceed','Scheduled completion','Work completion','Construction program years']);
      changes=changes.filter(change=>{
        if(change.kind!=='changed')return true;
        change.changes=change.changes.filter(c=>!baselineFields.has(c.field));
        return change.changes.length>0;
      });
      for(const row of rows){
        if(!row.fields['Schedule review']?.[0])continue;
        const match=changes.find(c=>c.id===row.id);
        if(match?.kind==='new')continue;
        const keys=['Schedule review','Notice to proceed','Scheduled completion','Work completion'];
        const evidence=keys.map(field=>({field,before:[],after:row.fields[field]}));
        if(match)match.changes.push(...evidence);
        else changes.push({id:row.id,name:row.name,kind:'changed',changes:evidence});
      }
    }
    for(const change of changes){
      const issue=change.changes.find(c=>c.field==='Schedule review')?.after[0];
      if(issue){
        const fields=rows.find(r=>r.id===change.id)?.fields;
        const due=fields?.['Work completion']?.[0]||fields?.['Scheduled completion']?.[0];
        change.reason=issue+(due?' ('+due+')':'')+'. Verify the schedule with GDOT.';
      }
    }
  }
  return {...source,status:old?'checked':'baseline',checkedAt,lastSuccessfulCheck:checkedAt,
    sourceUpdated:capture.value.editedAt??null,count:rows.length,records:rows,
    ...(capture.value.failures?.length?{pageFailures:capture.value.failures}:{}),
    changes,recovered:previous?.status==='failed'};
}

async function capturePages() {
  const pages=await captureProjectPages();
  return {records:pages.map(page=>({
    id:page.id,name:page.title,url:page.url,fields:{
      'Construction start':page.start,'Construction finish':page.finish,'Published phase':page.phase,
      'Project page':page.url,'Date review':page.invalid?'Finish precedes start':null
    }
  }))};
}

// Scheduled checks must never replace a public map asset. Preserve the most
// recent successful contract details locally for partial page failures.
const gdotCache=path.join(root,'work','infrastructure-refresh','regional-gdot.json');
function sourceEntries() {
  const regional=catalog.filter(source=>source.kind!=='atlanta');
  for(const source of catalog) if(source.locationsUrl) regional.push({
    id:source.id+'-locations',name:source.name+' locations',kind:'fulton-location',
    url:source.locationsUrl,metadataUrl:source.locationMetadataUrl,viewer:source.viewer
  });
  return [{id:'atl-project-pages',name:'Atlanta DOT project pages',viewer:'https://atldot.atlantaga.gov/projects/',capture:capturePages},
    ...regional.map(source=>({...source,capture:source.kind==='gdot'?()=>refreshGdot({
      prior:fs.existsSync(gdotCache)?JSON.parse(fs.readFileSync(gdotCache,'utf8')):undefined
    }):()=>captureRegional(source)}))];
}

async function run() {
  const dir=path.join(root,'work','infrastructure-refresh');
  const file=path.join(dir,'regional-latest.json');
  fs.mkdirSync(dir,{recursive:true});
  const lock=path.join(dir,'regional-review.lock');
  const fd=fs.openSync(lock,'wx');
  try {
    fs.writeFileSync(fd,String(process.pid));
    const previous=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;
    if(previous&&previous.version!==1)throw Error('Regional comparison report uses an unsupported version.');
    const entries=sourceEntries();
    const existing=reviewStore();
    const results=await Promise.allSettled([existing.check(),...entries.map(source=>Promise.resolve().then(()=>source.capture()))]);
    const checkedAt=new Date().toISOString();
    const [gis,...regional]=results;
    const sources=entries.map(({id,name,viewer},i)=>compareSource({id,name,url:viewer},
      previous?.sources.find(row=>row.id===id),regional[i],checkedAt));
    const atlantaGIS=gis.status==='fulfilled'?{status:'checked',...gis.value}:{
      status:'failed',message:gis.reason.message,alert:previous?.atlantaGIS.status!=='failed'||previous?.atlantaGIS.message!==gis.reason.message
    };
    const gdot=entries.findIndex(s=>s.id==='gdot');
    if(gdot>=0&&sources[gdot].status!=='failed')atomicWrite(gdotCache,JSON.stringify(regional[gdot].value.snapshot));
    const latest=atlantaGIS.status==='checked'?existing.latest(true):null;
    const priorGIS=previous?.sources.find(row=>row.id==='atl-capital');
    if(latest?.report&&latest.report.checkedAt===atlantaGIS.checkedAt){
      sources.push(atlantaScheduleChecks(latest.snapshot.features,priorGIS,sources.find(s=>s.id==='atl-project-pages'),latest.report,checkedAt));
    }else if(priorGIS){
      sources.push({...priorGIS,status:'failed',message:'Atlanta GIS schedule check unavailable.',checkedAt,changes:[],alert:priorGIS.status!=='failed'});
    }
    const report={version:1,checkedAt,atlantaGIS,sources};
    const queueImport=writeMonitoringImport(dir,report,latest?.report);
    atomicWrite(file,JSON.stringify(report,null,2)+'\n');
    const findings=sources.flatMap(source=>(source.changes||[]).map(change=>({...change,source:source.name})));
    const counts=Object.fromEntries(['new','changed','missing'].map(kind=>[kind,findings.filter(row=>row.kind===kind).length]));
    const failures=[...(atlantaGIS.status==='failed'?[{name:'Atlanta DOT GIS',message:atlantaGIS.message,alert:atlantaGIS.alert}]:[]),
      ...sources.filter(x=>x.status==='failed').map(({name,message,alert})=>({name,message,alert}))];
    for(const source of sources)if(source.pageFailures?.length)failures.push({name:source.name,alert:true,message:source.pageFailures.length+' project pages unavailable. Previous dates retained where available.'});
    console.log(JSON.stringify({checkedAt,reportFile:file,...queueImport,coverage:sources.map(({name,status,count})=>({name,status,count})),
      atlantaGIS,counts,findings:findings.slice(0,20),failures,recovered:sources.filter(x=>x.recovered).map(x=>x.name)}));
  } finally {
    fs.closeSync(fd);
    fs.unlinkSync(lock);
  }
}

module.exports={combine,differences,compareSource,sourceEntries,atlantaScheduleChecks};
if(require.main===module)run().catch(error=>{console.error(error.message);process.exitCode=1;});
