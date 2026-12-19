const fs = require('node:fs');
const path = require('node:path');
const {setTimeout: wait} = require('node:timers/promises');
const {atomicWrite, runtimeFile} = require('./check-infrastructure-source.cjs');
const land = require(runtimeFile('trackside-land-core.js'));

function projectUrl(pi) {
  if (!/^[A-Z0-9]{6,7}-?$/.test(pi)) throw Error('Invalid GDOT project ID');
  return 'https://www.dot.ga.gov/applications/geopi/Pages/Dashboard.aspx?ProjectID='+pi;
}

function readPage(html, pi) {
  const text=html.replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/\s+/g,' ');
  const blocks=text.split(/\bProject ID:\s*/i).slice(1);
  if(!blocks.length||blocks.some(block=>block.split(' ')[0]!==pi))throw Error('Project ID mismatch');
  function date(block,label) {
    const part=block.split(label+':');
    if(part.length!==2)throw Error('Unexpected '+label+' field');
    const cell=part[1].match(/^\s*formatDate\(\s*['"]([^'"]*)['"]\s*\)/);
    if(!cell)throw Error('Unrecognized '+label+' field');
    if(!cell[1].trim())return null;
    const match=cell[1].match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s|$)/);
    if(!match)throw Error('Invalid '+label);
    const value=match[3]+'-'+match[1].padStart(2,'0')+'-'+match[2].padStart(2,'0');
    if(!land.dateRange(value)||+match[3]<1900||+match[3]>2200)throw Error('Invalid '+label);
    return value;
  }
  const schedules=blocks.map(block=>{
    const progress=block.match(/Construction Percent Complete:\s*([\d.]+)\s*%/i);
    if(!block.includes('Construction Percent Complete:'))throw Error('Missing progress field');
    return {notice:date(block,'Notice to Proceed Date'),scheduled:date(block,'Current Completion Date'),
      completed:date(block,'Work Completion Date'),percent:progress&&Number(progress[1])<=100?Number(progress[1]):null};
  });
  const years=[...text.matchAll(/\bCST\s*\(Construction\)\s+((?:19|20|21)\d\d)\b/gi)].map(m=>m[1]);
  const distinct=new Set(schedules.map(s=>JSON.stringify(s)));
  if(distinct.size>1)return {notice:null,scheduled:null,completed:null,percent:null,years:[],conflict:true};
  return {...schedules[0],years:[...new Set(years)].sort()};
}

// Share a bounded project-page cache across the snapshot builder and the source monitor.
// Failed pages never replace a verified record or imply a schedule was removed.
async function capturePages(ids, {folder=path.join(__dirname,'..','work','infrastructure-refresh','gdot-pages'), maxAge=18*3600000, log=()=>{}}={}) {
  const queue=[...new Set(ids)].sort(), records={}, failures=[];
  const total=queue.length;
  let next=0, done=0, backoff=0;
  async function capture(pi) {
    const url=projectUrl(pi), file=path.join(folder,pi+'.json');
    let prior;
    if(fs.existsSync(file))prior=JSON.parse(fs.readFileSync(file,'utf8'));
    if(prior?.pi===pi&&Date.now()-Date.parse(prior.checkedAt)<maxAge)return prior;
    const at=Math.max(next,backoff,Date.now());
    next=at+350;
    await wait(Math.max(0,at-Date.now()));
    const response=await fetch(url,{signal:AbortSignal.timeout(25000),redirect:'error'});
    if([429,503].includes(response.status))backoff=Date.now()+Math.max(60,Number(response.headers.get('retry-after'))||0)*1000;
    if(!response.ok)throw Error('HTTP '+response.status);
    const fields=readPage(await response.text(),pi);
    const record={pi,checkedAt:new Date().toISOString(),...fields};
    atomicWrite(file,JSON.stringify(record)+'\n');
    return record;
  }
  await Promise.all(Array.from({length:5},async()=>{
    while(queue.length){
      const pi=queue.shift();
      try{records[pi]=await capture(pi);}
      catch(e){failures.push({pi,error:e.message});}
      done++;
      if(done%50===0||done===total)log({done,total,failed:failures.length,example:failures[0]});
    }
  }));
  return {records,failures};
}

module.exports={capturePages,projectUrl,readPage};
