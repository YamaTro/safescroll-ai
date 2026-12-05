import { score, sentenceRanges, thresholds } from '../scoring.mjs';

export const contexts = {
  public: {
    label: 'Public Comment',
    note: 'Public comments use the baseline thresholds.',
    manipulation: thresholds.manipulation,
    personalWeight: 0,
  },
  stranger: {
    label: 'Stranger DM',
    note: 'A private request for identifying details from a stranger carries more weight. The manipulation thresholds are lower.',
    manipulation: [0.30, 0.83],
    personalWeight: 0.12,
  },
  acquaintance: {
    label: 'Acquaintance',
    note: 'Requests for identifying details carry some extra weight. The caution threshold for manipulation is slightly lower.',
    manipulation: [0.34, 0.85],
    personalWeight: 0.04,
  },
} as const;

export const modes = {
  neural: 'Full On-Device Neural Mode',
  fallback: 'Lightweight Fallback Mode',
} as const;

export const maxMessageLength = 1500;
export const maxSentences = 24;
export const modelEvidenceMinDelta = 0.03;
export const thresholdMargin = 0.05;

export type Context = keyof typeof contexts;
export type Level = 'Low' | 'Caution' | 'High';
export type Dimension = 'toxicity' | 'manipulation';
export type Source = 'remote' | 'local' | 'blocked';
export type ModelSignal = {
  labels: { label: string; score: number }[];
  similarities: Record<string, number>;
  toxicityMs: number;
  embeddingMs: number;
};
export type Neural = {
  runtime: string;
  source: Exclude<Source, 'blocked'>;
  models: { id: string; revision: string; dtype: string; license: string }[];
  measure: (text: string) => Promise<ModelSignal>;
};

type Scores = Record<Dimension, number>;
type Sentence = ReturnType<typeof sentenceRanges>[number];
export type Attribution = Sentence & { reduced: Scores; delta: Scores };
export type Evidence = { start: number; end: number; reason: string; detail: string };

const severities: Level[] = ['Low', 'Caution', 'High'];
const simpleReasons: Record<string, string> = {
  personalRequest: 'Asks for details about who you are or where you are.',
  secrecy: 'Asks you to keep the message secret.',
  guilt: 'Tries to make you feel bad for saying no.',
  boundary: 'Suggests they may keep asking after you say no.',
  pii: 'May contain private contact or address details.',
  gatekeeping: 'Uses gender to tell someone they should stay out.',
  insult: 'Calls someone a hurtful name.',
  dismissal: 'Puts down someone’s contribution.',
};

function band(score: number, [caution, high]: readonly number[]) {
  if (score >= high) return 2;
  if (score >= caution) return 1;
  return 0;
}

export function scoreMessage(text: string, context: Context, signal?: ModelSignal) {
  const baseline = score(text, signal?.similarities, signal && Math.max(...signal.labels.map(({ score }) => score)));
  const settings = contexts[context];
  const personalRequest = baseline.phrases.some(({ rule }) => rule === 'personalRequest');
  const contextBoost = personalRequest ? (1 - baseline.manipulation) * settings.personalWeight : 0;
  const manipulation = baseline.manipulation + contextBoost;
  const toxicityBand = band(baseline.toxicity, thresholds.toxicity);
  const manipulationBand = band(manipulation, settings.manipulation);
  const standardScore = baseline.modelToxicity ?? baseline.patternToxicity;
  return {
    ...baseline,
    manipulation,
    contextBoost,
    toxicityLevel: severities[toxicityBand],
    manipulationLevel: severities[manipulationBand],
    verdict: severities[Math.max(toxicityBand, manipulationBand)],
    standardScore,
    standardLevel: severities[band(standardScore, thresholds.toxicity)],
    thresholds: { toxicity: thresholds.toxicity, manipulation: settings.manipulation },
  };
}

export function validateMessage(text: string) {
  if (!text.trim()) return 'Enter a message to analyse.';
  if (text.length > maxMessageLength) return `Use ${maxMessageLength} characters or fewer.`;
  if (sentenceRanges(text).length > maxSentences) return `Use ${maxSentences} sentences or fewer. You can analyse a shorter excerpt.`;
  return null;
}

export async function analyse(text: string, context: Context, neural?: Neural) {
  const invalid = validateMessage(text);
  if (invalid) throw new Error(invalid);
  const started = performance.now();
  const signal = await neural?.measure(text);
  const baseline = scoreMessage(text, context, signal);
  const attributionStarted = performance.now();
  const attribution: Attribution[] = [];
  for (const sentence of sentenceRanges(text)) {
    const remaining = text.slice(0, sentence.start) + text.slice(sentence.end);
    const measured = remaining.trim() ? await neural?.measure(remaining) : undefined;
    const { toxicity, manipulation } = scoreMessage(remaining, context, measured);
    attribution.push({
      ...sentence,
      reduced: { toxicity, manipulation },
      delta: { toxicity: baseline.toxicity - toxicity, manipulation: baseline.manipulation - manipulation },
    });
  }
  const attributionMs = performance.now() - attributionStarted;
  const evidence: Evidence[] = baseline.phrases.flatMap((match) => {
    if (!match.rule || match.start === undefined || match.end === undefined) return [];
    return [{ start: match.start, end: match.end, reason: simpleReasons[match.rule], detail: match.explanation }];
  });
  const hasEvidence = evidence.length > 0;
  const modelDimensions: Dimension[] = [];
  if (signal && baseline.toxicityLevel !== 'Low' && baseline.standardScore >= thresholds.toxicity[0]) {
    modelDimensions.push('toxicity');
  }
  if (signal && baseline.manipulationLevel !== 'Low' && baseline.patternManipulation < baseline.thresholds.manipulation[0]) {
    modelDimensions.push('manipulation');
  }
  for (const sentence of attribution) {
    if (evidence.some(({ start, end }) => start < sentence.end && end > sentence.start)) continue;
    const signals = modelDimensions.filter((dimension) => sentence.delta[dimension] >= modelEvidenceMinDelta);
    if (signals.length) {
      const names = signals.map((dimension) => dimension === 'toxicity' ? 'surface toxicity' : 'manipulation').join(' and ');
      evidence.push({
        start: sentence.start,
        end: sentence.end,
        reason: 'The model flagged this sentence. Read it with the rest of the conversation.',
        detail: `Removing this sentence lowered the ${names} score in this run.`,
      });
    }
  }
  evidence.sort((a, b) => a.start - b.start || b.end - a.end);

  const nearThreshold = (['toxicity', 'manipulation'] as const).some((dimension) =>
    baseline.thresholds[dimension].some((cutoff) => Math.abs(baseline[dimension] - cutoff) <= thresholdMargin),
  );
  const uncertain = nearThreshold || !evidence.length || (!hasEvidence && baseline.toxicity < thresholds.toxicity[1]);
  return {
    ...baseline,
    context,
    text,
    timestamp: new Date().toISOString(),
    mode: neural ? modes.neural : modes.fallback,
    neural: neural ? { runtime: neural.runtime, models: neural.models, source: neural.source } : null,
    signal: signal ?? null,
    rulesOnlyVerdict: signal ? scoreMessage(text, context).verdict : baseline.verdict,
    attribution,
    evidence,
    attributionMs,
    analysisMs: performance.now() - started,
    uncertain,
  };
}

export type Analysis = Awaited<ReturnType<typeof analyse>>;
export const verdictLabel = (level: Level) => level === 'High' ? 'High Risk' : level;
