import type { Analysis, Context, Source } from './analysis.ts';

export type Request =
  | { type: 'init'; source: Source; localPath: string }
  | { type: 'analyse'; id: number; text: string; context: Context };
export type Response =
  | { type: 'loading'; progress: number | null; stage: string }
  | { type: 'ready' }
  | { type: 'fallback'; reason: string }
  | { type: 'result'; id: number; result: Analysis }
  | { type: 'error'; id: number; message: string };
