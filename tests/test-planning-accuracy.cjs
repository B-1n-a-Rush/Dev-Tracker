const assert = require('node:assert/strict');
const {test} = require('node:test');
const runtimeFile = require('./helpers/runtime-file.cjs');
const land = require(runtimeFile('trackside-land-core.js'));
const dates = require(runtimeFile('trackside-infrastructure-dates.js'));
const shape = require(runtimeFile('trackside-shape-data.js'));
const local = require(runtimeFile('trackside-bus-core.js'));
const capital = require(runtimeFile('trackside-coordination-core.js'));
const area = require(runtimeFile('trackside-area-core.js'));
const walk = require(runtimeFile('trackside-walk-core.js'));
const sources = require(runtimeFile('trackside-infrastructure-sources.js'));
const today = Date.UTC(2026,11,20);
const properties = row => shape.infrastructure([row],[],null).features[0].properties;

test('Project dates stay available for context without creating overdue work or GIS construction dates', () => {
  for (const source of sources.filter(s => ['splost','watershed'].includes(s.kind))) {
    const row = land.infrastructure({properties:{
      projName:'Rockland Road Roundabout',projNumber:'1J.1',DateStart:'2024-01-01',DateFinish:'2026-01-04'
    }}, source);
    const fields = properties(row);
    assert.equal(fields.project_start,'2024-01-01');
    assert.equal(fields.project_finish,'2026-01-04');
    assert.equal(fields.construction_start,null);
    assert.equal(fields.construction_finish,null);
    assert.equal(dates.matchesFilter(row,'overdue',today),false);
    assert.equal(dates.endpointLabel(row,'finish'),'Not published');
    assert.equal(capital.projectWindow(row).kind,'unknown');
    assert.equal(local.phases(row)[0].kind,'unknown');
    const reviewed = dates.apply(row,{construction_finish:'2026-12-19',finish_certainty:'estimated'});
    assert.equal(properties(reviewed).project_finish,'2026-01-04');
    assert.equal(properties(reviewed).construction_finish,'2026-12-19');
    assert.equal(properties(reviewed).construction_start,null);
    assert.equal(dates.matchesFilter(reviewed,'overdue',today),true);
  }
});

test('The local and capital screens and GIS share the eligible fields for each source', () => {
  for (const source of sources) {
    const row = {id:'fixture',source,name:'Sample',start:'2025-02',finish:'2027-09',raw:{}};
    if (source.kind==='fulton') row.raw.estimated_start_date_for=row.start;
    if (source.kind==='utility-permit') row.permit={number:'1'};
    if (['splost','watershed'].includes(source.kind)) {
      row.raw={DateStart:row.start,DateFinish:row.finish,CONSTRUCTION_START_DATE:'2026-11',CONSTRUCTION_COMPLETION_DATE:'2027-03'};
    }
    const fields=properties(row),bus=local.phases(row)[0],work=capital.projectWindow(row);
    if (row.permit) {
      assert.equal(fields.permit_start,row.start);
      assert.equal(fields.permit_end,row.finish);
      assert.equal(bus.timing_scope,'permit');
      assert.equal('construction_start' in fields,false);
      continue;
    }
    if (source.kind==='fulton') {
      assert.equal(fields.project_start,row.start);
      assert.equal(fields.construction_start,null);
      assert.equal(fields.construction_finish,row.finish);
    }
    for (const key of ['start','finish']) {
      const actual=fields['construction_'+key];
      assert.equal(actual,bus[key],source.id);
      assert.equal(actual,work[key]?.raw??null,source.id);
    }
  }
});

test('Walk housing counts individual phases once and keeps parent and unknown totals distinct', () => {
  const district={id:'regional-19',name:'Centennial Yards',residentialUnits:2000};
  const phase={id:'regional-16',name:'The Mitchell',residentialUnits:304};
  const unknown={id:'unknown',projectType:'Residential'};
  assert.deepEqual(area.walkHousing([phase]),{units:304,notes:[]});
  assert.equal(area.walkHousing([district]).units,null);
  const segment={coordinates:[[-84.4,33.7],[-84.399,33.7]],t0:0,t1:1,edge:{a:'start',forward:true,meters:93}};
  const resultPath={dist:new Map([['start',0]]),budget:720,segments:[segment]};
  const pins=walk.projectAccess(resultPath,[district,phase].map((project,index)=>({
    ...project,lng:-84.4+index*0.0005,lat:33.7
  }))).filter(entry=>entry.kind==='near_reachable_path').map(entry=>entry.project);
  assert.deepEqual(pins.map(pin=>pin.name),['Centennial Yards','The Mitchell']);
  assert.equal(area.walkHousing(pins).units,304);
  assert.equal(pins.length,2);
  const rows=[district,phase,phase,unknown,{id:'old',status:'Canceled',residentialUnits:200}];
  const result=area.walkHousing(rows);
  assert.equal(result.units,304);
  assert.equal(result.units,area.summarize(rows).units);
  assert.match(result.notes[0],/Centennial Yards.*2,000 homes district-wide.*excluded/);
  assert.match(result.notes[1],/1 housing project has no reported home count/);
  assert.equal(area.walkHousing([district,unknown]).units,null);
  assert.equal(area.walkHousing([{...unknown,metadata:{reported_residential_units:0}}]).units,0);
});
