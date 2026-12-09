
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {test} = require('node:test');
const runtimeFile = require('./helpers/runtime-file.cjs');

function client({signedIn = true, range = '0-0/208', status = 200, body = '{}'} = {}) {
  const now = Date.now();
  const session = {access_token:'fixture',expires_at:Math.floor(now/1000)+1200,
    trackside_started_at:now,trackside_last_activity_at:now,user:{id:'fixture'}};
  const calls = [], events = [];
  const context = {
    URL, URLSearchParams, Date, JSON, CustomEvent,
    setTimeout:()=>0, clearTimeout(){},
    dispatchEvent:event=>events.push(event),
    TRACKSIDE_SUPABASE_CONFIG:{url:'https://fixture.supabase.co',publishableKey:'fixture',syncEnabled:true},
    localStorage:{getItem:()=>signedIn ? JSON.stringify(session) : null, setItem(){}, removeItem(){}},
    fetch:async(url,options)=>{
      calls.push({url,options});
      return {ok:status < 400,status,headers:new Headers(range ? {'content-range':range} : {}),
        text:async()=>options.method==='HEAD'?'':body};
    }
  };
  context.window=context;
  vm.runInNewContext(fs.readFileSync(runtimeFile('supabase-data.js'),'utf8'),context);
  return {api:context.tracksideSupabase,calls,events};
}

test('The review badges request authenticated exact counts for only the pending queues', async () => {
  const {api,calls} = client();
  for (const [section,path,field] of [
    ['adminProposals','project_change_proposals','status'],
    ['adminInfrastructureReview','infrastructure_source_findings','decision'],
    ['adminReports','project_information_reports','status'],
    ['adminNewsReview','project_news_articles','review_status']
  ]) {
    assert.equal(await api.countAdminReviewQueue(section),208);
    const {url,options}=calls.at(-1);
    const parsed=new URL(url);
    assert.equal(parsed.pathname,'/rest/v1/'+path);
    assert.equal(parsed.searchParams.get(field),'eq.pending');
    assert.equal(parsed.searchParams.get('select'),'id');
    assert.equal(options.method,'HEAD');
    assert.equal(options.headers.Authorization,'Bearer fixture');
    assert.equal(options.headers.Prefer,'count=exact');
  }
  await assert.rejects(api.countAdminReviewQueue('toString'),/Unknown review queue/);
  assert.equal(calls.length,4);
});

test('An unavailable count differs from zero and signed-out clients make no queue request', async () => {
  assert.equal(await client({range:null}).api.countAdminReviewQueue('adminProposals'),null);
  assert.equal(await client({range:'*/0'}).api.countAdminReviewQueue('adminProposals'),0);
  assert.equal(await client({range:'0-0/*'}).api.countAdminReviewQueue('adminProposals'),null);
  const signedOut=client({signedIn:false});
  await assert.rejects(signedOut.api.countAdminReviewQueue('adminProposals'),/Admin sign-in required/);
  assert.equal(signedOut.calls.length,0);
});

test('Only a successful review triggers an update to that queue badge', async () => {
  const success=client();
  await success.api.reviewChangeProposalFields(12,['status'],[]);
  await success.api.reviewProjectNewsArticle(28,'reject');
  await success.api.reviewProjectSubmission(14,'dismissed','Duplicate report');
  await success.api.publishInfrastructureSourceDates('f'.repeat(64),0,'Verified',{infrastructure_id:'atl-capital:4114'},null);
  assert.deepEqual(success.events.map(event=>event.detail.section),
    ['adminProposals','adminNewsReview','adminReports','adminInfrastructureReview']);
  const stale=client({status:409,body:'{"message":"Finding changed"}'});
  await assert.rejects(stale.api.publishInfrastructureSourceDates('f'.repeat(64),0,'',{},null),/Finding changed/);
  assert.equal(stale.events.length,0);
});

test('Removing manual infrastructure dates preserves a reviewed phase and its provenance', async () => {
  const phase = {reviewed_phase:'Engineering/Design',phase_source_url:'https://example.gov/phase'};
  const baseline = {...phase,updated_at:'2026-12-09T18:00:00.000Z'};
  const {api,calls} = client({body:JSON.stringify([{...phase,construction_start:null,construction_finish:null}])});
  const result = await api.removeInfrastructureDates('atl-capital:4114',baseline);
  assert.equal(result.reviewed_phase,phase.reviewed_phase);
  assert.equal(result.phase_source_url,phase.phase_source_url);
  const {url,options} = calls.at(-1);
  assert.equal(options.method,'PATCH');
  assert.equal(new URL(url).searchParams.get('updated_at'),'eq.'+baseline.updated_at);
  const fields = JSON.parse(options.body);
  assert.equal(fields.construction_start,null);
  assert.equal(fields.construction_finish,null);
  assert.equal(fields.reviewed_phase,undefined);
  assert.equal(await api.removeInfrastructureDates('atl-capital:4114',{updated_at:baseline.updated_at}),null);
  assert.equal(calls.at(-1).options.method,'DELETE');
});
