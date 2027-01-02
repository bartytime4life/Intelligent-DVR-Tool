import React, { useId, useMemo, useRef, useState } from 'react';
import { buildContext, clock } from './context-timeline.mjs';
import { MAX_SAVED_BYTES, SAVED_SCHEMA, openSavedTimeline } from './saved-timeline.mjs';
import { SAVED_LIVE_SCHEMA, openSavedLive } from './saved-live.mjs';
import { askPeriod, buildPeriod, periodChapters, periodExport, latestOnly, proposeOffsets, typedOffset, MAX_CAMERAS, MIN_CAMERAS, MAX_NAME } from './period.mjs';
import { MAX_QUESTION } from './timeline-search.mjs';
import { downloadBlob } from './clip-capture.mjs';

const PAGE = 20, WIDTH = 1000;
const range = e => e.end > e.start ? `${clock(e.start)} – ${clock(e.end)}` : clock(e.start);
const shown = e => !['measured', 'not-measured'].includes(e.kind);

async function read(file) {
  if (file.size > MAX_SAVED_BYTES) throw Error(`${file.name} is larger than 64 MiB, so it was not opened.`);
  let value; try { value = JSON.parse(await file.text()); } catch { throw Error(`${file.name} is not a saved timeline from this app.`); }
  if (value?.schema === SAVED_LIVE_SCHEMA) { const saved = openSavedLive(value); return {file:file.name, record:buildContext(saved.run, {patterns:saved.patterns, health:saved.run.health})}; }
  if (value?.schema !== SAVED_SCHEMA) throw Error(`${file.name} is not a saved timeline. Use Save timeline file on a recording's timeline or a live timeline first.`);
  const saved = openSavedTimeline(value);
  // A recording's own name can carry its start time; the saved file's name does not.
  return {file:saved.name ?? file.name, record:buildContext(saved.run, {patterns:saved.patterns, people:saved.people, health:saved.health, sound:saved.sound, printedClock:saved.printedClock})};
}

// Two to four saved timelines on one shared clock. Read-only: no video is opened here, and each camera is read on its own.
export default function Period() {
  const id = useId();
  const newest = useRef(null); newest.current ??= latestOnly();
  const [cameras, setCameras] = useState([]), [basis, setBasis] = useState(null), [confirmed, setConfirmed] = useState(false), [fault, setFault] = useState('');
  const [text, setText] = useState(''), [reply, setReply] = useState(null), [limit, setLimit] = useState(PAGE), [only, setOnly] = useState('');

  async function choose(event) {
    const files = [...event.target.files]; event.target.value = '';
    if (!files.length) return;
    // Reading can take a while. A choice made while an earlier one is still being read replaces it, whichever ends first.
    const done = await newest.current(async () => {
      if (files.length < MIN_CAMERAS || files.length > MAX_CAMERAS) throw Error(`Choose ${MIN_CAMERAS} to ${MAX_CAMERAS} saved timeline files together.`);
      const opened = []; for (const file of files) opened.push(await read(file));
      const proposal = proposeOffsets(opened), used = new Set();
      const named = opened.map((c, i) => {
        let name = (c.record.source.camera || 'Camera').slice(0, MAX_NAME - 6);
        if (used.has(name) || opened.filter(o => o.record.source.camera === c.record.source.camera).length > 1) name = `${name} ${i + 1}`;
        used.add(name);
        return {...c, name, offset:proposal.offsets[i], typed:String(proposal.offsets[i])};
      });
      return {named, basis:proposal.basis};
    });
    if (!done) return;
    if (done.error) { setFault(done.error.message); return; }
    setCameras(done.value.named); setBasis(done.value.basis); setConfirmed(false); setFault(''); setReply(null); setOnly(''); setLimit(PAGE);
  }
  const made = useMemo(() => {
    if (cameras.length < MIN_CAMERAS) return null;
    try { const period = buildPeriod(cameras, {confirmed, basis}); return {period, ...periodChapters(period)}; } catch (error) { return {error:error.message}; }
  }, [cameras, confirmed, basis]);
  const period = made?.period;
  const edit = (i, patch) => { setCameras(list => list.map((c, n) => n === i ? {...c, ...patch} : c)); setReply(null); };
  function offset(i, typed) {
    const patch = typedOffset(typed), value = patch.offset;
    edit(i, patch);
    setFault(value === null ? 'An offset is a number of seconds such as 12.5, or a time such as 1:05. Put a minus sign in front to start that camera earlier.' : '');
    if (value !== null) setConfirmed(true); // Setting an offset by hand is the person's own statement of it.
  }
  const ask = event => { event.preventDefault(); if (period) { setReply(askPeriod(period, text)); setLimit(PAGE); } };
  const entries = period ? (reply ? reply.entries : period.entries.filter(shown)).filter(e => !only || e.camera === only) : [];
  const x = t => t / period.extent_seconds * WIDTH;

  return <section className="period" aria-labelledby={`${id}-title`}>
    <p className="eyebrow">SEVERAL CAMERAS · ONE PERIOD</p>
    <h2 id={`${id}-title`}>Several cameras, one period</h2>
    <p className="hint">Open {MIN_CAMERAS} to {MAX_CAMERAS} saved timeline files together to read them on one shared clock. Each camera is read on its own: a track number belongs to one camera, and nothing here says that anyone on one camera is the one on another. No video is opened.</p>
    <label className="button period-open">Open saved timelines for one period<input type="file" multiple accept=".json,application/json" onChange={choose} aria-label="Open saved timelines for one period" /></label>
    {fault && <p className="recognition-error" role="alert">{fault}</p>}
    {made?.error && !fault && <p className="recognition-error" role="alert">{made.error}</p>}
    {cameras.length > 0 && <>
      <table className="period-cameras"><caption>Cameras and their offsets on the shared clock</caption>
        <thead><tr><th scope="col">Camera name</th><th scope="col">File</th><th scope="col">Starts this long after the period’s zero</th><th scope="col">Covers</th></tr></thead>
        <tbody>{cameras.map((c, i) => <tr key={c.file + i}>
          <td><input aria-label={`Name of camera ${i + 1}`} value={c.name} maxLength={MAX_NAME} onChange={e => edit(i, {name:e.target.value})} /></td>
          <td>{c.file}<small> · {c.record.source.kind === 'live' ? 'live, no recording' : 'recording'}</small></td>
          <td><input aria-label={`Offset of ${c.name || `camera ${i + 1}`} in seconds`} value={c.typed} inputMode="text" onChange={e => offset(i, e.target.value)} /></td>
          <td>{period ? `${clock(period.cameras[i].start)} – ${clock(period.cameras[i].end)}` : '—'}</td></tr>)}</tbody></table>
      {period && <div className="period-confirm" role="status">
        <p>{period.summary.at(-1)}</p>
        {!confirmed && <button type="button" className="button" onClick={() => setConfirmed(true)}>{basis ? 'Confirm these offsets' : 'These cameras do start together'}</button>}
      </div>}
    </>}
    {period && <>
      <div className="period-lanes" role="img" aria-label={`People and objects on ${period.cameras.length} cameras over ${clock(period.extent_seconds)}. The lists below say the same in words.`}>
        {period.cameras.map(c => <React.Fragment key={c.name}><span>{c.name}</span>
          <svg viewBox={`0 0 ${WIDTH} 22`} preserveAspectRatio="none">
            <rect className="lane" x="0" y="0" width={WIDTH} height="22" />
            {c.record.entries.filter(e => e.channel === 'objects' && e.kind === 'not-measured').map(e => <rect key={e.id} className="blind" x={x(e.start)} y="0" width={Math.max(1, x(e.end) - x(e.start))} height="22" />)}
            {c.record.entries.filter(e => e.channel === 'objects' && ['track', 'sighting'].includes(e.kind)).flatMap(e => (e.segments || [[e.start, e.end]]).map(([a, b], n) =>
              <rect key={`${e.id}-${n}`} className="found" x={x(a)} y="5" width={Math.max(2, x(b) - x(a))} height="12" />))}
          </svg></React.Fragment>)}
        <span /><div className="period-axis"><span>0:00.0</span><span>{clock(period.extent_seconds)}</span></div>
      </div>
      <p className="context-key"><i/> Grey time was not measured on that camera. It does not mean nothing happened.</p>

      <h3>Summary</h3>
      <ul className="period-summary">{period.summary.slice(0, -1).map(s => <li key={s}>{s}</li>)}</ul>

      <h3 id={`${id}-chapters`}>Chapters for the period</h3>
      <ol className="period-chapters" aria-labelledby={`${id}-chapters`}>{made.chapters.slice(0, 60).map(c => <li key={c.id}>
        <span>{range(c)}</span><strong>{c.title}</strong>
        {c.lines.map(l => <small key={l.camera}>{l.text}</small>)}</li>)}</ol>
      {(made.chapters.length > 60 || made.chapters_omitted > 0) && <p className="hint">{made.chapters.length - 60 + made.chapters_omitted} later chapters are in the download.</p>}

      <h3>Find across the cameras</h3>
      <form onSubmit={ask} className="find-ask-line">
        <label htmlFor={`${id}-q`}>Search or question, with times on the shared clock</label>
        <input id={`${id}-q`} type="text" value={text} maxLength={MAX_QUESTION} onChange={e => setText(e.target.value)} placeholder="how many people after 0:30" autoComplete="off" />
        <button type="submit" className="button">Find</button>
        {reply && <button type="button" className="text-button" onClick={() => { setReply(null); setLimit(PAGE); }}>Show everything</button>}
      </form>
      {reply && <ul className="period-answers" aria-label="One answer for each camera">{reply.answers.map(a => <li key={a.camera}>{a.text}</li>)}</ul>}
      <p className="hint">Answers come from fixed rules, one for each camera. They are never combined, and no AI model reads the question.</p>

      <div className="period-filter"><h3 id={`${id}-entries`}>{reply ? 'Entries behind the answers' : 'Entries'}</h3>
        <label>Camera <select aria-label="Show entries from" value={only} onChange={e => { setOnly(e.target.value); setLimit(PAGE); }}><option value="">All cameras</option>{period.cameras.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}</select></label></div>
      {entries.length ? <ul className="context-entries period-entries" aria-labelledby={`${id}-entries`}>{entries.slice(0, limit).map(e => <li key={e.id}><div className={e.kind === 'not-measured' ? 'gap' : undefined}>
        <span>{range(e)}</span><strong>{e.camera}</strong><span>{e.label}</span></div></li>)}</ul> : <p>No entries.</p>}
      {entries.length > limit && <button type="button" className="button" onClick={() => setLimit(n => n + PAGE * 4)}>Show more of {entries.length - limit} entries</button>}

      <div className="period-actions"><button type="button" className="button" onClick={() => downloadBlob(new Blob([periodExport(period)], {type:'application/json'}), 'dvr-period.json')}>Download period JSON</button></div>
      <details className="context-limits"><summary>What this can and cannot tell you</summary><ul>{[...period.limits, ...made.limits].map(l => <li key={l}>{l}</li>)}</ul></details>
    </>}
  </section>;
}
