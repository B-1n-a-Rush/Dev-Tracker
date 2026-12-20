// Build the public outage copy from a paired export of the two county datasets.
// Usage: node scripts/build-fulton-fallback.cjs records.json locations.json <retrieved-at-ISO>
const fs = require('node:fs'), path = require('node:path');
const land = require('./check-infrastructure-source.cjs').runtimeFile;
const {joinFulton} = require(land('trackside-land-core.js'));
const keys = ['project_id','project_name_title','city','project_type','initiatve_type','current_stage_of_project',
  'estimated_start_date_for','estimated_construction','project_description','construction_firm_selected',
  'budget','lastupdate','status','link_to_external_website','local_id','primary_funding_source','projectyear'];
function build(records,locations,at) {
  if (!Number.isFinite(Date.parse(at)) || !records.length || !locations.length ||
      records.length>=6000 || locations.length>=6000) throw Error('Provide both uncapped public feeds and their retrieval time.');
  const projects = records.map(p=>Object.fromEntries(keys.filter(k=>p[k]!=null).map(k=>[k,p[k]])));
  const points = locations.map(({project_id,project_na,the_geom,editdate})=>({project_id,project_na,the_geom,editdate}));
  const features = joinFulton(projects,points);
  if (!features.some(f=>f.geometry)) throw Error('No published locations matched.');
  return {version:1,source:'fulton-tsplost',at:new Date(at).toISOString(),projects,points};
}
if(require.main===module){
  const [projects,points,at]=process.argv.slice(2);
  const copy=build(...[projects,points].map(file=>JSON.parse(fs.readFileSync(file,'utf8'))),at);
  const dest=path.join(path.dirname(land('trackside-land-core.js')),'trackside-fulton-snapshot.json');
  fs.writeFileSync(dest,JSON.stringify(copy)+'\n');
  console.log(copy.at,copy.projects.length,'projects',copy.points.length,'locations');
}
module.exports={build};
