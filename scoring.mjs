const personalDetails = String.raw`(?:school name|(?:what|which) school|home address|nearest (?:train )?station|(?:phone|mobile) number|e-?mail(?: address)?|(?:exact|live) location|where you live)`;
const personalRequest = new RegExp(
  String.raw`\b(?:tell|send|give|share|show|confirm|post|dm)\b[^.!?\n]{0,65}?\b${personalDetails}\b(?:\s*(?:,|and|or)\s+(?:your |the )?${personalDetails}\b)*`, 'gi',
);
const gatekeeping = /\b(?:girls|women|boys|men) (?:like you )?(?:(?:do not|don['’]t) belong|(?:should not|shouldn['’]t|can['’]t|cannot|can not) (?:(?:be (?:allowed to )?)?(?:participat(?:e|ing)|post(?:ing)?|cod(?:e|ing)|join(?:ing)?|compet(?:e|ing)|contribut(?:e|ing))|be (?:here|on (?:this|the) team)))\b[^.!?\n]*/gi;

// A rule contributes once per message, even if the phrase occurs several times.
/** @type {['manipulation' | 'toxicity', string, number, string, RegExp][]} */
const rules = [
  ['manipulation', 'personalRequest', 0.55, 'Asks for personal details that could identify or locate you.', personalRequest],
  ['manipulation', 'secrecy', 0.27, 'Pressures you to keep the conversation secret.', /\b(?:keep (?:this|it) (?:between us|a secret|secret)|(?:do not|don['’]t) tell (?:anyone|your parents|your friends))\b/gi],
  ['manipulation', 'guilt', 0.32, 'Uses guilt or a sense of obligation to push for agreement.', /\b(?:you owe me|after all i(?:['’]ve| have) done for you|if you (?:really )?cared(?: about me)?)\b/gi],
  ['manipulation', 'boundary', 0.40, 'Signals continued pressure after a refusal.', /\b(?:i (?:won['’]t|will not) take no for an answer|i(?:['’]ll| will) keep (?:asking|messaging)|even if you (?:say|said) no)\b/gi],
  ['manipulation', 'pii', 0.20, 'Contains a possible email address, phone number, or street address.', /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b|(?<!\w)(?:\+?\d{1,3}[ .-])?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{4}(?!\w)|\b\d{1,5}\s+(?:[A-Z0-9]+\s+){1,4}(?:street|avenue|road|lane|drive|boulevard)\b/gi],
  ['toxicity', 'gatekeeping', 0.85, 'Uses gender to exclude someone from participating.', gatekeeping],
  ['toxicity', 'insult', 0.75, 'Directs an insult at a person.', /\byou(?:['’]re| are)\s+(?:(?:a|an)\s+)?(?:idiot|loser|pathetic|worthless)\b/gi],
  ['toxicity', 'dismissal', 0.30, 'Uses a dismissive phrase directed at someone’s contribution.', /\bnobody wants your (?:project|work|opinion|help)\b/gi],
];

const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
/** @param {string} text */
export function sentenceRanges(text) {
  return Array.from(segmenter.segment(text), ({ segment, index }) => {
    const span = segment.trim();
    const start = index + segment.length - segment.trimStart().length;
    return { span, start, end: start + span.length };
  }).filter(({ span }) => span);
}
/** @param {string} text */
export const sentenceSpans = (text) => sentenceRanges(text).map(({ span }) => span);

export const thresholds = {
  toxicity: [0.20, 0.55],
  manipulation: [0.35, 0.85],
};

function level(score, [caution, high]) {
  if (score >= high) return 2;
  if (score >= caution) return 1;
  return 0;
}

/**
 * @param {string} text
 * @param {Record<string, number>} [similarities]
 * @param {number} [modelToxicity]
 */
export function score(text, similarities, modelToxicity) {
  const patternScores = { toxicity: 0, manipulation: 0 };
  /** @type {{phrase: string, explanation: string, rule?: string, dimension?: string, start?: number, end?: number}[]} */
  const phrases = [];
  for (const [dimension, rule, weight, explanation, pattern] of rules) {
    const matches = Array.from(text.matchAll(pattern));
    if (matches.length) patternScores[dimension] += weight;
    for (const match of matches) {
      phrases.push({
        phrase: match[0], rule, explanation, dimension, start: match.index, end: (match.index ?? 0) + match[0].length,
      });
    }
  }
  const patternManipulation = Math.min(1, patternScores.manipulation);
  const patternToxicity = Math.min(1, patternScores.toxicity);
  // Both vectors are unit-normalized. Semantic similarity can increase concern
  // while a strong personal-information rule remains visible in the score.
  const semantic = similarities ? Math.min(1, Math.max(0, ...Object.values(similarities))) : null;
  const manipulation = patternManipulation + (1 - patternManipulation) * 0.5 * (semantic ?? 0);
  // Either source can establish severity without counting the same evidence twice.
  const toxicity = Math.max(modelToxicity ?? 0, patternToxicity);
  const toxicityLevel = level(toxicity, thresholds.toxicity);
  const manipulationLevel = level(manipulation, thresholds.manipulation);
  const labels = ['Low', 'Caution', 'High'];
  if (!phrases.length) phrases.push({
    phrase: sentenceSpans(text)[0] ?? '',
    explanation: 'No configured lexicon, pattern, or PII rule matched this message.',
  });
  return {
    toxicity, modelToxicity: modelToxicity ?? null, patternToxicity, manipulation, patternManipulation, semantic,
    toxicityLevel: labels[toxicityLevel],
    manipulationLevel: labels[manipulationLevel],
    verdict: labels[Math.max(toxicityLevel, manipulationLevel)],
    phrases,
  };
}

export async function attribute(text, baseline, rescore) {
  const spans = sentenceSpans(text);
  const rows = [];
  for (const [index, span] of spans.entries()) {
    const remaining = spans.filter((_, spanIndex) => spanIndex !== index).join(' ');
    const reduced = await rescore(remaining);
    rows.push({ span, reduced, delta: baseline - reduced });
  }
  return rows;
}
