import { prototypes } from '../presets.mjs';
import type { Neural, Source } from './analysis.ts';

const models = [
  { id: 'Xenova/toxic-bert', revision: '65cbc2607cb7fad64f98d1e8a5a3d1f8577895fd', dtype: 'q8', license: 'Apache-2.0 (upstream)' },
  { id: 'Xenova/all-MiniLM-L6-v2', revision: '751bff37182d3f1213fa05d7196b954e230abad9', dtype: 'q8', license: 'Apache-2.0' },
] as const;

type ModelOptions = {
  source: Source;
  device: 'wasm' | 'cpu';
  localPath?: string;
  wasmPaths?: { mjs: string; wasm: string };
  onProgress?: (percent: number | null, stage: string) => void;
};

export async function loadNeural({ source, device, localPath, wasmPaths, onProgress }: ModelOptions): Promise<Neural> {
  if (source === 'blocked') throw new Error('Model loading is disabled.');
  const { env, pipeline } = await import('@huggingface/transformers');
  env.allowLocalModels = source === 'local';
  env.allowRemoteModels = source === 'remote';
  if (localPath) env.localModelPath = localPath;
  if (source === 'local') {
    env.useBrowserCache = false;
    env.useFSCache = false;
  }
  if (device === 'wasm' && env.backends.onnx.wasm) {
    env.backends.onnx.wasm.numThreads = 1;
    env.backends.onnx.wasm.wasmPaths = wasmPaths;
  }

  function options(index: 0 | 1): NonNullable<Parameters<typeof pipeline>[2]> {
    const { id, revision, dtype } = models[index];
    onProgress?.(index ? 50 : null, `Loading ${id.split('/')[1]}`);
    return {
      dtype, device, revision: source === 'remote' ? revision : 'main',
      progress_callback(event) {
        if ('file' in event && event.file.endsWith('.onnx')) {
          const base = index * 50;
          if (event.status === 'progress' && event.total > 0) {
            onProgress?.(Math.min(99, base + 50 * Math.min(1, event.loaded / event.total)), `Loading ${id.split('/')[1]}`);
          } else if (event.status === 'done') {
            onProgress?.(Math.min(99, base + 50), `Preparing ${id.split('/')[1]}`);
          }
        }
      },
    };
  }

  const classify = await pipeline('text-classification', models[0].id, options(0));
  let disposeEmbedding: (() => Promise<unknown>) | undefined;
  try {
    const embeddingModel = await pipeline('feature-extraction', models[1].id, options(1));
    disposeEmbedding = () => embeddingModel.dispose();
    const embed = async (text: string) => (
      (await embeddingModel(text, { pooling: 'mean', normalize: true })).data as Float32Array
    );
    onProgress?.(99, 'Preparing comparison phrases');
    const vectors: { key: string; vector: Float32Array }[] = [];
    for (const [key, prototype] of Object.entries(prototypes)) {
      vectors.push({ key, vector: await embed(prototype) });
    }

    return {
      runtime: `Transformers.js ${env.version} · ${device === 'wasm' ? 'WASM' : 'CPU'}`,
      source,
      models: models.map((model) => ({ ...model, revision: source === 'remote' ? model.revision : 'local files' })),
      async measure(text) {
        const toxicityStarted = performance.now();
        const labels = (await classify(text, { top_k: 6 })).flat();
        const toxicityMs = performance.now() - toxicityStarted;
        const embeddingStarted = performance.now();
        const embedding = await embed(text);
        const embeddingMs = performance.now() - embeddingStarted;
        // Both vectors are normalized, so their dot product is cosine similarity.
        const similarities = Object.fromEntries(vectors.map(({ key, vector }) => [
          key, vector.reduce((dot, value, index) => dot + value * embedding[index], 0),
        ]));
        return { labels, similarities, toxicityMs, embeddingMs };
      },
    };
  } catch (error) {
    await Promise.allSettled([classify.dispose(), disposeEmbedding?.()]);
    throw error;
  }
}
