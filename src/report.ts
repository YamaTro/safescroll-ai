import { contexts, verdictLabel, type Analysis } from './analysis.ts';

const piiPatterns: [RegExp, string][] = [
  [/\b(?:https?:\/\/|www\.)[^\s<>()]+/gi, '[link redacted]'],
  [/\b[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}\b/gu, '[email redacted]'],
  [/(?<![\p{L}\p{N}._])@[\p{L}\p{N}_.-]+/gu, '[handle redacted]'],
  [/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '[number redacted]'],
  [/(?<![\p{L}\p{N}])(?:\+|00)?(?:\(\d{1,4}\)|\d)(?:[\s.()\-]*\d){6,14}(?!\d)/gu, '[number redacted]'],
  [/\b(?:P\.?\s*O\.?\s+Box\s+\d+|\d{1,6}\s+[\p{L}\p{N}.'’-]+(?:\s+[\p{L}\p{N}.'’-]+){0,5}\s+(?:street|st\.?|avenue|ave\.?|road|rd\.?|lane|ln\.?|drive|dr\.?|boulevard|blvd\.?|court|ct\.?|way|place|pl\.?|terrace|circle)(?:[ ,]+(?:apt\.?|unit|suite|#)\s*[\w-]+)?)(?!\p{L})/giu, '[address redacted]'],
  [/\b(?:[\p{Lu}][\p{L}'’-]*\s+){1,5}(?:School|Academy|Station|College|University)\b/gu, '[place redacted]'],
  [/\b((?:my name is|your name is|(?:full name|address|school|station|real name)\s*[:=])\s*)[^\n.!?;,]+/gi, '$1[details redacted]'],
];

export function redact(text: string) {
  for (const [pattern, replacement] of piiPatterns) text = text.replace(pattern, replacement);
  return text;
}

export function createReport(result: Analysis) {
  // Redact complete sentences before export so a match crossing a highlight edge is covered.
  const evidence = result.attribution.flatMap(({ span, start, end, delta }) => {
    const reasons = result.evidence.filter((item) => item.start < end && item.end > start).map(({ reason }) => reason);
    if (!reasons.length) return [];
    return [{ excerpt: redact(span), reasons: [...new Set(reasons)], sentenceRemovalDelta: delta }];
  });
  return {
    title: 'SafeScroll AI evidence report',
    analysedAt: result.timestamp,
    context: contexts[result.context].label,
    verdict: verdictLabel(result.verdict),
    mode: result.mode,
    surfaceToxicity: { score: result.toxicity, level: verdictLabel(result.toxicityLevel) },
    covertManipulation: { score: result.manipulation, level: verdictLabel(result.manipulationLevel) },
    evidence,
  };
}

export type Report = ReturnType<typeof createReport>;

export function reportMarkdown(report: Report) {
  const evidence = report.evidence.flatMap(({ excerpt, reasons }) => [
    `**${reasons.join(' ')}**`,
    '',
    ...excerpt.split(/\r?\n/).map((line) => `    ${line}`),
    '',
  ]);
  return [
    `# ${report.title}`, '',
    `- Analysed at ${report.analysedAt}`,
    `- Context · ${report.context}`,
    `- Verdict · ${report.verdict}`,
    `- Mode · ${report.mode}`,
    `- Surface toxicity · ${report.surfaceToxicity.level} (${report.surfaceToxicity.score.toFixed(4)})`,
    `- Covert-manipulation risk · ${report.covertManipulation.level} (${report.covertManipulation.score.toFixed(4)})`,
    '', '## Flagged evidence with automatic redaction', '',
    ...(evidence.length ? evidence : ['No specific phrase was flagged.', '']),
    'Review the excerpts for identifying details before sharing. This report records automated signals for your review.', '',
  ].join('\n');
}

export function downloadReport(report: Report, format: 'md' | 'json') {
  const contents = format === 'md' ? reportMarkdown(report) : JSON.stringify(report, null, 2);
  const mime = format === 'md' ? 'text/markdown' : 'application/json';
  const url = URL.createObjectURL(new Blob([contents], { type: `${mime};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `safescroll-evidence-${report.analysedAt.slice(0, 10)}.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
