// Compact the generated comparison-only tiles without changing graph topology.
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const C=require('../trackside-walk-core'),{unpack}=require('../trackside-walk-data');
const dir=path.resolve(process.argv[2]),root=path.join(__dirname,'..');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const entries=read(path.join(dir,'local-snapshots.json')),catalogFile=path.join(root,'walk-data/catalog.json');
const catalog=read(catalogFile),digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const write=process.argv.includes('--write'),files=new Map();
const keep=tags=>Object.fromEntries(Object.entries(tags||{}).filter(([k])=>['access','access:conditional','foot','foot:conditional','barrier','oneway:foot','crossing','bridge','tunnel','layer'].includes(k)));
function compact(values,tags){
 const subset=keep(tags);
 return Object.keys(subset).length?[...values,subset]:values;
}
if(!entries.length)throw Error('No local snapshots');
for(const entry of entries){
 if(!entry.local_bus||!/^local-\d+-\d+$/.test(entry.id)||entry.file!=='walk-data/'+entry.id+'.json'||files.has(entry.file))throw Error('Invalid local area');
 const raw=fs.readFileSync(path.join(dir,entry.file));
 if(digest(raw)!==entry.sha256)throw Error('Source file changed');
 const {data,...meta}=JSON.parse(raw);
 if(meta.id!==entry.id||meta.source_file_sha256!==catalog.corridor_extract.sha256)throw Error('Use the same verified Georgia extract as the corridor data');
 const nodes=[],ways=[];
 for(const el of data.elements){
  if(el.type==='node')nodes.push(compact([el.id,el.lon,el.lat],el.tags));
  else ways.push(compact([el.id,el.nodes,Number(el.tags.footway==='crossing')],el.tags));
 }
 const packed=JSON.stringify({...meta,encoding:'sidewalks-1',nodes,ways});
 const edges=d=>C.build(d,{sidewalksOnly:true}).edges.map(e=>[e.id,e.a,e.b,e.forward,e.backward,e.tags.footway,e.tags.bridge,e.tags.tunnel,e.tags.layer,e.meters]);
 if(JSON.stringify(edges(data))!==JSON.stringify(edges(unpack(JSON.parse(packed)).data)))throw Error('Routing changed during packing');
 files.set(entry.file,packed);
 entry.sha256=digest(packed);
}
catalog.snapshots=[...catalog.snapshots.filter(s=>!s.local_bus),...entries];
if(write){
 for(const [file,packed] of files)fs.writeFileSync(path.join(root,file),packed);
 fs.writeFileSync(catalogFile,JSON.stringify(catalog,null,2)+'\n');
}
console.log(write?'Installed':'Validated',files.size,'comparison areas');
