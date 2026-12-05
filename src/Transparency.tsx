import { prototypes } from '../presets.mjs';
import { contexts, modelEvidenceMinDelta, thresholdMargin, verdictLabel, type Analysis } from './analysis.ts';

export function Transparency({ result, shield }: { result: Analysis | null; shield: boolean }) {
  return <details className="transparency" id="transparency">
    <summary><span>AI Transparency Drawer</span><span className="summary-note">Models, thresholds, and evidence</span></summary>
    <div className="drawer-body">
      {result ? <>
        <div className="drawer-grid">
          <section>
            <h2>Run details</h2>
            <p><strong>{result.mode}</strong></p>
            {result.neural ? <>
              <p>{result.neural.runtime} · {result.neural.source === 'remote' ? 'Hugging Face model files' : 'Local model files'}</p>
              <ul>{result.neural.models.map(({ id, revision, dtype, license }) => (
                <li key={id}><strong>{id}</strong> · {dtype} · {license}<br /><code>{revision}</code></li>
              ))}</ul>
            </> : <p>Pattern and lexicon rules ran on this message. Neural scores and similarities are unavailable.</p>}
            <dl className="metric-list">
              {result.signal && <>
                <dt>Toxic-BERT inference</dt><dd>{result.signal.toxicityMs.toFixed(2)} ms</dd>
                <dt>MiniLM inference</dt><dd>{result.signal.embeddingMs.toFixed(2)} ms</dd>
              </>}
              <dt>Sentence removal and re-scoring</dt><dd>{result.attributionMs.toFixed(2)} ms</dd>
              <dt>Total analysis</dt><dd>{result.analysisMs.toFixed(2)} ms</dd>
            </dl>
          </section>
          <section>
            <h2>Scores and cutoffs</h2>
            <p>{contexts[result.context].label} · {verdictLabel(result.verdict)}</p>
            <dl className="metric-list">
              <dt>Raw Toxic-BERT maximum</dt><dd>{result.modelToxicity?.toFixed(4) ?? 'Unavailable'}</dd>
              <dt>Rule toxicity</dt><dd>{result.patternToxicity.toFixed(4)}</dd>
              <dt>Rule manipulation</dt><dd>{result.patternManipulation.toFixed(4)}</dd>
              <dt>Verdict with rules only</dt><dd>{verdictLabel(result.rulesOnlyVerdict)}</dd>
              <dt>Context adjustment</dt><dd>+{result.contextBoost.toFixed(4)}</dd>
              <dt>Toxicity Caution / High</dt><dd>{result.thresholds.toxicity.map((value) => value.toFixed(2)).join(' / ')}</dd>
              <dt>Manipulation Caution / High</dt><dd>{result.thresholds.manipulation.map((value) => value.toFixed(2)).join(' / ')}</dd>
            </dl>
            <p>Scores within {thresholdMargin.toFixed(2)} of a cutoff are treated as uncertain. A model-only sentence highlight needs a score drop of at least {modelEvidenceMinDelta.toFixed(2)}.</p>
            {result.signal && <dl className="metric-list">
              {result.signal.labels.map(({ label, score }) => <FragmentMetric key={label} label={label} value={score.toFixed(4)} />)}
            </dl>}
          </section>
        </div>
        <section>
          <h2>Sentence removal deltas</h2>
          <p>Each row recomputes both scores after removing that sentence. A positive delta means the score fell.</p>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Sentence removal scores">
            <table>
              <thead><tr><th scope="col">Sentence removed</th><th scope="col">Toxicity Δ</th><th scope="col">Manipulation Δ</th></tr></thead>
              <tbody>
                {result.attribution.map(({ span, start, end, delta }, index) => {
                  const hidden = shield && result.evidence.some((item) => item.start < end && item.end > start);
                  return <tr key={start}>
                    <th scope="row">{hidden ? `Sentence ${index + 1} · hidden by Shield Mode` : span}</th>
                    <td>{delta.toxicity.toFixed(4)}</td><td>{delta.manipulation.toFixed(4)}</td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
        </section>
      </> : <p>Analyse a message to see its model scores, thresholds, and sentence-removal deltas.</p>}
      <section>
        <h2>MiniLM comparison sentences</h2>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Prototype similarities">
          <table>
            <thead><tr><th scope="col">Prototype</th><th scope="col">Cosine similarity</th></tr></thead>
            <tbody>{Object.entries(prototypes).map(([key, prototype]) => (
              <tr key={key}><th scope="row">{prototype}</th><td>{result?.signal?.similarities[key]?.toFixed(4) ?? 'Unavailable'}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </section>
      <section>
        <h2>Limits and bias</h2>
        <p>SafeScroll is a decision-support and literacy aid. Scores describe signals in one English message. Sarcasm, dialect, identity terms, and missing history can affect scores. Toxic-BERT can flag quoted or reclaimed language. MiniLM measures wording similarity and can miss unfamiliar tactics. Pattern rules miss wording outside their list. Longer token sequences may be truncated by the models.</p>
        <p><strong>Calibration example</strong> Some direct insults trigger Toxic-BERT even when the rules find no match. Paste “You are an obnoxious jerk and everyone here is sick of you.” to see the raw Toxic-BERT score and the verdict with rules alone.</p>
        <p>Model licences · Unitary’s upstream Toxic-BERT is Apache-2.0. Xenova’s MiniLM conversion is Apache-2.0.</p>
      </section>
    </div>
  </details>;
}

function FragmentMetric({ label, value }: { label: string; value: string }) {
  return <><dt>{label}</dt><dd>{value}</dd></>;
}
