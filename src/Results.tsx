import { Fragment, useState } from 'react';
import { contexts, modes, verdictLabel, type Analysis, type Evidence, type Level } from './analysis.ts';

export function Toggle({ label, enabled, onChange }: {
  label: string; enabled: boolean; onChange: () => void;
}) {
  return <button type="button" className="toggle" aria-pressed={enabled} onClick={onChange}>
    <span className="toggle-track" aria-hidden="true" />
    {label}
  </button>;
}

function ScoreBar({ label, score, level, explanation }: {
  label: string; score?: number; level?: Level; explanation: string;
}) {
  return <div className="signal">
    <div className="signal-line">
      <h3>{label}</h3>
      {level && score !== undefined && (
        <span className={`signal-value risk-${level.toLowerCase()}`}>{verdictLabel(level)} <strong>{score.toFixed(4)}</strong></span>
      )}
    </div>
    {score === undefined ? <div className="bar-empty" aria-hidden="true" /> :
      <meter className={`risk-${level?.toLowerCase()}`} min={0} max={1} value={score} aria-label={label} aria-valuetext={`${score.toFixed(4)} out of 1, ${level}`} />}
    <p>{explanation}</p>
  </div>;
}

export function Results({ result, plain, busy, neuralReady }: {
  result: Analysis | null; plain: boolean; busy: boolean; neuralReady: boolean;
}) {
  const level = result?.verdict.toLowerCase() ?? 'empty';
  const descriptions = plain
    ? ['Looks for insults, threats, and language that targets someone.', 'Looks for pressure, secrecy, or requests for private details.']
    : ['Checks for direct hostility and exclusion.', 'Checks for personal-information requests, secrecy, guilt, and repeated pressure.'];
  return <section className={`result-card risk-${level}`} aria-labelledby="result-title" aria-busy={busy}>
    <div className="result-top">
      <div>
        <h2 id="result-title">Risk assessment</h2>
        <p className="result-value" role="status">{busy ? 'Analysing message…' : result ? verdictLabel(result.verdict) : 'Your result goes here'}</p>
      </div>
      {result && <span className="context-pill">{contexts[result.context].label}</span>}
    </div>
    {result && <>
      <p className="uncertainty">
        <strong>Uncertainty</strong> {result.uncertain
          ? 'May depend on context. The signals are weak or close to a threshold.'
          : 'The signals are clearer. The wider conversation still matters.'}
      </p>
      <p className="context-note">{contexts[result.context].note}</p>
    </>}
    <div className="signals">
      <ScoreBar label="Surface toxicity" score={result?.toxicity} level={result?.toxicityLevel} explanation={descriptions[0]} />
      <ScoreBar label="Covert-manipulation risk" score={result?.manipulation} level={result?.manipulationLevel} explanation={descriptions[1]} />
    </div>
    {result && <div className="result-foot">
      <div className="filter-pill">Toxicity-only comparison <strong>{verdictLabel(result.standardLevel)}</strong></div>
      <p>{result.neural ? 'Uses this run’s raw Toxic-BERT score.' : 'Uses this run’s toxicity rules.'} {result.mode}.</p>
      {neuralReady && result.mode === modes.fallback && <p>Neural models are now ready. Select Analyse to compare.</p>}
    </div>}
  </section>;
}

type Highlight = { start: number; end: number; evidence: Evidence[] };
function highlights(evidence: Evidence[]) {
  const groups: Highlight[] = [];
  for (const item of evidence) {
    const last = groups.at(-1);
    if (last && item.start < last.end) {
      last.end = Math.max(last.end, item.end);
      last.evidence.push(item);
    } else {
      groups.push({ start: item.start, end: item.end, evidence: [item] });
    }
  }
  return groups;
}

export function PhraseEvidence({ result, shield, plain, onShield }: {
  result: Analysis; shield: boolean; plain: boolean; onShield: () => void;
}) {
  const groups = highlights(result.evidence);
  const [selected, setSelected] = useState<number | null>(null);
  const [revealed, setRevealed] = useState<number[]>([]);
  const current = selected === null ? undefined : groups[selected];
  const toggleShield = () => {
    setRevealed([]);
    setSelected(null);
    onShield();
  };

  return <section className="phrase-evidence" aria-labelledby="evidence-title">
    <div className="section-heading">
      <h2 id="evidence-title">Phrase evidence</h2>
      <Toggle label="Shield Mode" enabled={shield} onChange={toggleShield} />
    </div>
    <p>{groups.length
      ? (shield ? 'Select a blurred phrase to reveal it and see why it was flagged.' : 'Select a highlighted phrase to see why it was flagged.')
      : 'No phrase was flagged in this message.'}</p>
    <blockquote className="message-excerpt">
      {groups.map(({ start, end }, index) => {
        const hidden = shield && !revealed.includes(index);
        return <Fragment key={start}>
          {result.text.slice(groups[index - 1]?.end ?? 0, start)}
          <button className={`highlight ${hidden ? 'is-shielded' : ''}`} type="button"
            aria-label={hidden ? `Reveal flagged phrase ${index + 1}` : undefined}
            aria-expanded={selected === index} aria-controls="phrase-explanation"
            onClick={() => {
              if (hidden) setRevealed([...revealed, index]);
              setSelected(selected === index ? null : index);
            }}>
            <span aria-hidden={hidden || undefined}>{result.text.slice(start, end)}</span>
          </button>
        </Fragment>;
      })}
      {result.text.slice(groups.at(-1)?.end ?? 0)}
    </blockquote>
    <div id="phrase-explanation" className={current ? 'phrase-explanation' : 'sr-only'} aria-live="polite">
      {current && <ul>
        {[...new Set(current.evidence.map((item) => plain ? item.reason : item.detail))].map((reason) => <li key={reason}>{reason}</li>)}
      </ul>}
    </div>
  </section>;
}
