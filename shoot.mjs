// Screenshot driver (tooling, not part of the entry): serves out/ locally and photographs the
// dashboard's three canonical views with headless Chrome at the gate's maximum frame, 1440x900.
//   node shoot.mjs            (after a build has written out/)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.PUPPETEER_CACHE_DIR = '/home/hatch/workspace/makefun/tools/.cache';
import { createRequire } from 'node:module';
const puppeteer = createRequire('/home/hatch/workspace/makefun/tools/package.json')('puppeteer');

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, 'out');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  const path = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!path.startsWith(root)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end('not found'); }
});
await new Promise((resolve) => server.listen(8091, resolve));

const SHOTS = [
  { name: '1-board.png', url: 'http://localhost:8091/dashboard/index.html', ready: () => document.querySelectorAll('#rows tr').length >= 20 },
  { name: '2-detail.png', url: 'http://localhost:8091/dashboard/index.html?slug=polymarket-international', ready: () => document.querySelector('#detail-view h2') !== null },
  { name: '3-filtered.png', url: 'http://localhost:8091/dashboard/index.html?category=Dexs', ready: () => document.querySelectorAll('#rows tr').length >= 10 },
];

const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)));
for (const shot of SHOTS) {
  await page.goto(shot.url, { waitUntil: 'load', timeout: 30000 });
  await page.waitForFunction(shot.ready, { timeout: 30000 });
  await new Promise((r) => setTimeout(r, 350));
  await page.screenshot({ path: join(here, 'screenshots', shot.name), type: 'png' });
  console.log('saved', shot.name);
}
await browser.close();
server.close();
