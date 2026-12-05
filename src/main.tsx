import { useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { presets } from '../presets.mjs';
import { Actions, PrintReport } from './Actions.tsx';
import { PhraseEvidence, Results, Toggle } from './Results.tsx';
import { Transparency } from './Transparency.tsx';
import { contexts, maxMessageLength, modes, validateMessage, type Analysis, type Context } from './analysis.ts';
import { createReport } from './report.ts';
import { useAnalyser } from './useAnalyser.ts';
import './styles.css';

const presetDetails: Record<keyof typeof presets, { description: string; style: string }> = {
  'Covert Risk': { description: 'A friendly DM asking for private details', style: 'caution' },
  'Overt Harassment': { description: 'Gender-based exclusion in a comment', style: 'high' },
  'Heated but Safe': { description: 'Blunt feedback about code', style: 'low' },
};

function App() {
  const { status, run, source } = useAnalyser();
  const [message, setMessage] = useState('');
  const [context, setContext] = useState<Context>('public');
  const [preset, setPreset] = useState<keyof typeof presets | null>(null);
  const [result, setResult] = useState<Analysis | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [plain, setPlain] = useState(false);
  const [contrast, setContrast] = useState(false);
  const [shieldPreference, setShieldPreference] = useState<boolean | null>(null);
  const [originalVisible, setOriginalVisible] = useState(false);
  const shield = shieldPreference ?? (result?.verdict === 'High');
  const protectOriginal = Boolean(shield && result?.evidence.length && !originalVisible);
  const report = result ? createReport(result) : null;

  async function submit(text: string, analysisContext: Context) {
    const invalid = validateMessage(text);
    setError(invalid ?? '');
    if (invalid) return;
    setBusy(true);
    setResult(null);
    setOriginalVisible(false);
    try {
      setResult(await run(text, analysisContext));
    } catch {
      setError('This message could not be analysed. Try a shorter excerpt.');
    } finally {
      setBusy(false);
    }
  }

  function pickPreset(name: keyof typeof presets) {
    setPreset(name);
    const text = presets[name];
    setMessage(text);
    void submit(text, context);
  }

  function changeContext(value: Context) {
    setContext(value);
    if (result) void submit(message, value);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(message, context);
  }

  return <div className="app" data-contrast={contrast ? 'high' : undefined}>
    <a href="#main" className="skip-link">Skip to analysis</a>
    <header className="app-header">
      <div className="header-inner">
        <div className="brand"><span className="brand-mark" aria-hidden="true" /><span>SafeScroll <span className="brand-ai">AI</span></span></div>
        <div className="header-tools">
          <p className="privacy-badge" aria-label="100% On-Device AI. 0 bytes of message text sent."><span aria-hidden="true" />100% On-Device AI · 0 bytes sent</p>
          <div className="toggles" aria-label="Accessibility settings" role="group">
            <Toggle label="Plain Language" enabled={plain} onChange={() => setPlain(!plain)} />
            <Toggle label="High contrast" enabled={contrast} onChange={() => setContrast(!contrast)} />
          </div>
        </div>
      </div>
    </header>

    <main id="main" className="page" tabIndex={-1}>
      <div className="intro">
        <div>
          <h1>Check a message for risk</h1>
          <p>Look for direct harassment and quieter forms of pressure in comments and DMs.</p>
        </div>
        <section className="model-status" aria-label="Model status">
          <div className="mode-line" role="status">
            <span className={`model-dot model-${status.kind}`} aria-hidden="true" />
            {status.kind === 'ready' ? modes.neural : modes.fallback}
          </div>
          {status.kind === 'loading' && <>
            <div className="load-note">
              <span>{status.stage}</span>
              {status.progress !== null && <span>{Math.floor(status.progress)}%</span>}
            </div>
            <progress aria-label="Neural model weight loading" max={100} value={status.progress ?? undefined} />
            <p>{source === 'local' ? 'Reading model files from this machine.' : 'The first visit downloads model files. You can analyse while they load.'}</p>
          </>}
          {status.kind === 'fallback' && <p>{status.reason}</p>}
          {status.kind === 'ready' && <p>Both neural models are ready on this device.</p>}
        </section>
      </div>

      <div className="workspace">
        <section className="composer" aria-labelledby="compose-title">
          <div className="composer-head"><h2 id="compose-title">Message</h2><span>English text</span></div>
          <form onSubmit={onSubmit} noValidate>
            <label htmlFor="message">Paste a comment or DM</label>
            <div className="message-field">
              <textarea id="message" value={message} maxLength={maxMessageLength} spellCheck={false}
                autoComplete="off" autoCorrect="off" autoCapitalize="off" translate="no"
                placeholder="Paste the message you want to check…"
                aria-describedby={error ? 'message-error message-length' : 'message-length'}
                aria-invalid={Boolean(error)} disabled={busy || protectOriginal} hidden={protectOriginal}
                onChange={(event) => {
                  setMessage(event.target.value);
                  setPreset(null);
                  setResult(null);
                  setError('');
                }} />
              {protectOriginal && <div className="protected-original">
                <p>Shield Mode is hiding the original message.</p>
                <button type="button" className="secondary" onClick={() => setOriginalVisible(true)}>Show original to edit</button>
              </div>}
            </div>
            <div className="field-meta">
              <span>{originalVisible && shield && result?.evidence.length ? <button className="text-button" type="button" onClick={() => setOriginalVisible(false)}>Hide original</button> : ''}</span>
              <span id="message-length">{message.length} / {maxMessageLength}</span>
            </div>
            {error && <p id="message-error" className="field-error" role="alert">{error}</p>}
            <label htmlFor="context">Where did it appear?</label>
            <select id="context" value={context} disabled={busy} onChange={(event) => changeContext(event.target.value as Context)}>
              {Object.entries(contexts).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
            </select>
            <button className="primary" type="submit" disabled={busy}>Analyse <span aria-hidden="true">→</span></button>
          </form>
          <div className="presets">
            <h3>Try an example</h3>
            <div className="preset-list">
              {(Object.keys(presets) as (keyof typeof presets)[]).map((name) => <button className="preset" type="button" key={name}
                disabled={busy} aria-pressed={preset === name} onClick={() => pickPreset(name)}>
                <span className={`preset-dot risk-${presetDetails[name].style}`} aria-hidden="true" />
                <span><strong>{name}</strong><small>{presetDetails[name].description}</small></span>
                <span className="preset-arrow" aria-hidden="true">↗</span>
              </button>)}
            </div>
          </div>
        </section>

        <div className="result-column">
          <Results result={result} plain={plain} busy={busy} neuralReady={status.kind === 'ready'} />
          <div hidden={!result}>
            {result && <PhraseEvidence key={result.timestamp} result={result} shield={shield} plain={plain}
              onShield={() => { setShieldPreference(!shield); setOriginalVisible(false); }} />}
          </div>
          <Actions result={result} report={report} />
        </div>
      </div>

      <Transparency result={result} shield={shield} />
      <footer className="page-footer">
        <p>SafeScroll AI is a decision-support and literacy aid. Use the result alongside your own judgment.</p>
        <p>Model files download on first use. Your message stays in this browser.</p>
      </footer>
    </main>
    {report && <PrintReport report={report} />}
  </div>;
}

createRoot(document.getElementById('root')!).render(<App />);
