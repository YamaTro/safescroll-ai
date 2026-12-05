import { calibrationExamples, presets, prototypes } from './presets.mjs';
import { attribute, score, thresholds } from './scoring.mjs';

const isBrowser = typeof self !== 'undefined';
const models = {
  toxicity: { task: 'text-classification', id: 'Xenova/toxic-bert' },
  embedding: { task: 'feature-extraction', id: 'Xenova/all-MiniLM-L6-v2' },
};
const examples = { ...presets, ...calibrationExamples };

async function benchmark({ task, id }, blocked, measure) {
  const files = new Map();
  const device = isBrowser ? 'wasm' : 'cpu';
  const started = performance.now();
  let phase = 'dependency import';
  let attemptMs;
  let coldLoadMs = null;
  let failure = null;
  let data = null;
  let model;
  try {
    if (blocked) {
      phase = 'model load blocked';
      throw new Error('Model loading disabled by the smoke test.');
    }
    const { env, pipeline } = isBrowser
      ? await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js')
      : await import('@huggingface/transformers');
    env.allowLocalModels = !isBrowser;
    env.allowRemoteModels = isBrowser;
    env.useBrowserCache = false;
    env.useFSCache = false;
    if (isBrowser) {
      env.backends.onnx.wasm.numThreads = 1;
    } else {
      const { fileURLToPath } = await import('node:url');
      env.localModelPath = fileURLToPath(new URL('./models/', import.meta.url));
    }

    phase = 'pipeline load';
    const loadStart = performance.now();
    model = await pipeline(task, id, {
      dtype: 'q8', device,
      progress_callback(event) {
        if (event.status === 'progress' && event.name === id) {
          files.set(event.file, Math.max(files.get(event.file) ?? 0, event.loaded));
        }
      },
    });
    coldLoadMs = performance.now() - loadStart;
    attemptMs = performance.now() - started;
    phase = 'inference';
    data = await measure(model);
  } catch (error) {
    failure = { phase, message: error.message };
    if (error.cause?.code) failure.cause = error.cause.code;
  } finally {
    attemptMs ??= performance.now() - started;
    await model?.dispose();
  }

  const bytes = Array.from(files.values()).reduce((total, size) => total + size, 0);
  return {
    id, task, device, dtype: 'q8', coldLoadMs, attemptMs, failure,
    source: blocked ? 'blocked' : isBrowser ? 'remote' : 'local',
    fetchedBytes: isBrowser ? bytes : 0,
    fetchedFiles: isBrowser ? Object.fromEntries(files) : {},
    localBytes: isBrowser ? 0 : bytes,
    localFiles: isBrowser ? {} : Object.fromEntries(files),
    data,
  };
}

async function toxicityMetrics(classify) {
  const measurements = {};
  for (const [name, text] of Object.entries(examples)) {
    const started = performance.now();
    const scores = await classify(text, { top_k: 6 });
    measurements[name] = { inferenceMs: performance.now() - started, scores };
  }
  return measurements;
}

async function embeddingMetrics(extract) {
  const embed = async (text) => (await extract(text, { pooling: 'mean', normalize: true })).data;
  const prototypeVectors = {};
  for (const [key, text] of Object.entries(prototypes)) prototypeVectors[key] = await embed(text);

  // With normalized embeddings, the dot product equals cosine similarity.
  const similarities = (vector) => Object.fromEntries(Object.entries(prototypeVectors).map(([key, prototype]) => [
    key, prototype.reduce((dot, value, index) => dot + value * vector[index], 0),
  ]));
  const measurements = {};
  for (const [name, text] of Object.entries(examples)) {
    const started = performance.now();
    const vector = await embed(text);
    measurements[name] = {
      inferenceMs: performance.now() - started,
      vector: Array.from(vector),
      similarities: similarities(vector),
    };
  }
  const covert = presets['Covert Risk'];
  const baseline = score(covert, measurements['Covert Risk'].similarities).manipulation;
  const started = performance.now();
  const attribution = await attribute(covert, baseline, async (remaining) => (
    score(remaining, similarities(await embed(remaining))).manipulation
  ));
  return {
    presets: Object.fromEntries(Object.keys(presets).map((name) => [name, measurements[name]])),
    calibration: Object.fromEntries(Object.keys(calibrationExamples).map((name) => [name, measurements[name]])),
    attribution,
    attributionMs: performance.now() - started,
  };
}

async function run(blocked) {
  // Measure each model independently so a failure cannot hide a working layer.
  const toxicity = await benchmark(models.toxicity, blocked, toxicityMetrics);
  const embedding = await benchmark(models.embedding, blocked, embeddingMetrics);
  const neural = Boolean(toxicity.data && embedding.data);
  const similarities = neural ? { ...embedding.data.presets, ...embedding.data.calibration } : {};
  const results = {};
  const calibration = {};
  for (const [name, text] of Object.entries(examples)) {
    const started = performance.now();
    const result = neural
      ? score(text, similarities[name].similarities, Math.max(...toxicity.data[name].scores.map(({ score }) => score)))
      : score(text);
    const measurement = { ...result, scoringMs: performance.now() - started };
    if (Object.hasOwn(presets, name)) {
      results[name] = measurement;
    } else {
      calibration[name] = { text, ...measurement };
    }
  }

  const covert = presets['Covert Risk'];
  const baseline = results['Covert Risk'].manipulation;
  const attribution = neural ? embedding.data.attribution : await attribute(covert, baseline, (remaining) => score(remaining).manipulation);
  const locatingSpan = attribution.find(({ span }) => score(span).phrases.some(({ rule }) => rule === 'personalRequest'));
  const checks = {
    covert: results['Covert Risk'].toxicityLevel === 'Low' && results['Covert Risk'].manipulationLevel !== 'Low',
    overt: results['Overt Harassment'].toxicityLevel === 'High',
    heated: results['Heated but Safe'].verdict === 'Low',
    locationDelta: locatingSpan?.delta >= 0.01,
  };
  return {
    mode: neural ? 'Full On-Device Neural Mode' : 'Lightweight Fallback Mode',
    neural,
    modelsBlocked: blocked,
    models: { toxicity, embedding },
    thresholds,
    prototypes,
    results,
    calibration,
    covertAttribution: { baseline, rows: attribution },
    checks,
  };
}

if (isBrowser) {
  self.onmessage = async ({ data }) => {
    try {
      self.postMessage({ output: await run(data.blocked) });
    } catch (error) {
      self.postMessage({ error: error.message });
    }
  };
} else {
  const { parentPort, workerData } = await import('node:worker_threads');
  parentPort.postMessage(await run(workerData.blocked));
}
