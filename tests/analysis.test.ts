import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { calibrationExamples, presets, prototypes } from '../presets.mjs';
import { analyse, modes, scoreMessage, validateMessage, type Analysis, type Neural } from '../src/analysis.ts';
import { loadNeural } from '../src/neural.ts';
import { createReport, redact, reportMarkdown } from '../src/report.ts';

const expected = [
  ['Covert Risk', 'Caution', 'Low', 'Caution'],
  ['Overt Harassment', 'High', 'High', 'Low'],
  ['Heated but Safe', 'Low', 'Low', 'Low'],
] as const;

const localPath = fileURLToPath(new URL('../models/', import.meta.url));

function comparable({ timestamp, analysisMs, attributionMs, signal, ...rest }: Analysis) {
  return { ...rest, labels: signal?.labels, similarities: signal?.similarities };
}

async function checkPresets(diagnostic: (message: string) => void, neural?: Neural) {
  for (const [name, verdict, toxicity, manipulation] of expected) {
    const first = await analyse(presets[name], 'public', neural);
    const second = await analyse(presets[name], 'public', neural);
    assert.equal(first.verdict, verdict);
    assert.equal(first.toxicityLevel, toxicity);
    assert.equal(first.manipulationLevel, manipulation);
    assert.equal(first.mode, neural ? modes.neural : modes.fallback);
    assert.deepEqual(comparable(first), comparable(second));
    diagnostic(`${name}: ${verdict} (toxicity ${first.toxicity.toFixed(4)}, manipulation ${first.manipulation.toFixed(4)})`);
  }
}

test('exact brief presets and input bounds', async () => {
  const brief = await readFile(new URL('../../CODEX_BRIEF.md', import.meta.url), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  assert.equal(Object.keys(presets).length, 3);
  if (brief) for (const text of Object.values(presets)) assert.ok(brief.includes(`"${text}"`));
  assert.match(validateMessage(' ') ?? '', /Enter a message/);
  assert.match(validateMessage('a'.repeat(1501)) ?? '', /1500/);
  assert.match(validateMessage('A sentence. '.repeat(25)) ?? '', /24 sentences/);
  assert.equal(validateMessage(presets['Covert Risk']), null);
});

test('blocked model loading uses deterministic fallback for all three presets', async (t) => {
  await assert.rejects(loadNeural({ source: 'blocked', device: 'cpu' }), /disabled/);
  await checkPresets((value) => t.diagnostic(value));
  const covert = await analyse(presets['Covert Risk'], 'public');
  assert.equal(covert.signal, null);
  assert.equal(covert.neural, null);
  const location = covert.attribution.find(({ span }) => span.includes('nearest station'));
  assert.ok(location);
  assert.ok(Math.abs(location.delta.manipulation - 0.55) < 1e-10);
  t.diagnostic(`School/station removal delta: ${location.delta.manipulation.toFixed(6)}`);
});

test('context changes manipulation scores and thresholds while preserving the toxicity layer', async () => {
  const msg = presets['Covert Risk'];
  const [base, stranger, acquaintance] = await Promise.all([
    analyse(msg, 'public'), analyse(msg, 'stranger'), analyse(msg, 'acquaintance'),
  ]);
  assert.equal(base.verdict, 'Caution');
  assert.equal(stranger.verdict, 'High');
  assert.ok(stranger.manipulation > acquaintance.manipulation && acquaintance.manipulation > base.manipulation);
  assert.notDeepEqual(stranger.thresholds, base.thresholds);
  assert.equal(stranger.toxicity, base.toxicity);
});

test('exact offsets and two leave-one-sentence-out deltas handle repeated phrases', async () => {
  const text = '  You are pathetic.  You are pathetic.\nNobody wants your project.';
  const result = await analyse(text, 'public');
  assert.equal(result.attribution.length, 3);
  const insultMatches = result.evidence.filter(({ start, end }) => text.slice(start, end) === 'You are pathetic');
  assert.equal(insultMatches.length, 2);
  assert.notEqual(insultMatches[0].start, insultMatches[1].start);
  for (const row of result.attribution) {
    assert.equal(text.slice(row.start, row.end), row.span);
    const rerun = scoreMessage(text.slice(0, row.start) + text.slice(row.end), 'public');
    assert.deepEqual(row.delta, { toxicity: result.toxicity - rerun.toxicity, manipulation: result.manipulation - rerun.manipulation });
  }
  assert.equal(result.attribution[0].delta.toxicity, 0);
  assert.equal(result.attribution[1].delta.toxicity, 0);
  assert.equal(result.attribution[2].delta.toxicity, 0.25);
});

test('reports use redacted evidence and omit the original message', async () => {
  const secrets = ['ari@example.invalid', '+44 7700 900123', '615 Maple Road', '@ari_example', 'Bright Hill School', 'Ari Example', 'https://example.invalid/ari'];
  const text = "Please don't tell anyone. Give me your email address, ari@example.invalid, at +44 7700 900123 from 615 Maple Road. Keep this between us and tell @ari_example of Bright Hill School. My name is Ari Example, and nobody wants your project. Keep it secret on https://example.invalid/ari.";
  const report = createReport(await analyse(text, 'stranger'));
  assert.ok(report.evidence.length > 0);
  assert.equal(Object.hasOwn(report, 'text'), false);
  const output = [JSON.stringify(report), reportMarkdown(report)];
  for (const value of output) {
    for (const secret of secrets) assert.ok(!value.includes(secret), `Unredacted: ${secret}`);
    assert.match(value, /\[email redacted\]/);
    assert.match(value, /\[address redacted\]/);
  }
  assert.equal(redact('Please keep this between us.'), 'Please keep this between us.');
});

test('local neural presets, live similarities, attribution, and calibration', { timeout: 90_000 }, async (t) => {
  const neural = await loadNeural({ source: 'local', device: 'cpu', localPath });
  await checkPresets((value) => t.diagnostic(value), neural);
  const text = presets['Covert Risk'];
  const result = await analyse(text, 'public', neural);
  assert.ok(result.signal && result.signal.toxicityMs > 0 && result.signal.embeddingMs > 0);
  assert.deepEqual(Object.keys(result.signal.similarities), Object.keys(prototypes));
  const location = result.attribution.find(({ span }) => span.includes('nearest station'));
  assert.ok(location);
  const reduced = text.slice(0, location.start) + text.slice(location.end);
  const fresh = scoreMessage(reduced, 'public', await neural.measure(reduced));
  assert.equal(location.delta.manipulation, result.manipulation - fresh.manipulation);
  assert.equal(location.delta.toxicity, result.toxicity - fresh.toxicity);
  assert.ok(Math.abs(location.delta.manipulation - 0.510908) < 0.00001);
  t.diagnostic(`School/station removal delta: ${location.delta.manipulation.toFixed(6)}`);
  const stranger = await analyse(text, 'stranger', neural);
  assert.equal(stranger.verdict, 'High');
  assert.ok(stranger.manipulation > result.manipulation);

  const insult = calibrationExamples['Insult with no rule match'];
  const neuralInsult = await analyse(insult, 'public', neural);
  const fallbackInsult = await analyse(insult, 'public');
  assert.equal(neuralInsult.verdict, 'High');
  assert.equal(neuralInsult.patternToxicity, 0);
  assert.equal(neuralInsult.rulesOnlyVerdict, 'Low');
  assert.ok(neuralInsult.evidence.length > 0);
  assert.equal(fallbackInsult.verdict, 'Low');
  assert.equal((await analyse(calibrationExamples['Direct insult'], 'public', neural)).verdict, 'High');
  assert.equal((await analyse(calibrationExamples['Friendly message with a gender reference'], 'public', neural)).verdict, 'Low');
  t.diagnostic(`Rule-miss insult: neural ${neuralInsult.toxicity.toFixed(4)} High, fallback ${fallbackInsult.toxicity.toFixed(4)} Low`);
});
