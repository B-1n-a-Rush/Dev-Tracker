/* Shared development figures for the Explore list, area profiles and briefs. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.TracksideAreaCore=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const stages=['Planning','Construction','Complete'];
function inactive(status){return status==='Canceled'||status==='Postponed';}
function developmentStatus(project){
 const source=project.source_status||project.sourceStatus;
 const value=String(project.status||source).trim().toLowerCase();
 if(/^cancell?ed$/.test(value))return 'Canceled';
 if(value==='postponed')return 'Postponed';
 if(value.includes('construct')||value==='active')return 'Construction';
 if(value.includes('complete')||value==='open'||value==='built')return 'Complete';
 return 'Planning';
}
const activeStageOrder=new Map([['Construction',0],['Planning',1],['Complete',2]]);
const scopes={
 'centennial-yards':{kind:'master-plan',program:'Centennial Yards'},
 'regional-19':{kind:'master-plan',program:'Centennial Yards'},
 'regional-16':{kind:'phase',program:'Centennial Yards'},
 'regional-29':{kind:'phase',program:'Centennial Yards'}
};
// Reviewed against the Centennial Yards developer's district and building descriptions.
const centennialSource='https://centennialyards.com/about/';
const garsonSource='https://www.pennrose.com/news-views/news/2026/atlanta-beltline-pennrose-and-radiant-development-partners-break-ground-on-overlook-at-garson/';
const number=value=>Number(value).toLocaleString('en-US');
function count(value){
 if(value===undefined||value===null||String(value).trim()===''||typeof value==='boolean')return null;
 const n=Number(value);
 return Number.isSafeInteger(n)&&n>=0?n:null;
}
function http(value){
 try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)?url.href:'';}catch{return '';}
}
function scope(project){
 const meta=project.metadata||{},known=Object.hasOwn(scopes,project.id)?scopes[project.id]:null;
 const kind=['master-plan','phase','standalone'].includes(meta.program_scope)?meta.program_scope:known?.kind||'';
 const program=String(meta.parent_program||known?.program||'').trim();
 return {kind,program,source:known?centennialSource:''};
}
function housing(project){
 const n=count(project.residentialUnits);
 if(n>0)return n;
 return count(project.metadata?.reported_residential_units)===0?0:null;
}
function affordability(project){
 const value=project.metadata?.affordability;
 if(!Object.hasOwn(project.metadata||{},'affordability')&&project.id==='overlook-garson'&&housing(project)===130){
  return {units:130,levels:'50%, 60% and 80% of area median income (AMI)',source:garsonSource};
 }
 const source=http(value?.source_url),units=count(value?.units),total=housing(project);
 const levels=typeof value?.levels==='string'?value.levels.trim():'';
 if(!source||(units===null&&!levels))return null;
 return {units:total===null||units<=total?units:null,levels,source};
}
function housingRelevant(project){
 return housing(project)!==null||String(project.projectType||'').toLowerCase()==='residential'||
  [project.projectType,...(project.subtypes||[])].some(type=>/^(residential|mixed[ -]use)$/i.test(type||''))||
  /\b(?:housing|homes|apartments|townhomes|condos|residences)\b/i.test(project.program||'');
}
function summarize(input,getStatus=project=>project.status){
 const unique=new Map();
 for(const project of input)if(project?.id&&!unique.has(project.id))unique.set(project.id,project);
 const rows=[...unique.values()].map(project=>{
  const {kind,program,source}=scope(project);
  return {project,status:getStatus(project),units:housing(project),relevant:housingRelevant(project),kind,program,source};
 });
 const totals={units:0,known:0,unknown:0,nonHousing:0,hotel:0,retail:0,commercial:0,medical:0,inactive:[],masterPlans:[],rows,stages:{}};
 for(const status of stages)totals.stages[status]={rows:[],units:0,known:0,unknown:0};
 for(const row of rows){
  if(inactive(row.status)){totals.inactive.push(row);continue;}
  if(row.kind==='master-plan'){totals.masterPlans.push(row);continue;}
  const stage=totals.stages[row.status];
  if(stage)stage.rows.push(row);
  if(row.units!==null){
   totals.units+=row.units;totals.known++;
   if(stage){stage.units+=row.units;stage.known++;}
  }else if(row.relevant){
   totals.unknown++;
   if(stage)stage.unknown++;
  }else totals.nonHousing++;
  const p=row.project;
  totals.hotel+=count(p.hotelUnits)||0;
  totals.retail+=count(p.retailSpaceSqFt)||0;
  totals.commercial+=count(p.commercialSpaceSqFt)||0;
  totals.medical+=count(p.medicalSpaceSqFt)||0;
 }
 return totals;
}
function walkHousing(projects){
 const {known,units,unknown,masterPlans}=summarize(projects);
 const notes=masterPlans.map(row=>row.project.name+' · '+(row.units===null?'district total unknown':number(row.units)+' homes district-wide')+' · excluded from the individual project total.');
 if(unknown)notes.push(number(unknown)+(unknown===1?' housing project has':' housing projects have')+' no reported home count.');
 return {units:known?units:null,notes};
}
function projectScale(project){
 const units=housing(project),aff=affordability(project),{kind}=scope(project);
 if(units!==null)return [number(units),aff?.units===units&&units>0?'affordable homes':'homes',kind==='master-plan'?'· district-wide':kind==='phase'?'· individual phase':''].filter(Boolean).join(' ');
 for(const [key,suffix] of [['hotelUnits','hotel rooms'],['retailSpaceSqFt','sq ft retail'],['commercialSpaceSqFt','sq ft commercial'],['medicalSpaceSqFt','sq ft medical']]){
  const value=count(project[key]);
  if(value>0)return number(value)+' '+suffix+(kind==='master-plan'?' · district-wide':'');
 }
 return '';
}
function orderedProjects(projects,order,{updated=()=>0,distance=()=>Infinity,status=project=>project.status}={}){
 if(!['active','name','updated','distance','homes'].includes(order))return projects;
 const byName=(a,b)=>String(a.name).localeCompare(String(b.name));
 if(order==='name')return projects.slice().sort(byName);
 const byUpdated=(a,b)=>(updated(b)||0)-(updated(a)||0);
 const stageRank=project=>activeStageOrder.get(status(project))??activeStageOrder.size;
 const compare=order==='active'?(a,b)=>stageRank(a)-stageRank(b)||byUpdated(a,b):
  order==='updated'?byUpdated:
  order==='distance'?(a,b)=>distance(a)-distance(b):(a,b)=>(housing(b)??-1)-(housing(a)??-1);
 return projects.slice().sort((a,b)=>compare(a,b)||byName(a,b));
}
function projectAreaLabel(project,{stations,stationRadiusMeters,distance,nearestCorridor}){
 const fallback='MARTA service area';
 const coordinates=[project.lat,project.lng];
 if(coordinates.some(value=>value==null||String(value).trim()===''))return fallback;
 const point=coordinates.map(Number);
 if(!Number.isFinite(point[0])||!Number.isFinite(point[1])||Math.abs(point[0])>90||Math.abs(point[1])>180)return fallback;
 const recorded=String(project.area||'').trim().replace(/\s+/g,' ').replace(/\bstation station\b/ig,'Station').toLowerCase();
 let nearest='',limit=stationRadiusMeters;
 for(const [name,lat,lng] of stations){
  const meters=distance(point,[lat,lng]);
  if(meters>stationRadiusMeters)continue;
  const label=name+' Station Area';
  if(label.toLowerCase()===recorded)return label;
  if(!nearest||meters<limit){nearest=label;limit=meters;}
 }
 return nearest||nearestCorridor(project)||fallback;
}
function matchesRouteSelection(corridor,bus,mode){
 if(corridor===null)return bus!==false;
 if(bus===null)return corridor;
 return mode==='both' ? corridor&&bus : corridor||bus;
}
return {stages,developmentStatus,inactive,count,http,housing,affordability,scope,summarize,walkHousing,projectScale,orderedProjects,projectAreaLabel,matchesRouteSelection};
});
