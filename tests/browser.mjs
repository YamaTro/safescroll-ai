import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createServer, preview } from 'vite';
import { presets } from '../presets.mjs';

const output = process.env.SAFESCROLL_SCREENSHOTS || join(tmpdir(), 'safescroll-screenshots');
const executablePath = process.env.SAFESCROLL_CHROMIUM;
const owner = await chromium.launch({ executablePath });
const testMessage = 'Please keep this between us. Give me your email address, river-test@example.invalid.';
const runnable = { host: '127.0.0.1', port: 0, strictPort: true };

function address(server) {
  const bound = server.httpServer.address();
  assert.ok(bound && typeof bound === 'object');
  return `http://127.0.0.1:${bound.port}`;
}

async function checkVerdict(page, verdict) {
  await page.locator('.result-value').filter({ hasText: new RegExp(`^${verdict}$`) }).waitFor();
}

async function preset(page, name, verdict) {
  const composer = page.getByRole('region', { name: 'Message', exact: true });
  await composer.getByRole('button', { name: new RegExp(`^${name} `) }).click();
  await checkVerdict(page, verdict);
}

async function screenshot(page, label) {
  await page.screenshot({ path: join(output, label + '.png'), fullPage: true });
}

try {
  await mkdir(output, { recursive: true });
  process.env.VITE_MODEL_SOURCE = 'local';
  const local = await createServer({ server: runnable });
  await local.listen();
  const context = await owner.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  try {
    await context.route('**/*', (route) => route.request().url().startsWith(address(local)) ? route.continue() : route.abort());
    const page = await context.newPage();
    const runtimeErrors = [];
    page.on('pageerror', (error) => runtimeErrors.push(error.message));
    await page.goto(address(local));
    const modelStatus = page.getByRole('region', { name: 'Model status', exact: true });
    const neuralReady = modelStatus.getByText('Full On-Device Neural Mode', { exact: true });
    await neuralReady.waitFor({ timeout: 90_000 });
    const traffic = [];
    context.on('request', (request) => traffic.push({ url: request.url(), data: request.postData() }));

    await preset(page, 'Covert Risk', 'Caution');
    const message = page.getByLabel('Paste a comment or DM', { exact: true });
    assert.equal(await message.inputValue(), presets['Covert Risk']);
    const evidence = page.getByRole('region', { name: 'Phrase evidence', exact: true });
    const shield = evidence.getByRole('button', { name: 'Shield Mode', exact: true });
    await shield.click();
    const hidden = evidence.getByRole('button', { name: 'Reveal flagged phrase 1', exact: true });
    await hidden.waitFor();
    await screenshot(page, '01-covert-shield');
    await hidden.click();
    await evidence.getByText('Asks for personal details that could identify or locate you.', { exact: true }).waitFor();
    const accessibility = page.getByRole('group', { name: 'Accessibility settings', exact: true });
    await accessibility.getByRole('button', { name: 'Plain Language', exact: true }).click();
    await evidence.getByText('Asks for details about who you are or where you are.', { exact: true }).waitFor();
    const contrast = accessibility.getByRole('button', { name: 'High contrast', exact: true });
    await contrast.click();
    assert.equal(await page.locator('.app').getAttribute('data-contrast'), 'high');
    await contrast.click();
    const contextField = page.getByLabel('Where did it appear?', { exact: true });
    await contextField.selectOption('stranger');
    await checkVerdict(page, 'High Risk');
    await contextField.selectOption('public');
    await checkVerdict(page, 'Caution');

    const drawer = page.locator('details.transparency');
    await drawer.getByText('AI Transparency Drawer', { exact: true }).click();
    await drawer.getByRole('heading', { name: 'Sentence removal deltas', exact: true }).waitFor();
    const sentenceScores = drawer.getByRole('region', { name: 'Sentence removal scores', exact: true });
    const attribution = sentenceScores.getByRole('row').filter({
      has: page.getByRole('rowheader', { name: 'Sentence 3 · hidden by Shield Mode', exact: true }),
    });
    const delta = Number(await attribution.getByRole('cell').nth(1).innerText());
    assert.ok(Math.abs(delta - 0.510908) < 0.01, `Unexpected WASM school/station delta: ${delta}`);
    await screenshot(page, '04-transparency');
    assert.deepEqual(traffic, [], 'Preset analysis should send no network requests after model loading.');
    await page.reload();
    await neuralReady.waitFor({ timeout: 90_000 });
    await preset(page, 'Overt Harassment', 'High Risk');
    assert.equal(await shield.getAttribute('aria-pressed'), 'true');
    await screenshot(page, '02-overt');
    await preset(page, 'Heated but Safe', 'Low');
    assert.equal(await page.getByRole('heading', { name: 'Phrase evidence', exact: true }).count(), 1);
    assert.equal(await evidence.getByText(/Girls like you/).count(), 0);
    await screenshot(page, '03-heated');

    traffic.length = 0;
    await message.fill(testMessage);
    await page.getByRole('button', { name: 'Analyse', exact: true }).click();
    await page.locator('.result-value').filter({ hasText: /^(Low|Caution|High Risk)$/ }).waitFor();
    assert.deepEqual(traffic, [], 'Analysis of a private test message should send no requests.');
    const tabs = page.getByRole('tablist', { name: 'Action support', exact: true });
    const safeReplies = tabs.getByRole('tab', { name: 'Safe Replies', exact: true });
    await safeReplies.focus();
    await safeReplies.press('ArrowRight');
    const documentation = tabs.getByRole('tab', { name: 'Document & Report', exact: true });
    assert.equal(await documentation.getAttribute('aria-selected'), 'true');
    const report = page.getByRole('tabpanel', { name: 'Document & Report', exact: true });
    for (const [label, extension] of [['Markdown', 'md'], ['JSON', 'json']]) {
      const downloadPromise = page.waitForEvent('download');
      await report.getByRole('button', { name: `Download ${label}`, exact: true }).click();
      const download = await downloadPromise;
      assert.ok(download.suggestedFilename().endsWith('.' + extension));
      const chunks = [];
      for await (const chunk of await download.createReadStream()) chunks.push(chunk);
      const value = Buffer.concat(chunks).toString();
      assert.ok(value.includes('[email redacted]') && !value.includes('river-test@example.invalid'));
    }
    await page.emulateMedia({ media: 'print' });
    assert.match(await page.locator('.print-report').innerText(), /\[email redacted\]/);
    assert.equal(await page.locator('main').isVisible(), false);
    await screenshot(page, '05-redacted-print-report');
    await page.emulateMedia({ media: 'screen' });
    await page.setViewportSize({ width: 390, height: 844 });
    await tabs.getByRole('tab', { name: 'Support Resources', exact: true }).click();
    assert.equal(await page.getByRole('tabpanel', { name: 'Support Resources', exact: true }).getByRole('link').count(), 4);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
    assert.deepEqual(runtimeErrors, []);
    console.log('Local WASM models, sample verdicts, shielding, keyboard tabs, exports, mobile layout, and zero analysis requests verified.');
  } finally {
    await context.close();
    await local.close();
  }

  delete process.env.VITE_MODEL_SOURCE;
  const served = await preview({ preview: runnable });
  try {
    const page = await owner.newPage();
    const modelRequests = [];
    await page.context().route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === address(served)) return route.continue();
      if (url.host === 'huggingface.co') modelRequests.push(url.pathname);
      return route.abort();
    });
    await page.goto(address(served));
    const modelStatus = page.getByRole('region', { name: 'Model status', exact: true });
    await modelStatus.getByText('The neural models could not start on this device.', { exact: true }).waitFor();
    await preset(page, 'Covert Risk', 'Caution');
    await preset(page, 'Overt Harassment', 'High Risk');
    await preset(page, 'Heated but Safe', 'Low');
    // Check for the neural mode label anywhere, including in generated reports.
    assert.equal(await page.getByText('Full On-Device Neural Mode', { exact: true }).count(), 0);
    assert.ok(modelRequests.some((path) => path.startsWith('/Xenova/toxic-bert/resolve/')));
    console.log('The production build used the default Hugging Face path and fell back when its model requests were blocked.');
  } finally {
    await new Promise((resolve, reject) => served.httpServer.close((error) => error ? reject(error) : resolve()));
  }
  console.log(`Screenshots saved in ${output}`);
} finally {
  await owner.close();
}
