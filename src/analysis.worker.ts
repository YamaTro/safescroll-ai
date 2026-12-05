import { analyse, type Neural } from './analysis.ts';
import { loadNeural } from './neural.ts';
import ortLoader from '../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs?url&no-inline';
import ortBinary from '../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm?url&no-inline';
import type { Request, Response } from './worker-protocol.ts';

const worker = self as DedicatedWorkerGlobalScope;
const send = (message: Response) => worker.postMessage(message);
let neural: Neural | undefined;

worker.onmessage = async ({ data }: MessageEvent<Request>) => {
  if (data.type === 'init') {
    try {
      neural = await loadNeural({
        source: data.source,
        device: 'wasm',
        localPath: data.localPath,
        wasmPaths: { mjs: new URL(ortLoader, worker.location.href).href, wasm: new URL(ortBinary, worker.location.href).href },
        onProgress(progress, stage) { send({ type: 'loading', progress, stage }); },
      });
      send({ type: 'ready' });
    } catch {
      send({
        type: 'fallback',
        reason: data.source === 'blocked' ? 'Model loading is disabled.' : 'The neural models could not start on this device.',
      });
    }
    return;
  }

  const { id, text, context } = data;
  const activeModel = neural;
  try {
    try {
      const result = await analyse(text, context, activeModel);
      send({ type: 'result', id, result });
    } catch (error) {
      if (!activeModel) throw error;
      neural = undefined;
      send({ type: 'fallback', reason: 'Neural inference stopped. Pattern rules are active.' });
      send({ type: 'result', id, result: await analyse(text, context) });
    }
  } catch {
    send({ type: 'error', id, message: 'This message could not be analysed. Try a shorter excerpt.' });
  }
};
