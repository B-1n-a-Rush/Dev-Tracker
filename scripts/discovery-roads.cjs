'use strict';
// Read Census edges locally. Project names and staff edits never go to a geocoder.
const fs=require('node:fs'),path=require('node:path');
const {unzip}=require('../route-file-parser.js');
const {atomicWrite}=require('./check-infrastructure-source.cjs');
const edition='2025',base='https://www2.census.gov/geo/tiger/TIGER'+edition+'/EDGES/';
const counties={'13121':'Fulton','13089':'DeKalb','13063':'Clayton'};

async function roads(bytes,stem,county,include){
 const parts=await unzip(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length));
 const file=ext=>{
  const part=parts.find(p=>p.name===stem+'.'+ext);
  if(!part)throw Error('Missing road data');
  return Buffer.from(part.bytes.buffer,part.bytes.byteOffset,part.bytes.byteLength);
 };
 const dbf=file('dbf'),shp=file('shp');
 const n=dbf.readUInt32LE(4),header=dbf.readUInt16LE(8),width=dbf.readUInt16LE(10);
 if(!n||header+width*n>dbf.length||shp.readUInt32LE(32)!==3||shp.readUInt32BE(24)*2!==shp.length)throw Error('Incomplete road data');
 const fields=new Map();
 for(let i=32,pos=1;i<header-1;i+=32){
  const offset=pos,key=dbf.toString('ascii',i,i+11).replace(/\0/g,''),len=dbf[i+16];
  fields.set(key,row=>dbf.toString('latin1',row+offset,row+offset+len).trim());
  pos+=len;
 }
 const read=(row,k)=>fields.get(k)(row);
 const edges=[];
 let offset=100;
 for(let i=0;i<n;i++){
  const row=header+i*width,start=offset+8;
  offset=start+shp.readUInt32BE(offset+4)*2;
  if(offset>shp.length||shp.readUInt32BE(start-8)!==i+1)throw Error('Invalid edge index');
  if(dbf[row]===42||read(row,'ROADFLG')!=='Y')continue;
  const name=read(row,'FULLNAME');
  if(!name||!include(name))continue;
  if(shp.readUInt32LE(start)!==3||shp.readUInt32LE(start+36)!==1)continue;
  const count=shp.readUInt32LE(start+40),coords=[];
  if(count<2||start+48+count*16>offset)throw Error('Invalid centerline');
  for(let j=0;j<count;j++){
   const k=start+48+j*16,x=shp.readDoubleLE(k),y=shp.readDoubleLE(k+8);
   if(!(x>=-85.1&&x<=-83.8&&y>=33.2&&y<=34.4))throw Error('Unexpected road coordinate');
   if(!j||x!==coords.at(-1)[0]||y!==coords.at(-1)[1])coords.push([x,y]);
  }
  const from=read(row,'TNIDF'),to=read(row,'TNIDT');
  if(!from||!to||from===to||coords.length<2)continue;
  const ranges=[['LFROMADD','LTOADD'],['RFROMADD','RTOADD']].map(pair=>pair.map(k=>read(row,k)))
    .filter(pair=>pair.every(v=>/^\d+$/.test(v))).map(pair=>pair.map(Number));
  edges.push({id:read(row,'TLID'),name,county,from,to,coords,ranges});
 }
 if(offset!==shp.length)throw Error('Unmatched edge records');
 return edges;
}
async function load(dir,include){
 const edges=[],errors=[];
 for(const [code,county] of Object.entries(counties)){
  const stem='tl_'+edition+'_'+code+'_edges',zip=stem+'.zip',file=path.join(dir,zip);
  try{
   let bytes;
   if(fs.existsSync(file))bytes=fs.readFileSync(file);
   else{
    const response=await fetch(base+zip,{redirect:'error',signal:AbortSignal.timeout(45000)});
    if(!response.ok||Number(response.headers.get('content-length'))>30000000)throw Error('Download unavailable');
    bytes=Buffer.from(await response.arrayBuffer());
   }
   if(bytes.length>30000000)throw Error('Oversize road archive');
   const records=await roads(bytes,stem,county,include);
   if(!fs.existsSync(file))atomicWrite(file,bytes);
   for(const row of records)edges.push(row);
  }catch(e){errors.push(county);}
 }
 return {edges,errors,edition,base};
}
module.exports={load};
