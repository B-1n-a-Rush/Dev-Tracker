// Stage a replacement network without writing to the shared Tracker database.
const fs = require('node:fs/promises');
const path = require('node:path');
const importer = require('../trackside-bus-import');
const bus = require('../trackside-bus-core');
const reference = require('../trackside-bus-mode-reference.json');

const output = path.resolve(__dirname, '../work/local-bus-preview');
const hash = data => importer.digest(importer.canonical(data));

function localRoutes(bundle) {
  const routes = bus.routes(bundle.data, reference, bundle.mode_overrides).filter(r => r.mode === 'local_bus');
  const byName = new Map(routes.map(r => [r.line_name, r.line_id]));
  if (!routes.length || routes.length !== byName.size) throw Error('Missing or ambiguous local routes.');
  return byName;
}

async function prepare(previous, source) {
  for (const version of [previous, source]) {
    importer.validate(version.data);
    if (await hash(version.data) !== version.fingerprint) throw Error('Network fingerprint mismatch.');
  }
  const before = localRoutes(previous), after = localRoutes(source);
  // Only continue a one-to-one replacement. A rename, split or genuinely new
  // service needs an explicit decision about existing shares and watches.
  if (after.size !== source.data.routes.length || after.size !== before.size ||
      [...after.keys()].some(name => !before.has(name))) {
    throw Error('Route set changed. Review service names and modes before assigning existing Tracker IDs.');
  }
  const ids = new Map([...after].map(([name, id]) => [id, before.get(name)]));
  const data = {
    ...source.data,
    previous_fingerprint: previous.fingerprint,
    source_fingerprint: source.fingerprint,
    routes: source.data.routes.map(r => ({
      ...r, line_id: ids.get(r.line_id), properties: { source_line_id: r.line_id }
    })),
    directions: source.data.directions.map(d => ({ ...d, line_id: ids.get(d.line_id) }))
  };
  // Original Remix map, direction, stop and relationship data remain intact,
  // including the source line ID in each direction's original DBF properties.
  const counts = importer.validate(data);
  const index = bus.buildIndex(data, reference);
  if (new Set(data.directions.map(d => d.line_id)).size !== after.size ||
      new Set(data.relationships.map(r => r.dir_id)).size !== data.directions.length ||
      index.stops.all.length !== data.stops.length) throw Error('Unserved routes, directions or stops found.');
  return { ...source, data, counts, fingerprint: await hash(data) };
}

async function stage(archivePath, baselinePath) {
  const source = await importer.parseZip(await fs.readFile(archivePath), path.basename(archivePath));
  const previous = JSON.parse(await fs.readFile(baselinePath, 'utf8'));
  const result = await prepare(previous, source);
  await fs.mkdir(output, { recursive: true });
  const filename = path.join(output, 'network.json');
  await fs.writeFile(filename + '.tmp', JSON.stringify(result));
  await fs.rename(filename + '.tmp', filename);
  console.log('Staged locally', result.map_name, result.counts, result.fingerprint);
}

if (require.main === module) stage(...process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
module.exports = { prepare, output, hash };
