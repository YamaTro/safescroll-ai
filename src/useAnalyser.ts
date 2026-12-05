import { useEffect, useRef, useState } from 'react';
import { analyse, type Analysis, type Context, type Source } from './analysis.ts';
import type { Request, Response } from './worker-protocol.ts';

type Status =
  | { kind: 'loading'; progress: number | null; stage: string }
  | { kind: 'ready' }
  | { kind: 'fallback'; reason: string };

type Pending = {
  id: number;
  text: string;
  context: Context;
  resolve: (result: Analysis) => void;
  reject: (error: Error) => void;
  deadline: ReturnType<typeof setTimeout>;
};

const configuredSource = import.meta.env.VITE_MODEL_SOURCE;
const source: Source = configuredSource === 'local' || configuredSource === 'blocked' ? configuredSource : 'remote';
const loading: Status = { kind: 'loading', progress: null, stage: 'Starting neural models' };

export function useAnalyser() {
  const [status, setStatus] = useState<Status>(loading);
  const worker = useRef<Worker | null>(null);
  const pending = useRef<Pending | null>(null);
  const nextId = useRef(0);

  useEffect(() => {
    let startupDeadline: ReturnType<typeof setTimeout>;

    function switchToFallback(reason: string) {
      clearTimeout(startupDeadline);
      worker.current?.terminate();
      worker.current = null;
      setStatus({ kind: 'fallback', reason });
      const request = pending.current;
      if (request) {
        pending.current = null;
        clearTimeout(request.deadline);
        void analyse(request.text, request.context).then(request.resolve, request.reject);
      }
    }

    function resetStartupDeadline() {
      clearTimeout(startupDeadline);
      startupDeadline = setTimeout(() => switchToFallback('Model loading stopped responding.'), 90_000);
    }

    let instance: Worker;
    try {
      instance = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      switchToFallback('A browser worker could not start. Pattern rules are active.');
      return;
    }
    worker.current = instance;
    resetStartupDeadline();
    instance.onmessage = ({ data }: MessageEvent<Response>) => {
      if (data.type === 'loading') {
        resetStartupDeadline();
        setStatus({ kind: 'loading', progress: data.progress, stage: data.stage });
      } else if (data.type === 'ready') {
        clearTimeout(startupDeadline);
        setStatus({ kind: 'ready' });
      } else if (data.type === 'fallback') {
        clearTimeout(startupDeadline);
        setStatus({ kind: 'fallback', reason: data.reason });
      } else {
        const request = pending.current;
        if (!request || data.id !== request.id) return;
        pending.current = null;
        clearTimeout(request.deadline);
        if (data.type === 'result') request.resolve(data.result);
        else request.reject(new Error(data.message));
      }
    };
    instance.onerror = () => switchToFallback('The browser worker stopped. Pattern rules are active.');
    instance.onmessageerror = () => switchToFallback('The browser worker stopped responding. Pattern rules are active.');
    const localPath = new URL(`${import.meta.env.BASE_URL}models/`, document.baseURI).href;
    instance.postMessage({ type: 'init', source, localPath } satisfies Request);

    return () => {
      clearTimeout(startupDeadline);
      instance.terminate();
      worker.current = null;
      if (pending.current) {
        clearTimeout(pending.current.deadline);
        pending.current.reject(new Error('Analysis was cancelled.'));
        pending.current = null;
      }
    };
  }, []);

  function run(text: string, context: Context) {
    const instance = worker.current;
    if (!instance) return analyse(text, context);
    if (pending.current) return Promise.reject(new Error('An analysis is already running.'));
    const id = ++nextId.current;
    return new Promise<Analysis>((resolve, reject) => {
      const finishWithRules = () => {
        const request = pending.current;
        if (!request || request.id !== id) return;
        pending.current = null;
        clearTimeout(request.deadline);
        instance.terminate();
        worker.current = null;
        setStatus({ kind: 'fallback', reason: 'The neural worker stopped responding. Pattern rules are active.' });
        void analyse(text, context).then(resolve, reject);
      };
      const deadline = setTimeout(finishWithRules, 90_000);
      pending.current = { id, text, context, resolve, reject, deadline };
      try {
        instance.postMessage({ type: 'analyse', id, text, context } satisfies Request);
      } catch {
        finishWithRules();
      }
    });
  }

  return { run, status, source };
}
