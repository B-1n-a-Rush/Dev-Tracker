const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const { harness } = require('./helpers/bus-dom.cjs');
const runtimeFile = require('./helpers/runtime-file.cjs');

function setup() {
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
    TracksideInfrastructureSources: require(runtimeFile('trackside-infrastructure-sources.js')).filter(s => s.kind === 'atlanta'),
    TracksideAtlantaReviewed: {features: [fixture]}
  });
  vm.runInContext(fs.readFileSync(runtimeFile('trackside-land.js'), 'utf8'), context);
  return {
    land: context.TracksideLand, toggle: registry.get('layerInfrastructure'),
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
