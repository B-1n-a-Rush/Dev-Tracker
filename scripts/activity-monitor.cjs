'use strict';
// Interpret statements in notices independently of the construction schedule.
// A traffic change only concerns the access described in its own clause.
const A=require('../trackside-activity');
const D=require('../trackside-infrastructure-dates');
const land=require('../trackside-land-core');
const trafficWords=/\b(?:road(?:way)?s?|streets?|lanes?|traffic|bridges?|ramps?|highways?|detours?|avenue|drive|boulevard|parkway|freeway|intersection|interstate|hwy|rd|st|ave|blvd|pkwy|i[- ]?\d+|sr[- ]?\d+)\b/i;
const reopening=/\b(?:re[- ]?open(?:s|ed|ing)?|open(?:ed)? (?:again |back )?to traffic|traffic (?:has )?(?:resumed|(?:been |was |is )?restored)|(?:road|lane|ramp|bridge) closures? (?:has |have |is |was |were )?(?:been )?lifted|(?:lanes?|road|bridge|ramp) (?:are |is )?(?:now |back )open|all lanes are open|closures? (?:has been |was |is )?lifted)\b/i;
const closure=/\b(?:closures?|closed|detours?|traffic restrictions?|lane shifts?|will close)\b/i;
const uncertain=/\b(?:not|never|no longer|unconfirmed|unclear|denied|cancel+ed|pending|if|could|would|might|may be|has yet to|remains? closed|postpon\w*|delay\w*|reschedul\w*)\b|n['’]t\b|\?/i;
const future=/\b(?:will|plans?|planned|expects?|expected|anticipat\w*|scheduled|propos\w*|tomorrow|soon|next (?:week|month|year)|weather permitting|estimated|target\w*|set to|due to|by (?:the end|mid|late|early|jan\w*|feb\w*|mar\w*|apr\w*|may|june?|july?|aug\w*|sept?\w*|oct\w*|nov\w*|dec\w*|20\d\d))\b/i;
const continuing=/\bstill under construction\b|\b(?:work|construction|crews?|repairs?|project) (?:is |are |remains? |still )*(?:ongoing|continu\w*|under ?way|in progress|working)\b|\b(?:work|construction) (?:has )?(?:begun|started)\b/i;
const delay=/\b(?:delayed|postpon\w*|reschedul\w*|cancel+ed|on hold|suspend\w*|not (?:yet )?(?:started|begun|underway))\b/i;

function signals(n){
 const result={};
 function record(scope,kind,quote){
  const old=result[scope];
  if(old?.kind===kind)return;
  result[scope]=old?{kind:'verify',quote:(old.quote+' / '+quote).slice(0,420)}:{kind,quote:quote.slice(0,300)};
 }
 const headline=String(n.headline||'');
 const roadContext=trafficWords.test(headline);
 for(const part of [headline,n.text||'']){
  const sentences=part.split(/(?<=[.!?;])\s+|\s+(?:but|while|although|however|even though)\s+|\n+/i);
  for(const sentence of sentences){
   const s=sentence.trim();
   if(!s)continue;
   const road=trafficWords.test(s)||roadContext||/\b(?:closure|detour)s?\b/i.test(s);
   const partial=/\b(?:partial\w*|one lane|single lane|a lane|some lanes?|only|ramp|eastbound|westbound|northbound|southbound|alternating|temporar\w*|sidewalk|trail)\b/i.test(s)
    ||/\blanes?\b/i.test(s)&&!/\ball lanes\b/i.test(s);
   if(road&&/\b(?:(?:closures?|detours?|restrictions?) (?:will |have |has |be |been |are |were |was |is |now )*(?:extend\w*|continue[sd]? through)|remain[s]? closed|stay closed|extended (?:road |lane )?closure)\b/i.test(s)){
    record('traffic',/\bnot\b|cancel|may |might |propos/i.test(s)?'verify':/extend|continue[sd]? through/i.test(s)?'extended':'closed',s);
   }else if(road&&reopening.test(s)&&!/\b(?:school|office|library|store|facility|business|park|station|building) (?:has |will |is )?(?:been )?re[- ]?open/i.test(s)){
    let kind='verify';
    if(!uncertain.test(s)&&!/\b(?:yet to reopen|no plans|reopening date unknown|may reopen|before (?:it |the road )?reopened)\b/i.test(s)){
     if(future.test(s)||/\bto re[- ]?open\b/i.test(s))kind='planned';
     else if(/\bre[- ]?opened\b|\b(?:open(?:ed)? to traffic|traffic (?:has )?(?:resumed|(?:been |was |is )?restored)|now open|back open|all lanes are open|lifted)\b/i.test(s))kind=partial?'partial':'reopened';
    }
    record('traffic',kind,s);
   }

   // Require an explicit whole-project subject. Finishing paving, a phase or a
   // contract milestone cannot establish completion of the entire project.
   const finished=/\b(?:project (?:is |was |has been |had been |now |finally |successfully |officially |fully |declared )*(?:complete[d]?|finished)|(?:completed|finished) (?:the |its )?(?:[\w-]+ ){0,9}project|(?:announc\w*|confirm\w*|celebrat\w*) (?:the )?completion of (?:the )?(?:[\w-]+ ){0,9}project)\b/i.test(s);
   const possibility=/\bproject\b/i.test(s)&&/\b(?:complete[d]?|completion|finished)\b/i.test(s);
   const limited=/\b(?:phases?|stages?|segments?|portions?|sections?|partially|substantial\w*|almost|nearly|design|planning|percent|first part|remaining)\b|\d\s*%/i.test(s);
   const scheduleChange=delay.test(s)&&!/\b(?:traffic|commuters|drivers|motorists) (?:is |was |were |will be )?delayed\b/i.test(s)&&!/\b(?:avoid|expect|traffic|travel|barring|possible|potential|no|without|weather)\b.{0,25}\bdelays?\b|\b(?:not|never)\s+(?:been\s+)?(?:delayed|postponed|cancel+ed|suspended)\b/i.test(s);
   if(scheduleChange&&!reopening.test(s))record('project','delay',s);
   else if(/\b(?:work|construction|crews?|repairs?) (?:will |are expected to |is scheduled to )continue/i.test(s))record('project','continuing',s);
   else if(continuing.test(s)&&!uncertain.test(s))record('project','ongoing',s);
   else if(possibility){
    const unclear=uncertain.test(s)||limited||/\b(?:to be completed|will be complete|before completion)\b/i.test(s)&&!future.test(s);
    const status=unclear?'verify':future.test(s)?'planned':finished?'complete':'verify';
    record('project',status,s);
   }else if(/\b(?:work has ended|(?:work|paving|repairs|resurfacing) (?:is |was |has been )?completed|completed (?:repairs|work)|phase \w+ (?:is |was )?complete)\b/i.test(s)){
    record('project','verify',s);
   }
  }
 }
 return result;
}
const reviewOnly=s=>Boolean(s.traffic||s.project&&s.project.kind!=='ongoing');
function isClosure(n){
 return closure.test([n.headline,n.text].join(' '));
}

// Preserve the date precision supplied by the agency. Use the last possible
// day for finish checks and never interpret a range as confirmation.
function checkWindow(scope,window,asOf){
 const start=land.dateRange(window.start),finish=land.dateRange(window.finish);
 const recheck=A.validDate(window.recheck)?window.recheck:'';
 const now=Date.parse(asOf),day=86400000;
 const valid=!(start&&finish&&start.first>finish.last);
 let stage='';
 if(valid&&finish&&finish.last<now)stage='overdue';
 else if(valid&&finish&&finish.last<now+8*day)stage='ending';
 else if(valid&&start&&start.first>=now&&start.first<=now+30*day)stage='starting';
 else if(valid&&start&&start.first<now&&(!finish||finish.last>=now))stage='progress';
 const due=!!recheck&&recheck<=asOf;
 if(!stage&&!recheck)return null;
 return {scope,stage,due,recheck,justEnded:stage==='overdue'&&finish.last>=now-day,start:start?land.dateLabel(window.start):'',finish:finish?land.dateLabel(window.finish):'',
  limits:window.limits||'',ref:window.ref||''};
}
function plan(p,asOf,associated=[]){
 const checks=[];
 const add=c=>{if(c)checks.push(c);};
 const outlook=D.constructionOutlook(p,Date.parse(asOf));
 if(!['completed','inactive'].includes(outlook.group)&&!['schedule-conflict','completion-conflict'].includes(outlook.issue)){
  add(checkWindow('project',{...land.constructionDates(p),recheck:p.recheck,limits:p.limits},asOf));
 }
 for(const row of associated){
  const a=row.activity,e=row.evidence;
  if(row.decision==='deferred'){
   add(checkWindow('notice',{recheck:row.recheck_on,ref:row.id,limits:e.limits},asOf));
  }else if(a){
   add(checkWindow('segment',{...a,recheck:row.recheck_on||a.recheck,ref:row.id},asOf));
  }else if(e.finish&&e.closure){
   add(checkWindow('closure',{...e,ref:row.id},asOf));
  }
 }
 return checks;
}
// Include approved/deferred work limits, and time-limited closure notices even
// after a feed rotates them out. Never perpetuate a generated reminder.
function references(reports,decisions,asOf){
 const byId=new Map();
 for(const report of reports)for(const row of report.findings){
  const e=row.evidence;
  if(!e.reminder&&!e.reviewOnly&&A.validDate(e.finish)&&e.finish>=A.add(asOf,-30)&&
    (e.closure??isClosure({headline:e.limits,text:e.excerpt}))){
   byId.set(row.id,{...row,evidence:{...e,closure:true}});
  }
 }
 for(const row of decisions){
  byId.delete(row.id);
  if(['approved','deferred'].includes(row.decision)&&!row.evidence.reminder)byId.set(row.id,row);
 }
 return [...byId.values()];
}
module.exports={signals,reviewOnly,isClosure,checkWindow,plan,references};
