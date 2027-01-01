import React, { useEffect, useId, useMemo, useState } from 'react';
import { clock } from './context-timeline.mjs';
import { checkWorksheet, defaultPlan, drawWorksheet, groupLabel, itemTarget, markItem, MARKS, MAX_NOTE, staleItems, trialReport, worksheetExport, worksheetKey } from './trial.mjs';
import { downloadBlob } from './clip-capture.mjs';

const range = i => i.end > i.start ? `${clock(i.start)} – ${clock(i.end)}` : clock(i.start);
const markLabel = {right:'Right', wrong:'Wrong', unclear:'Unclear'};
function stored(sha) {
  try { const text = localStorage.getItem(worksheetKey(sha)); return text ? checkWorksheet(JSON.parse(text), sha) : null; } catch { return null; }
}

// A check of this timeline against its own video, marked by the person watching.
// The worksheet stays in this browser; nothing is uploaded.
export default function Trial({record, matched, onOpen}) {
  const id = useId(), sha = record.source.sha256;
  const [sheet, setSheet] = useState(() => stored(sha)), [at, setAt] = useState(0), [plan, setPlan] = useState(defaultPlan), [fault, setFault] = useState(''), [sure, setSure] = useState(false);
  useEffect(() => { setSheet(stored(sha)); setAt(0); setFault(''); setSure(false); }, [sha]);
  const report = useMemo(() => sheet ? trialReport(sheet) : null, [sheet]);
  function keep(next) {
    setSheet(next);
    try { if (next) localStorage.setItem(worksheetKey(sha), JSON.stringify(next)); else localStorage.removeItem(worksheetKey(sha)); setFault(''); }
    catch { setFault('This browser could not keep the worksheet. Download it before closing the page.'); }
  }
  function start(event) {
    event.preventDefault();
    try { const next = drawWorksheet(record, {plan, seed:Math.floor(Math.random() * 2 ** 31)}); keep(next); setAt(0); show(next.items[0]); }
    catch (error) { setFault(error.message); }
  }
  // The worksheet may come from an earlier analysis of this recording, so each moment is found again in the timeline open now.
  const show = item => { const to = itemTarget(record, item); onOpen(to.sample, to.seconds); };
  const stale = useMemo(() => sheet ? staleItems(record, sheet) : 0, [record, sheet]);
  function go(n) { const to = Math.max(0, Math.min(sheet.items.length - 1, n)); setAt(to); show(sheet.items[to]); }
  function mark(value) {
    const item = sheet.items[at], next = markItem(sheet, item.id, {mark:item.mark === value ? null : value});
    keep(next);
    if (item.mark !== value) { const later = next.items.findIndex((i, n) => n > at && !i.mark); if (later >= 0) { setAt(later); show(next.items[later]); } }
  }
  const number = key => <label>{{per_kind:'Of each kind of entry', quiet:'Quiet stretches', unmeasured:'Unmeasured stretches'}[key]}
    <input type="number" min="0" max="50" step="1" value={plan[key]} onChange={e => setPlan(old => ({...old, [key]:Number(e.target.value)}))} /></label>;

  if (record.live) return null;
  const item = sheet?.items[at];
  return <section className="trial" aria-labelledby={`${id}-title`}>
    <h3 id={`${id}-title`}>Check this timeline against the video</h3>
    {!sheet && <>
      <p>The app picks a sample of timeline entries, of quiet stretches and of stretches that were not measured. You watch each moment and mark it right, wrong or unclear. The worksheet stays in this browser and nothing is sent anywhere.</p>
      <form className="trial-plan" onSubmit={start}>
        {number('per_kind')}{number('quiet')}{number('unmeasured')}
        <div><button className="button primary" disabled={!matched}>Start a check</button>{!matched && <small>Open the recording this timeline was made from first, so each moment can be watched.</small>}</div>
      </form>
    </>}
    {sheet && item && <>
      <p className="trial-progress" role="status">{report.marked} of {report.sampled} marked. {matched ? 'Play or step the video around each moment before you mark it.' : 'Open the recording this timeline was made from to watch each moment.'}</p>
      {stale > 0 && <p className="trial-fault" role="status">This worksheet was drawn from a different analysis of this recording: {stale} of its {sheet.items.length} items are not in the timeline open now as they were. Each still opens at its own time in the video. To check this timeline, download the worksheet if you want to keep it, remove it, and start a new check.</p>}
      <div className="trial-item">
        <small>Item {at + 1} of {sheet.items.length} · {groupLabel(item.group)}</small>
        <strong>{range(item)} · {item.label}</strong>
        <p>{item.question}</p>
        <div className="trial-marks" role="group" aria-label="Your mark">
          {MARKS.map(m => <button type="button" key={m} className={`button ${m}`} aria-pressed={item.mark === m} onClick={() => mark(m)}>{markLabel[m]}</button>)}
        </div>
        <label htmlFor={`${id}-note`}>Note (optional, kept with the worksheet)</label>
        <input id={`${id}-note`} maxLength={MAX_NOTE} value={item.note} onChange={e => keep(markItem(sheet, item.id, {note:e.target.value}))} />
        <div className="trial-steps">
          <button type="button" className="button" onClick={() => show(item)}>Show this moment</button>
          <button type="button" className="button" disabled={at === 0} onClick={() => go(at - 1)}>Previous</button>
          <button type="button" className="button" disabled={at === sheet.items.length - 1} onClick={() => go(at + 1)}>Next</button>
        </div>
      </div>
      <h4>Counts so far</h4>
      <ul className="trial-report">{report.rows.map(r => <li key={r.group}>{r.text}</li>)}</ul>
      <ul className="trial-notes">{report.notes.map(n => <li key={n}>{n}</li>)}</ul>
      <div className="trial-steps">
        <button type="button" className="button" onClick={() => downloadBlob(new Blob([worksheetExport(sheet)], {type:'application/json'}), `trial-worksheet-${sha.slice(0, 12)}.json`)}>Download worksheet and counts</button>
        {sure ? <><span>Remove this worksheet and its marks from this browser?</span><button type="button" className="button" onClick={() => { keep(null); setSure(false); }}>Yes, remove it</button><button type="button" className="button" onClick={() => setSure(false)}>Keep it</button></>
          : <button type="button" className="button" onClick={() => setSure(true)}>Remove worksheet</button>}
      </div>
    </>}
    {fault && <p className="trial-fault" role="alert">{fault}</p>}
  </section>;
}
