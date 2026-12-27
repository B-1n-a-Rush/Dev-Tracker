const {test}=require('node:test');
const assert=require('node:assert/strict');
const D=require('../trackside-infrastructure-dates.js');
const catalog=require('../trackside-infrastructure-sources.js');
const {monitoringFindings}=require('../scripts/infrastructure-review-import.cjs');
const {sourceEntries,compareSource}=require('../scripts/check-all-infrastructure-sources.cjs');
const today=Date.UTC(2026,11,27);
const checkedAt='2026-12-27T15:00:00Z';
const field=(field,...after)=>({field,after,before:[]});
function finding(key,source,comparisons=[],extra={}){
  return {id:key+source,source_name:source,infrastructure_id:key,checked_at:checkedAt,kind:'changed',project_name:'Example Road',comparisons,...extra};
}

test('The scanner and queue use each map layer’s project namespace',()=>{
  const entries=sourceEntries();
  for(const s of catalog){
    if(s.kind!=='atlanta')assert.ok(entries.some(e=>e.id===s.id));
    const source={name:s.name,id:s.id,status:'checked',checkedAt,url:s.viewer||s.url,changes:[
      {id:'402',name:'Example',kind:'changed',changes:[field('Published phase','Design')]}]};
    const [row]=monitoringFindings({checkedAt,sources:[source]});
    assert.equal(row.infrastructure_id,s.group+':402',s.id);
    assert.equal(D.findingPhase(row).after[0],'Design');
    if(s.kind.endsWith('-permit')){
      const report=compareSource(s,{records:[{id:'expired',fields:{}}]},
        {status:'fulfilled',value:{records:[{id:'new',fields:{'Permit start':'2027-01'}}]}},checkedAt);
      assert.equal(report.changes.length,0);
    }
  }
  assert.ok(entries.some(e=>e.id==='fulton-tsplost-locations'));
  assert.ok(entries.some(e=>e.id==='atl-project-pages'));
});

test('Exact regional IDs and explicit map aliases group findings. Similar names, weak matches and missing IDs do not',()=>{
  const local={project:{id:'clayton-gdot:1'}};
  const uncertain={project:{id:'local:2',possibleMatches:['gdot:2']}};
  const byId=new Map([['gdot:1',local],['arc-mtp:X',local],['clayton-gdot:1',local],['gdot:2',uncertain]]);
  const rows=['clayton-gdot:1','gdot:1','arc-mtp:X','gdot:2','local:2','dk-water-lines:1','dk-water-points:1',null,null].map((key,i)=>finding(key,'feed'+i));
  const copy=JSON.stringify(rows);
  const groups=D.reviewGroups(rows,byId,today);
  assert.equal(groups.length,7);
  assert.equal(groups.filter(g=>g.members.length===3).length,1);
  assert.equal(JSON.stringify(rows),copy);
});

test('Date comparisons respect precision, multiple segments, and older checks from the same feed',()=>{
  const start=(date,source,extra={})=>finding('sandy:1',source,[field('Construction start',date)],extra);
  const checks=[start('2027-02','points'),start('2027-02-16','lines'),start('2025-10','lines',{checked_at:'2025-01-01'})];
  const [group]=D.reviewGroups(checks,null,today);
  assert.equal(group.soon,true);
  assert.equal(group.conflict,false);
  assert.equal(group.checks.filter(c=>c.earlier).length,1);
  assert.equal(D.reviewGroups([...checks,start('2027-04-01','page')],null,today)[0].conflict,true);
  const multi=finding('dk-splost:2','county',[field('Published phase','Design','Construction')]);
  assert.ok(D.reviewGroups([multi],null,today)[0].conflict);
});

test('Review priority uses incoming and current construction timing and real stop screening, independently of agency',()=>{
  const fixture=(id,date)=>finding(id,'county',[field('Construction start',date)]);
  const rows=[fixture('fulton:1',null),fixture('sandy:2','2027-03-28'),fixture('dk:3','2027-03-27'),
    fixture('gdot:4','2028-01'),fixture('city:5','2027-02'),fixture('city:5','2027-03')];
  rows[5].source_name='line inventory';
  const map=new Map([['gdot:4',{project:{id:'gdot:4'},near:{sr2t:[{id:1}]}}],
    ['city:5',{project:{id:'city:5'},near:{stops:[{id:2}]}}],
    ['fulton:1',{project:{id:'fulton:1'},timing:{group:'under-construction'}}]]);
  const groups=D.reviewGroups(rows,map,today);
  assert.equal(groups[0].key,'project:city:5');
  assert.ok(groups[0].conflict&&groups[0].stops&&groups[0].soon);
  assert.ok(groups.find(g=>g.key==='project:gdot:4').stops);
  assert.equal(groups.filter(g=>g.soon).length,3);
  assert.equal(groups.find(g=>g.key==='project:sandy:2').soon,false);
});

test('Contract dates stay labeled. Programming, permit dates, undated, inactive and incomplete work remain visible',()=>{
  const rows=[finding('gdot:11','state',[field('Notice to proceed','2027-02-09'),field('Scheduled completion','2028-04')]),
    finding('arc-mtp:1','region',[field('Construction program years','2027')]),
    finding('atl-traffic:1','city',[field('Permit start','2027-01-01')]),
    finding('clayton:1','county',[field('Published activity','2027-02-10')]),
    finding('dk:1','county',[field('Construction start','2026-11-01')]),
    finding('county:2','county',[field('Construction start','2027-01-01')])];
  const groups=D.reviewGroups(rows,new Map([['county:2',{project:{id:'county:2'},timing:{group:'inactive'}}]]),today);
  assert.equal(groups.length,6);
  assert.deepEqual(groups.filter(g=>g.soon).map(g=>g.key),['project:gdot:11']);
  assert.ok(groups[0].checks[0].notice);
  assert.deepEqual(D.findingSchedule(rows[0]),[]);
});

test('Fulton location checks link by a unique official ID only',()=>{
  const locations={id:'fulton-tsplost-locations',status:'checked',name:'Locations',url:'https://example.com/locations',checkedAt,
    changes:[{kind:'changed',id:'ALP-43',name:'Example',changes:[field('Representative location','-84,34')]}]};
  const parent={id:'fulton-tsplost',status:'checked',records:[{id:'ALP- 43'}],changes:[]};
  const get=()=>monitoringFindings({checkedAt,sources:[locations,parent]})[0].infrastructure_id;
  assert.equal(get(),'fulton-tsplost:ALP- 43');
  parent.status='failed';
  assert.equal(get(),null);
  parent.status='checked';
  parent.records.push({id:'ALP-043'});
  assert.equal(get(),null);
});
