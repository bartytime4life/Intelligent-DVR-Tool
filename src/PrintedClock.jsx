import React, { useEffect, useMemo, useRef, useState } from 'react';
import { clock as at } from './context-timeline.mjs';
import { useAbandon } from './PlaybackCopy.jsx';
import { clockDefinitions, orderNames, readClock, readPrinted, readText, printed, stopReading, textAt } from './printed-clock.mjs';
import { checkArea } from './patterns.mjs';

const guide = 'https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/printed-clock.md';
const names = {time:'Printed time', jump:'Jump', stop:'Standing still', misread:'Misread'};
const sides = [['left', 'Left edge'], ['top', 'Top edge'], ['width', 'Width'], ['height', 'Height']];
const empty = {left:'0', top:'0', width:'50', height:'15'};
const areaOf = f => [f.left, f.top, f.width, f.height].map(v => v.trim() === '' ? NaN : Number(v) / 100);
const times = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Reads the clock printed on the picture. Nothing starts until the button is pressed, and the timeline uses it only after a person confirms it. value: {record, order, confirmed} or null. */
export default function PrintedClock({origin, run, value, extent, onChange, onDraft}) {
  const [done, setDone] = useState(null), [message, setMessage] = useState(''), [stopping, setStopping] = useState(false), [form, setForm] = useState(null);
  const job = useRef(null), latest = useRef(); latest.current = {run, onChange};
  const length = Math.max(1, Math.round(extent));
  useAbandon(job, origin, stopReading, () => setDone(null));
  useEffect(() => () => onDraft(null), [onDraft]);
  const edit = next => { setForm(next); setMessage(''); onDraft(next && !checkArea({name:'draft', rect:areaOf(next)}) ? {name:'Printed clock', rect:areaOf(next)} : null); };
  async function start(area = null) {
    const controller = job.current = new AbortController();
    setDone(0); setMessage(''); setStopping(false);
    try {
      const record = await readPrinted(origin, run, {area, signal:controller.signal, progress:n => setDone(n)});
      if (!controller.signal.aborted && latest.current.run === run) { edit(null); latest.current.onChange({record, order:null, confirmed:false}); }
    } catch (error) { if (!controller.signal.aborted) setMessage(error.message); }
    finally { if (job.current === controller) { job.current = null; setDone(null); } }
  }
  async function stop() {
    setStopping(true);
    try { await stopReading(origin); } catch (error) { setStopping(false); setMessage(error.message); }
  }
  function look(event) {
    event.preventDefault();
    const rect = areaOf(form), problem = checkArea({name:'clock', rect});
    if (problem) return setMessage(problem);
    start(rect);
  }
  const record = value?.record, found = useMemo(() => record ? readClock(record, {order:value.order}) : null, [record, value?.order]);
  const busy = done !== null, read = found?.state === 'read';
  const meaning = sample => { const r = readText(sample.text), known = textAt(found, sample.seconds); return r ? known ?? `${printed(r.time, false)}, not used` : 'not read'; };
  return <section className="person-movement printed-clock" aria-label="Printed clock">
    <h3>Printed clock</h3>
    {!record && (!origin ? <p>To read the clock printed on the picture, choose Analyze a recording above and analyze this file on this computer.</p> : !busy && <>
      <p>Reads the date and time that the recorder printed on the picture. You check it first. Then the timeline shows real times beside recording times, lists where the printed clock jumps or stands still, and can line up several cameras. It runs on this computer, and other printed text is not kept.</p>
      <button type="button" className="button" onClick={() => start()}>Read the printed clock</button></>)}
    {record && <>
      <p role="status">{found.state === 'none' ? 'No date and time was found printed on the picture. Nothing is added to the timeline.' :
        found.state === 'unreadable' ? `Text was found, but it could not be read as a clock that runs with the recording (${times(found.readable, 'usable reading')} of ${found.asked}). Nothing is added to the timeline.` :
        found.state === 'ask' ? 'The clock was read, but its date can mean more than one day. Say how this recorder writes dates.' :
        `${value.confirmed ? 'Confirmed by you.' : 'Compare the pictures with what was read.'} ${found.dated ? '' : 'Only a time of day was found, with no date. '}${found.segments.length ? `The clock shows ${textAt(found, found.segments[0].start)} at ${at(found.segments[0].start)}.` : ''} ${found.jumps.length ? `It jumps ${found.jumps.length === 1 ? 'once' : `${found.jumps.length} times`}.` : 'It does not jump.'} ${found.stops.length ? `It stands still ${found.stops.length === 1 ? 'once' : `${found.stops.length} times`}.` : ''} ${times(found.asked - found.misread - (found.asked - found.readable), 'reading')} of ${found.asked} fit.`}{record.stopped ? ` Reading ${record.stopped === 'stopped' ? 'was stopped' : 'reached its time limit'} at ${at(record.read_until)}, so later times are not known.` : ''}</p>
      {found.state === 'ask' && <div className="local-analysis-actions" role="group" aria-label="How the date is written">{found.examples.map(e =>
        <button key={e.order} type="button" className="button" onClick={() => onChange({...value, order:e.order, confirmed:false})}>{orderNames[e.order][0].toUpperCase() + orderNames[e.order].slice(1)}: starts {e.text.slice(0, 10)}</button>)}</div>}
      {['read', 'ask'].includes(found.state) && record.samples.length > 0 && <ul className="printed-clock-samples" aria-label="Examples to check">{record.samples.map(s => <li key={s.seconds}>
        <img src={`data:image/jpeg;base64,${s.jpeg}`} alt={`Printed clock at ${at(s.seconds)}`} />
        <span>At {at(s.seconds)}{read ? <> read as <strong>{meaning(s)}</strong></> : <> reads “{s.text}”</>}</span></li>)}</ul>}
      {found.order && found.orders.length > 1 && <p>Date written {orderNames[found.order]}, as you said. <button type="button" className="text-button" onClick={() => onChange({...value, order:null, confirmed:false})}>Change</button></p>}
      <div className="local-analysis-actions">
        {read && !value.confirmed && <button type="button" className="button amber" onClick={() => onChange({...value, confirmed:true})}>Yes, these times are right</button>}
        {origin && !busy && !form && <button type="button" className="button" onClick={() => edit(empty)}>{read && !value.confirmed ? 'No, show where the clock is' : 'Show where the clock is'}</button>}
        {!busy && <button type="button" className="text-button" onClick={() => { edit(null); onChange(null); }}>{value.confirmed ? 'Remove from timeline' : 'Discard'}</button>}</div>
    </>}
    {form && !busy && <form onSubmit={look} className="pattern-form" aria-label="Where the clock is">
      {sides.map(([id, label]) => <label key={id}>{label} (%)<input type="number" min="0" max="100" step="1" value={form[id]} onChange={e => edit({...form, [id]:e.target.value})} /></label>)}
      <div className="local-analysis-actions"><button className="button amber">Read the clock here</button><button type="button" className="text-button" onClick={() => edit(null)}>Cancel</button></div>
      <p>The dashed outline on the picture shows where it will look. Cover the date and the time.</p></form>}
    {busy && <div className="playback-copy-progress"><progress aria-label="Clock reading progress" value={Math.min(done, length)} max={length} />
      <span>{at(Math.min(done, length))} of {at(length)}</span>
      <button type="button" className="button" disabled={stopping} onClick={stop}>{stopping ? 'Stopping…' : 'Stop and keep what was read'}</button></div>}
    {message && <p className="recognition-error" role="alert">{message} {message.includes('text reader') && <a href={guide} target="_blank" rel="noreferrer">How to install it</a>}</p>}
    <details><summary>How this is decided</summary><dl>{Object.entries(names).map(([id, name]) => <div key={id}><dt>{name}</dt><dd>{clockDefinitions[id]}</dd></div>)}</dl></details>
  </section>;
}
