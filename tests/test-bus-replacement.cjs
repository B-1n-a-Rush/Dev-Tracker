const test = require('node:test');
const assert = require('node:assert/strict');
const { prepare, hash } = require('../scripts/prepare-local-bus.cjs');
const { sitesForNetwork } = require('../trackside-sr2t-core.js');
const bus = require('../trackside-bus-core');
const proximity = require('../trackside-bus-proximity');
const shapes = require('../trackside-shape-data');
const walking = require('../trackside-walk-core');
const ref = require('../trackside-bus-mode-reference.json');

async function fixture(id, x, name = '78 Cleveland Avenue') {
  const data = {
    schema: 1, network_key: 'remix:' + id, map_name: 'network ' + id,
    routes: [{ line_id: id, line_name: name, line_color: '#012345' }],
    directions: [{ line_id: id, dir_id: 'direction-' + id, properties: { line_id: id },
      geometry: { type: 'MultiLineString', coordinates: [[[x, 33.7], [x, 33.71]]] } }],
    stops: [{ stop_id: '001', stop_name: 'First', geometry: { type: 'Point', coordinates: [x, 33.7] } }],
    relationships: [1, 2].map(n => ({ record_id: String(n), dir_id: 'direction-' + id, stop_id: '001', distfeet: n }))
  };
  return { data, fingerprint: await hash(data), network_key: data.network_key };
}

test('Changed source IDs retain the watch key while replacing geometry, directions, served stops and GIS records', async () => {
  const before = await fixture('old', -84.4), after = await fixture('new', -84.5);
  const version = await prepare(before, after);
  const { data } = version;
  assert.equal(await hash(data), version.fingerprint);
  assert.notEqual(version.fingerprint, before.fingerprint);
  assert.equal(data.previous_fingerprint, before.fingerprint);
  assert.equal(data.source_fingerprint, after.fingerprint);
  assert.equal(version.counts.repeatVisits, 1);
  assert.equal(after.data.routes[0].line_id, 'new');
  assert.equal(data.directions[0].properties.line_id, 'new');
  const [profile] = proximity.fromImportedNetwork(version, ref);
  assert.equal(profile.id, 'old');
  assert.equal(profile.number, '78');
  assert.equal(profile.name, '78 Cleveland Avenue');
  assert.deepEqual(profile.alignments, [after.data.directions[0].geometry]);
  assert.equal(proximity.nearestStop(bus.project([-84.4, 33.7]), profile.stops), null);
  assert.equal(proximity.nearestStop(bus.project([-84.5, 33.7]), profile.stops).stop.id, '001');
  const index = bus.buildIndex(data, ref);
  const hits = bus.screen(index, [{ id: 'work', name: 'Work', geometry: data.stops[0].geometry }], { route: 'old' });
  assert.equal(hits.findings[0].alignments[0].dir_id, 'direction-new');
  assert.deepEqual(hits.findings[0].stop_ids, ['001']);
  assert.deepEqual(walking.localBusStops(data, index.routes)[0].routes, ['78']);
  const [lines, stops] = shapes.localBus(version, index.routes);
  assert.equal(lines.features[0].properties.line_id, 'old');
  assert.equal(lines.features[0].properties.source_line_id, 'new');
  assert.equal(lines.tables[1].rows[0].line_id, 'old');
  assert.deepEqual(stops.features[0].geometry, after.data.stops[0].geometry);
});

test('Stop links require the previous version, confirmed match, identical ID and name', async () => {
  const old = await fixture('old', -84.4);
  const version = await prepare(old, await fixture('new', -84.4001));
  const link = { match_status: 'matched', stop_id: '001', stop_name: 'First', coordinates: [-84.4,33.7],
    network_fingerprint: old.fingerprint };
  const site = { profile: { stops: [link, { ...link, stop_id: 'missing' }, { ...link, stop_name: 'Other' },
    { ...link, match_status: 'unmatched' }, { ...link, network_fingerprint: 'unrelated' }] } };
  const [current, removed] = sitesForNetwork([site, { ...site, removed_at: '2026-11-21' }], version);
  const stops = current.profile.stops;
  assert.deepEqual(stops[0].coordinates, [-84.4001,33.7]);
  assert.equal(stops[0].network_fingerprint, version.fingerprint);
  assert.deepEqual(stops.slice(1,4).map(s => s.match_status), ['needs_review','needs_review','unmatched']);
  assert.equal(stops[1].coordinates, undefined);
  assert.equal(stops[2].coordinates, undefined);
  assert.deepEqual(sitesForNetwork([current], version), [current]);
  assert.equal(stops[4].network_fingerprint, 'unrelated');
  assert.equal(removed.profile.stops[0].network_fingerprint, old.fingerprint);
  assert.deepEqual(link.coordinates, [-84.4,33.7]);
});

test('An altered payload, unknown service or missing stop cannot silently switch a route', async () => {
  const old = await fixture('old', -84.4), next = await fixture('new', -84.5);
  await assert.rejects(prepare(old, await fixture('new', -84.5, '78 Different route')), /Missing|changed/);
  next.data.stops[0].stop_name = 'Edited';
  await assert.rejects(prepare(old, next), /fingerprint/);
  next.data.relationships[0].stop_id = 'wrong';
  await assert.rejects(prepare(old, next), /endpoint/);
});
