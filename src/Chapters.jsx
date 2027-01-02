import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { clock } from './context-timeline.mjs';
import { buildChapters, chapterRange, length, noMomentsText, reportExport } from './chapters.mjs';
import { captureStills, stillKey } from './moment-stills.mjs';
import { textAt } from './printed-clock.mjs';
import { downloadBlob } from './clip-capture.mjs';

const PAGE = 12;
const momentText = {object:'Object or vehicle', picture:'Picture health', rule:'Rule met', most:'Most in view', pattern:'Pattern', sound:'Sound', arrival:'Comes into view', gap:'Not measured'};

// The recorder's own time beside the recording's, once a person confirmed it.
const Printed = ({record, at}) => { const text = record.printed_clock ? textAt(record.printed_clock, at) : null; return text && <small className="context-printed"> · {text}</small>; };

// Chapters and key moments for one timeline. Fixed rules only; see chapters.mjs.
export default function Chapters({record, live, matched, player, sourceKey, onOpen, onList}) {
  const report = useMemo(() => buildChapters(record), [record]);
  const [limit, setLimit] = useState(PAGE), [stills, setStills] = useState({}), [work, setWork] = useState(null), [printing, setPrinting] = useState(false);
  const job = useRef(null);
  // Pictures belong to one recording. Drop them, and stop making them, when it changes or the page leaves.
  useEffect(() => { setStills({}); setWork(null); return () => job.current?.abort(); }, [sourceKey, record.source.sha256]);
  // Settings can change the list while pictures are being made. Stills are kept by their time, so one can never
  // move to another moment; a run for the old list is stopped so its count is not shown against the new one.
  const listed = report.key_moments.map(stillKey).join(' ');
  const listedBefore = useRef(listed);
  useEffect(() => {
    if (listedBefore.current === listed) return;
    listedBefore.current = listed;
    if (job.current && !job.current.signal.aborted) { job.current.abort(); setWork(null); }
  }, [listed]);
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    window.addEventListener('afterprint', done);
    document.documentElement.classList.add('printing-report');
    window.print();
    return () => { window.removeEventListener('afterprint', done); document.documentElement.classList.remove('printing-report'); };
  }, [printing]);

  const open = item => onOpen(item.sample, item.seconds ?? item.start);
  const still = m => stills[stillKey(m)], have = report.key_moments.filter(still).length;
  async function makeStills() {
    job.current?.abort();
    const control = job.current = new AbortController();
    setStills({}); setWork({done:0});
    try {
      let done = 0;
      await captureStills(player.current?.currentSrc, report.key_moments, {signal:control.signal,
        onStill:(key, picture) => { setStills(old => ({...old, [key]:picture})); setWork({done:++done}); }});
      setWork({finished:true});
    } catch (error) { if (error.name !== 'AbortError') setWork({error:error.message}); else setWork(null); }
  }
  const name = live ? `dvr-live-${record.live.started_at.slice(0, 19).replace(/\D/g, '')}-report.json` : `dvr-${record.source.sha256.slice(0, 12)}-report.json`;
  const Row = live ? 'div' : 'button', act = item => live ? {} : {type:'button', onClick:() => open(item)};
  const moments = report.key_moments, chapters = report.chapters;

  return <div className="chapters">
    <div className="chapters-heading"><h3 id="chapters-title">Chapters</h3>
      <div className="chapters-actions">
        {!live && <button type="button" className="button" onClick={() => setPrinting(true)}>Print report</button>}
        <button type="button" className="text-button" onClick={() => downloadBlob(new Blob([reportExport(report)], {type:'application/json'}), name)}>Download chapters JSON</button>
      </div></div>
    <p className="hint">A chapter lasts while something is in view and continues across up to {length(report.settings.quiet_seconds)} with nothing found. Fixed rules name them; nothing here is a judgement about what happened.</p>
    <ol className="chapter-list" aria-labelledby="chapters-title">{chapters.slice(0, limit).map(c => <li key={c.id} className={c.kind}>
      <Row {...act(c)} className="chapter-open" aria-label={live ? undefined : `Show video at ${clock(c.start)}: ${c.title}`}>
        <span>{chapterRange(c)}<Printed record={record} at={c.start} /></span><strong>{c.title}</strong><small>{c.detail}</small></Row>
      {c.refs.length > 0 && <button type="button" className="text-button" onClick={() => onList(c.refs)} aria-label={`List ${c.refs.length} ${c.refs.length === 1 ? 'entry' : 'entries'} for the chapter at ${clock(c.start)}`}>{c.refs.length === 1 ? '1 entry' : `${c.refs.length} entries`}</button>}
    </li>)}</ol>
    {chapters.length > limit && <button type="button" className="button" onClick={() => setLimit(n => n + PAGE * 4)}>Show more of {chapters.length - limit} chapters</button>}

    <div className="chapters-heading"><h3 id="moments-title">Key moments</h3>
      {!live && moments.length > 0 && <div className="chapters-actions">
        {work && !work.finished && !work.error ? <button type="button" className="button" onClick={() => job.current?.abort()}>Stop</button> :
          <button type="button" className="button" disabled={!matched} onClick={makeStills}>{have ? 'Make stills again' : 'Add stills from the recording'}</button>}
      </div>}</div>
    {moments.length === 0 ? <p>{noMomentsText(report)}</p> : <>
      {!live && <p className="hint" role="status">{work?.error ? work.error : work?.finished ? `${have} of ${moments.length} stills made. They are kept in this page only: not saved, not in any download and never uploaded.` :
        work ? `Making stills… ${work.done} of ${moments.length}` : matched ? 'Stills are small pictures taken from the recording on this computer. They stay in this page and are never saved or uploaded.' : 'Match the original recording to add stills.'}</p>}
      <ol className="moment-list" aria-labelledby="moments-title">{moments.map(m => <li key={m.id}>
        <Row {...act(m)} className="moment-open" aria-label={live ? undefined : `Show video at ${clock(m.seconds)}: ${m.title}`}>
          {still(m) ? <img src={still(m)} alt={`Still from the recording at ${clock(m.seconds)}`} /> : <i aria-hidden="true">{still(m) === null ? 'No picture' : clock(m.seconds)}</i>}
          <span>{clock(m.seconds)} · {momentText[m.kind]}<Printed record={record} at={m.seconds} /></span><strong>{m.title}</strong></Row>
        <button type="button" className="text-button" onClick={() => onList(m.refs)} aria-label={`List ${m.refs.length} ${m.refs.length === 1 ? 'entry' : 'entries'} for the key moment at ${clock(m.seconds)}`}>{m.refs.length === 1 ? '1 entry' : `${m.refs.length} entries`}</button>
      </li>)}</ol>
      {report.key_moments_omitted > 0 && <p className="hint">The list is full. {report.key_moments_omitted} lower-ranked moments are left out here; the entries below still list them.</p>}
    </>}

    {printing && createPortal(<article className="print-report" aria-label="Recording report">
      <h1>Recording report</h1>
      <p>{record.source.camera} · recording fingerprint {record.source.sha256.slice(0, 16)}… · length {clock(record.time.extent_seconds)}{record.time.length_known ? '' : ' (full length not known)'} · printed {new Date().toLocaleString()}</p>
      <p className="print-notice">Made by fixed rules from sampled detections on this computer. Every line needs human review, and accuracy on real footage is unmeasured. Time marked “not measured” says nothing about what happened then.</p>
      <h2>Summary</h2>
      <ul>{record.summary.map((s, i) => <li key={i}>{s.text}</li>)}</ul>
      <h2>Chapters</h2>
      <table><thead><tr><th>Time</th><th>Chapter</th><th>What the entries say</th></tr></thead>
        <tbody>{chapters.map(c => <tr key={c.id} className={c.kind}><td>{chapterRange(c)}</td><td>{c.title}</td><td>{c.detail} <small>({c.refs.length === 1 ? '1 entry' : `${c.refs.length} entries`})</small></td></tr>)}</tbody></table>
      <h2>Key moments</h2>
      {moments.length ? <div className="print-moments">{moments.map(m => <figure key={m.id}>
        {still(m) ? <img src={still(m)} alt={`Still at ${clock(m.seconds)}`} /> : <div className="print-no-still">No still</div>}
        <figcaption><b>{clock(m.seconds)}</b> · {momentText[m.kind]}<Printed record={record} at={m.seconds} /><br />{m.title}</figcaption></figure>)}</div> : <p>No key moments.</p>}
      {report.key_moments_omitted > 0 && <p>{report.key_moments_omitted} lower-ranked moments are not shown.</p>}
      <h2>What this can and cannot tell you</h2>
      <ul>{report.limits.map(l => <li key={l}>{l}</li>)}</ul>
    </article>, document.body)}
  </div>;
}
