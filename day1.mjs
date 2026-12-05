import { readFile } from 'node:fs/promises';
import { Worker } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
if (args.some((arg) => arg !== '--blocked' && arg !== '--browser')) {
  throw new Error('Usage: node day1.mjs [--blocked] [--browser]');
}
const blocked = args.includes('--blocked');
const useBrowser = args.includes('--browser');

function runNode() {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./smoke-worker.mjs', import.meta.url), { workerData: { blocked } });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => reject(new Error(`Worker exited before returning metrics (${code}).`)));
  });
}

async function runBrowser() {
  const playwright = process.env.SAFESCROLL_PLAYWRIGHT_ENTRY;
  const { chromium } = await import(playwright ? pathToFileURL(playwright) : 'playwright');
  const browser = await chromium.launch({ executablePath: process.env.SAFESCROLL_CHROMIUM, args: ['--disable-gpu'] });
  try {
    const context = await browser.newContext();
    const origin = 'http://localhost:8059';
    const files = new Set(['/smoke-worker.mjs', '/scoring.mjs', '/presets.mjs']);
    // Playwright serves the local files directly to Chromium. No server listens on the port.
    await context.route(`${origin}/**`, async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<title>SafeScroll Day 1 smoke</title><pre></pre>' });
      if (!files.has(pathname)) return route.fulfill({ status: 404 });
      const body = await readFile(new URL(`.${pathname}`, import.meta.url), 'utf8');
      await route.fulfill({ contentType: 'text/javascript', body });
    });
    const page = await context.newPage();
    await page.goto(origin);
    const output = await page.evaluate((blocked) => new Promise((resolve, reject) => {
      const worker = new Worker('/smoke-worker.mjs', { type: 'module' });
      worker.onmessage = ({ data: { output, error } }) => {
        worker.terminate();
        if (error) {
          reject(new Error(error));
          return;
        }
        document.querySelector('pre').textContent = output.mode;
        resolve(output);
      };
      worker.onerror = (event) => reject(new Error(event.message || 'Browser worker failed to start.'));
      worker.postMessage({ blocked });
    }), blocked);
    return { runtime: `Chromium ${browser.version()}`, ...output };
  } finally {
    await browser.close();
  }
}

try {
  const output = useBrowser ? await runBrowser() : { runtime: `Node ${process.version}`, ...await runNode() };
  console.log(JSON.stringify(output, null, 2));
  const expectedMode = blocked
    ? !output.neural && output.mode === 'Lightweight Fallback Mode' && Object.values(output.models).every(
      ({ fetchedBytes, localBytes, failure }) => fetchedBytes === 0 && localBytes === 0 && failure?.phase === 'model load blocked',
    )
    : output.neural;
  const fallbackLevels = !blocked || new Set(Object.values(output.results).map(({ verdict }) => verdict)).size === 3;
  process.exitCode = expectedMode && fallbackLevels && Object.values(output.checks).every(Boolean) ? 0 : 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
