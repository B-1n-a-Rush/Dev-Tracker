// Serve the real Tracker with a staged bus version on a separate loopback origin.
// Only tracked runtime assets and the explicit preview endpoints are readable.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { output, hash } = require('./prepare-local-bus.cjs');

const host = '127.0.0.1', port = 4217;
const root = path.resolve(__dirname, '..');
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json',
  '.geojson':'application/geo+json', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg',
  '.webp':'image/webp', '.ico':'image/x-icon', '.woff2':'font/woff2', '.txt':'text/plain' };

async function start() {
  const file = path.join(output, 'network.json');
  const bundle = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (await hash(bundle.data) !== bundle.fingerprint) throw Error('Staged network fingerprint mismatch.');
  const timestamp = fs.statSync(file).mtime.toISOString();
  const network = { ...bundle, is_active: true, local_preview: true, imported_at: timestamp, updated_at: timestamp,
    verification_note: 'Local preview only', mode_overrides: {} };
  const { data, ...metadata } = network;
  const files = new Set(execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
    .split('\0').filter(name => types[path.extname(name)] &&
      (!name.includes('/') || /^(react-ui|vendor|walk-data|workspace-assets)\//.test(name))));
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
    .replace('<title>', '<title>Local preview · ')
    .replace('id="brandDescription">A planning tool for the MARTA service area.', 'id="brandDescription">Local preview · Bus network')
    .replace(/(<script src="\.\/supabase-data\.js[^"]*"><\/script>)/, '$1<script src="/__preview/client.js"></script>');
  if (!index.includes('/__preview/client.js')) throw Error('Missing data provider hook.');
  const extra = new Map([
    ['index.html', ['text/html', index]],
    ['__preview/metadata', ['application/json', JSON.stringify(metadata)]],
    ['__preview/network', ['application/json', JSON.stringify(network)]],
    ['__preview/client.js', ['text/javascript', fs.readFileSync(path.join(__dirname, 'local-bus-preview.js'))]]
  ]);
  http.createServer((req, res) => {
    if (req.headers.host !== host + ':' + port || !['GET','HEAD'].includes(req.method)) return res.writeHead(403).end();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    try {
      const pathname = new URL(req.url, 'http://' + host).pathname;
      const name = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
      if (extra.has(name)) {
        const [type, value] = extra.get(name);
        res.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Content-Length': Buffer.byteLength(value) });
        return res.end(req.method === 'HEAD' ? undefined : value);
      }
      if (!files.has(name)) return res.writeHead(404).end();
      const asset = fs.realpathSync(path.join(root, name));
      if (!asset.startsWith(root + path.sep)) return res.writeHead(403).end();
      res.writeHead(200, { 'Content-Type': types[path.extname(asset)], 'Content-Length': fs.statSync(asset).size });
      if (req.method === 'HEAD') return res.end();
      const stream = fs.createReadStream(asset);
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    } catch { res.writeHead(404).end(); }
  }).listen(port, host, () => console.log('Local network preview http://' + host + ':' + port + '/'));
}
start().catch(error => { console.error(error.message); process.exitCode = 1; });
