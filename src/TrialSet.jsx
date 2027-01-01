import React, { useId, useMemo, useRef, useState } from 'react';
import { combineTrials, trialSetExport, trialThresholds, whatIf, MAX_LABEL, MAX_RECORDINGS } from './trial-set.mjs';
import { checkWorksheet } from './trial.mjs';
import { latestOnly } from './period.mjs';
import { clock } from './context-timeline.mjs';
import { downloadBlob } from './clip-capture.mjs';

const MAX_BYTES = 4 * 1024 ** 2;

// Marks from several checked recordings, counted together. Worksheets are read in this page and stay on this computer.
export default function TrialSet() {
  const id = useId();
  const newest = useRef(null); newest.current ??= latestOnly();
  const [sheets, setSheets] = useState([]), [fault, setFault] = useState(''), [setting, setSetting] = useState(trialThresholds[0].id), [typed, setTyped] = useState('');
  async function choose(event) {
    const files = [...event.target.files]; event.target.value = '';
    if (!files.length) return;
    // A choice made while an earlier one is still being read replaces it, whichever ends first.
    const done = await newest.current(async () => {
      if (files.length < 2 || files.length > MAX_RECORDINGS) throw Error(`Choose 2 to ${MAX_RECORDINGS} worksheet files together, one for each recording.`);
      const opened = [];
      for (const file of files) {
        if (file.size > MAX_BYTES) throw Error(`${file.name} is larger than 4 MiB, so it was not opened.`);
        let value; try { value = JSON.parse(await file.text()); } catch { throw Error(`${file.name} is not a trial worksheet from this app.`); }
        try { opened.push({file:file.name, worksheet:checkWorksheet(value), label:''}); } catch (error) { throw Error(`${file.name}: ${error.message}`); }
      }
      combineTrials(opened); // Refuses the same recording twice before anything is shown.
      return opened;
    });
    if (!done) return;
    if (done.error) setFault(done.error.message); else { setSheets(done.value); setFault(''); }
  }
  const report = useMemo(() => { if (sheets.length < 2) return null; try { return combineTrials(sheets); } catch (error) { return {error:error.message}; } }, [sheets]);
  const values = typed.split(/[,\s]+/).filter(Boolean).map(Number);
  const guide = useMemo(() => { if (!report || report.error || !values.length) return null; try { return whatIf(sheets, setting, values); } catch (error) { return {error:error.message}; } }, [sheets, report, setting, typed]);

  return <section className="period trial-set" aria-labelledby={`${id}-title`}>
    <p className="eyebrow">YOUR OWN RECORDINGS · SEVERAL CHECKS TOGETHER</p>
    <h2 id={`${id}-title`}>Combine checks of several recordings</h2>
    <p className="hint">Open the worksheets you downloaded after checking each recording against its video. Give each a label such as day, night or rain. The worksheets are read here and stay on this computer.</p>
    <label className="button period-open">Open trial worksheets<input type="file" multiple accept=".json,application/json" onChange={choose} aria-label="Open trial worksheets" /></label>
    {fault && <p className="recognition-error" role="alert">{fault}</p>}
    {report?.error && <p className="recognition-error" role="alert">{report.error}</p>}
    {sheets.length > 0 && <table className="period-cameras"><caption>Recordings and their labels</caption>
      <thead><tr><th scope="col">Worksheet</th><th scope="col">Recording</th><th scope="col">Label</th><th scope="col">Marked</th></tr></thead>
      <tbody>{sheets.map((s, i) => { const marked = s.worksheet.items.filter(item => item.mark).length; return <tr key={s.worksheet.recording.sha256}>
        <td>{s.file}</td><td>{s.worksheet.recording.sha256.slice(0, 12)}… · {clock(s.worksheet.recording.extent_seconds)}</td>
        <td><input aria-label={`Label for recording ${i + 1}`} value={s.label} maxLength={MAX_LABEL} placeholder="day, night, rain…" onChange={e => setSheets(list => list.map((x, n) => n === i ? {...x, label:e.target.value} : x))} /></td>
        <td>{marked} of {s.worksheet.items.length}</td></tr>; })}</tbody></table>}
    {report && !report.error && <>
      <h3 id={`${id}-counts`}>Counts across these recordings</h3>
      <p className="hint">Kinds with the most wrong and unclear marks come first.</p>
      <ol className="trial-set-rows" aria-labelledby={`${id}-counts`}>{report.rows.map(r => <li key={r.group}>
        <p>{r.text}</p>
        {report.labels.length > 1 && <table><caption>{r.label}, by label</caption><thead><tr><th scope="col">Label</th><th scope="col">Right</th><th scope="col">Wrong</th><th scope="col">Unclear</th><th scope="col">Sampled</th></tr></thead>
          <tbody>{r.by_label.map(l => <tr key={l.label}><th scope="row">{l.label}</th><td>{l.right}</td><td>{l.wrong}</td><td>{l.unclear}</td><td>{l.sampled}</td></tr>)}</tbody></table>}
      </li>)}</ol>
      <ul className="trial-notes">{report.notes.map(n => <li key={n}>{n}</li>)}</ul>

      <h3>What another setting would have listed</h3>
      <p className="hint">One setting at a time, from the sampled entries only. This is a guide to what to try next, not a result.</p>
      <div className="trial-set-guide">
        <label>Setting <select value={setting} onChange={e => setSetting(e.target.value)}>{trialThresholds.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
        <label>Values to compare, in seconds <input value={typed} onChange={e => setTyped(e.target.value)} placeholder="2, 4, 8" inputMode="text" /></label>
      </div>
      {guide?.error && <p className="recognition-error" role="alert">{guide.error}</p>}
      {guide && !guide.error && <div role="status"><ul className="trial-report">{guide.rows.map(r => <li key={r.value}>{r.text}</li>)}</ul>
        <ul className="trial-notes">{guide.notes.map(n => <li key={n}>{n}</li>)}</ul></div>}

      <div className="period-actions"><button type="button" className="button" onClick={() => downloadBlob(new Blob([trialSetExport(report)], {type:'application/json'}), 'trial-combined-report.json')}>Download combined report</button></div>
    </>}
  </section>;
}
