const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const { harness } = require('./helpers/bus-dom.cjs');
const runtimeFile = require('./helpers/runtime-file.cjs');

function setup(retrieve) {
  const { context, registry, fixture } = harness({ enableParcels: false });
  const elements = registry.get('mapLayersPanel').constructor.prototype;
  let open = false, checkDrawer;
  const shell = {classList: {contains: key => key === 'detail-open' && open}};
  elements.closest = function (selector) { return selector === '.shell' ? shell : this; };
  elements.contains = () => false;
  Object.defineProperty(elements, 'dataset', {get() { return this._dataset ??= {}; }});
  const layers = new Set();
  Object.assign(context.map, {
    addLayer: layer => layers.add(layer),
    removeLayer: layer => layers.delete(layer),
    hasLayer: layer => layers.has(layer)
  });
  Object.assign(context, {
    MutationObserver: class {
      constructor(callback) { this.callback = callback; }
      observe(target) { if (target === shell) checkDrawer = this.callback; }
    },
    clearProjectSelection() {},
    setDetailDrawerOpen(value) { open = value; },
    Event: class {}, CustomEvent: class {}, dispatchEvent() {},
    TracksideDataStatusCore: require(runtimeFile('trackside-data-status-core.js')),
    TracksideInfrastructureDates: require(runtimeFile('trackside-infrastructure-dates.js')),
    TracksideInfrastructureSources: require(runtimeFile('trackside-infrastructure-sources.js')).filter(s => s.kind === 'atlanta' || (retrieve && s.id === 'dk-splost-points')),
    TracksideInfrastructureCache: retrieve && {
      ...require(runtimeFile('trackside-infrastructure-cache.js')),
      retrieve: source => retrieve(source, fixture),
      async prepare() {} // Isolate the in-memory fallback from prior browser sessions.
    },
    TracksideAtlantaReviewed: {features: [fixture]}
  });
  vm.runInContext(fs.readFileSync(runtimeFile('trackside-land.js'), 'utf8'), context);
  return {
    land: context.TracksideLand, toggle: registry.get('layerInfrastructure'), registry,
    open: () => registry.get('browseInfrastructure').click(),
    close() { context.setDetailDrawerOpen(false); checkDrawer(); },
    drawn: () => [...layers].flatMap(layer => layer.items).map(item => item.data?.geometry).filter(Boolean)
  };
}

test('Public infrastructure repairs a checked switch with no attached layer, even with cached data', async () => {
  const view = setup();
  await view.land.loadInfrastructure();
  assert.equal(view.land.screenedRows.length, 1);
  assert.equal(view.drawn().length, 0);
  view.toggle.checked = true;
  for (let i = 0; i < 2; i++) {
    await view.open();
    assert.deepEqual(view.drawn(), [view.land.screenedRows[0].geometry]);
    view.close();
    assert.equal(view.toggle.checked, false);
    assert.equal(view.drawn().length, 0);
  }
});

test('A layer explicitly enabled in Layers stays visible after closing the tool', async () => {
  const view = setup();
  view.toggle.checked = true;
  await view.toggle.fire('change');
  await view.land.loadInfrastructure();
  await view.open();
  view.close();
  assert.equal(view.toggle.checked, true);
  assert.equal(view.drawn().length, 1);
});

test('Direct opening starts the load and leaving during loading does not restore an unwanted layer', async () => {
  const view = setup();
  view.land.showInfrastructure();
  assert.equal(view.land.mapLayerStatus.loading, true);
  view.close();
  await view.land.loadInfrastructure();
  assert.equal(view.drawn().length, 0);
  view.land.showInfrastructure();
  assert.equal(view.drawn().length, 1);
});

test('The public map shows missing and retained sources beside the count and recovers without duplicates', async () => {
  let mode = 'offline';
  const view = setup(async (source, fixture) => {
    if (source.kind === 'atlanta') {
      if (mode === 'offline') throw Error('Unavailable');
      return { features: [fixture], truncated: mode === 'partial' };
    }
    return { features: [{...fixture, properties: {
      projName: 'Rockland Road Roundabout', projNumber: '1J.1', projType: 'Intersection',
      DateFinish: '2026-01-04'
    }}] };
  });
  const banner = view.registry.get('infraSourceNotice');
  const retry = banner.children.find(child => child.textContent === 'Retry sources');
  const refresh = async next => {
    mode = next;
    await retry.click();
    await view.land.loadInfrastructure();
  };
  view.land.showInfrastructure();
  await view.land.loadInfrastructure();
  assert.equal(banner.hidden, false);
  assert.match(banner.textContent, /1 mapped.*Atlanta.*unavailable/);
  assert.doesNotMatch(banner.textContent, /saved/);
  const cards = view.registry.get('infrastructureList').textContent;
  assert.match(cards, /Rockland Road Roundabout.*No construction dates published/);
  assert.doesNotMatch(cards, /overdue|finish is in the past/i);
  await refresh('live');
  assert.equal(banner.hidden, true);
  assert.equal(view.land.coverageWarning, '');
  assert.equal(view.drawn().length, 2);
  await refresh('offline');
  assert.equal(banner.hidden, false);
  assert.match(banner.textContent, /2 mapped.*Atlanta.*showing records saved \w+ \d+, \d{4}/i);
  assert.equal(view.drawn().length, 2);
  await refresh('partial');
  assert.match(banner.textContent, /Atlanta.*incomplete/);
  await refresh('live');
  assert.equal(banner.hidden, true);
  assert.equal(view.land.screenedRows.length, 2);
  assert.equal(new Set(view.land.screenedRows.map(row => row.id)).size, 2);
  assert.equal(view.drawn().length, 2);
});
