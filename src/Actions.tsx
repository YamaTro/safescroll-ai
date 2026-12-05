import { useRef, useState, type KeyboardEvent } from 'react';
import type { Analysis } from './analysis.ts';
import { downloadReport, type Report } from './report.ts';

const tabs = ['Safe Replies', 'Document & Report', 'Support Resources'] as const;
const resources = [
  ['Crisis Text Line', 'https://www.crisistextline.org/'],
  ['StopBullying.gov', 'https://www.stopbullying.gov/'],
  ['Cyber Civil Rights Initiative', 'https://cybercivilrights.org/'],
  ['Find A Helpline', 'https://findahelpline.org/'],
] as const;

function replies(result: Analysis) {
  const publicComment = result.context === 'public';
  return [
    ['Firm Boundary', publicComment ? 'Please keep your comments focused on the work.' : 'I’m keeping my personal details private. Please respect that.'],
    ['Gray-Rock', publicComment ? 'I’ve seen your comment.' : 'I’m going to leave it there. Take care.'],
    ['No-Reply', 'Save a copy for your records and leave the message unanswered.'],
  ];
}

export function ReportEvidence({ report }: { report: Report }) {
  if (!report.evidence.length) return <p>No specific phrase was flagged.</p>;
  return <ul className="report-evidence">
    {report.evidence.map(({ excerpt, reasons }, index) => (
      <li key={index}>
        <p><strong>{reasons.join(' ')}</strong></p>
        <blockquote><mark>{excerpt}</mark></blockquote>
      </li>
    ))}
  </ul>;
}

export function PrintReport({ report }: { report: Report }) {
  return <article className="print-report">
    <h1>{report.title}</h1>
    <p>Analysed at {report.analysedAt}</p>
    <p>{report.context} · {report.verdict}</p>
    <p>{report.mode}</p>
    <p>Surface toxicity {report.surfaceToxicity.level} ({report.surfaceToxicity.score.toFixed(4)})</p>
    <p>Covert-manipulation risk {report.covertManipulation.level} ({report.covertManipulation.score.toFixed(4)})</p>
    <h2>Flagged evidence with automatic redaction</h2>
    <ReportEvidence report={report} />
    <p>Review the excerpts for identifying details before sharing.</p>
  </article>;
}

export function Actions({ result, report }: { result: Analysis | null; report: Report | null }) {
  const [active, setActive] = useState(0);
  const [feedback, setFeedback] = useState<{ timestamp: string | undefined; text: string } | null>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const notice = feedback && feedback.timestamp === result?.timestamp ? feedback.text : '';

  function setNotice(text: string) {
    setFeedback({ timestamp: result?.timestamp, text });
  }

  function select(index: number) {
    setActive(index);
    setFeedback(null);
  }

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let target: number;
    switch (event.key) {
      case 'ArrowLeft': target = (index + tabs.length - 1) % tabs.length; break;
      case 'ArrowRight': target = (index + 1) % tabs.length; break;
      case 'Home': target = 0; break;
      case 'End': target = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    select(target);
    refs.current[target]?.focus();
  }

  async function copy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`${label} copied.`);
    } catch {
      setNotice('Clipboard access is unavailable. You can select and copy the template.');
    }
  }

  function exportReport(format: 'md' | 'json') {
    if (!report) return;
    downloadReport(report, format);
    setNotice(format === 'md' ? 'Markdown download started.' : 'JSON download started.');
  }

  return <section className="actions" aria-labelledby="actions-title">
    <h2 id="actions-title">Choose your next step</h2>
    <div role="tablist" className="tabs" aria-label="Action support">
      {tabs.map((tab, index) => (
        <button key={tab} type="button" role="tab" id={`action-tab-${index}`}
          ref={(button) => { refs.current[index] = button; }}
          aria-selected={active === index} aria-controls={`action-panel-${index}`}
          tabIndex={active === index ? 0 : -1} onClick={() => select(index)}
          onKeyDown={(event) => onTabKey(event, index)}>{tab}</button>
      ))}
    </div>
    <div role="tabpanel" id="action-panel-0" aria-labelledby="action-tab-0" hidden={active !== 0} tabIndex={0}>
      {result ? <ul className="reply-list">
        {replies(result).map(([label, text]) => <li key={label}>
          <div><h3>{label}</h3><p>{text}</p></div>
          <button className="secondary small" type="button" onClick={() => void copy(label, text)} aria-label={`Copy ${label}`}>Copy</button>
        </li>)}
      </ul> : <p className="panel-note">Analyse a message to see reply options for its context.</p>}
    </div>
    <div role="tabpanel" id="action-panel-1" aria-labelledby="action-tab-1" hidden={active !== 1} tabIndex={0}>
      {report ? <div className="report-panel">
        <p>Exports include the verdict and flagged excerpts. Review the redacted evidence before sharing.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="secondary" onClick={() => exportReport('md')}>Download Markdown</button>
          <button type="button" className="secondary" onClick={() => exportReport('json')}>Download JSON</button>
          <button type="button" className="secondary" onClick={() => window.print()}>Print report</button>
        </div>
        <details className="report-preview">
          <summary>Preview redacted evidence</summary>
          <ReportEvidence report={report} />
        </details>
      </div> : <p className="panel-note">Analyse a message to create an evidence report.</p>}
    </div>
    <div role="tabpanel" id="action-panel-2" aria-labelledby="action-tab-2" hidden={active !== 2} tabIndex={0}>
      <div className="support-panel">
        <p>You can block or mute the account and save evidence. Talk to a trusted adult or a support contact if you need help.</p>
        <ul className="resource-list">
          {resources.map(([name, url]) => <li key={url}><a href={url} target="_blank" rel="noopener noreferrer">{name}<span aria-hidden="true">↗</span><span className="sr-only"> (opens in a new tab)</span></a></li>)}
        </ul>
        <p><strong>In an emergency, call your local emergency number.</strong></p>
      </div>
    </div>
    <div className={notice ? 'action-notice' : 'sr-only'} role="status">{notice}</div>
  </section>;
}
