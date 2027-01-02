import React, { useEffect, useId, useState } from 'react';
import { clock, channelLabel } from './context-timeline.mjs';
import { answerQuery, answerQuestion, emptyQuery, groups, readTime, MAX_QUESTION } from './timeline-search.mjs';

const PAGE = 20;
const range = e => e.end > e.start ? `${clock(e.start)} – ${clock(e.end)}` : clock(e.start);
const blank = {group:'', area:'', track:'', words:'', from:'', to:'', longer:'', shorter:''};
const heading = {answer:'Answer', 'not-measured':'Not measured', outside:'Outside what was measured', unread:'Not understood'};

// Search and fixed-rule questions over one timeline. Nothing here is written by a language model.
export default function FindAsk({record, live, onOpen}) {
  const id = useId(), [text, setText] = useState(''), [form, setForm] = useState(blank), [reply, setReply] = useState(null), [limit, setLimit] = useState(PAGE), [fault, setFault] = useState('');
  // An answer belongs to the timeline it was read from.
  useEffect(() => { setReply(null); setFault(''); }, [record]);
  const areas = record.patterns?.areas ?? [];
  const show = value => { setReply(value); setLimit(PAGE); setFault(''); };
  function ask(event) {
    event.preventDefault();
    show(answerQuestion(record, text));
  }
  function filter(event) {
    event.preventDefault();
    const time = (value, name) => { if (value.trim() === '') return null; const t = readTime(value); if (t === null) throw Error(`${name} must be a time such as 2:05, or a number of seconds.`); return t; };
    const number = (value, name) => { if (value.trim() === '') return null; const n = Number(value); if (!Number.isFinite(n) || n < 0) throw Error(`${name} must be a number of seconds, zero or more.`); return n; };
    try {
      const query = {...emptyQuery, group:form.group || null, area:form.area || null, from:time(form.from, 'From'), to:time(form.to, 'To'),
        longer:number(form.longer, 'Longer than'), shorter:number(form.shorter, 'Shorter than'), track:form.track.trim() === '' ? null : Number(form.track), words:form.words.trim().toLowerCase() || null};
      if (query.track !== null && (!Number.isInteger(query.track) || query.track < 1)) throw Error('Track must be a whole number, such as 3.');
      if (query.from !== null && query.to !== null && query.to < query.from) throw Error('To must not be earlier than From.');
      show(answerQuery(record, query));
    } catch (error) { setReply(null); setFault(error.message); }
  }
  const set = key => e => setForm(old => ({...old, [key]:e.target.value}));
  const listed = reply ? reply.refs.map(ref => record.entries.find(e => e.id === ref)).filter(Boolean) : [];
  const Row = live ? 'div' : 'button';

  return <div className="find-ask">
    <h3 id={`${id}-title`}>Find and ask</h3>
    <form onSubmit={ask} className="find-ask-line">
      <label htmlFor={`${id}-q`}>Search or question</label>
      <input id={`${id}-q`} type="text" value={text} maxLength={MAX_QUESTION} onChange={e => setText(e.target.value)} placeholder={areas.length ? `entries into ${areas[0].name} after 0:30` : 'stays longer than 30 seconds'} autoComplete="off" />
      <button type="submit" className="button">Find</button>
    </form>
    <p className="hint">Answers come from fixed rules over the entries below. No AI model reads your question or writes the answer. Try “stays longer than 30 seconds”, “how many people”, “when was track #1 first seen” or “what happened at 0:10”.{record.sound ? ' For sound, try “when was delivery said” or “was an alarm heard”.' : ''}</p>
    <details className="find-ask-filters"><summary>Search with filters instead</summary>
      <form onSubmit={filter}>
        <label>Kind<select aria-label="Kind of entry" value={form.group} onChange={set('group')}><option value="">Every kind</option>{groups.map(g => <option key={g.id} value={g.id}>{g.label}</option>)}</select></label>
        {areas.length > 0 && <label>Area<select aria-label="Area" value={form.area} onChange={set('area')}><option value="">Any area</option>{areas.map(a => <option key={a.name}>{a.name}</option>)}</select></label>}
        <label>Track number<input type="text" inputMode="numeric" value={form.track} onChange={set('track')} /></label>
        {record.sound && <label>Spoken words<input type="text" value={form.words} maxLength={80} onChange={set('words')} /></label>}
        <label>From<input type="text" value={form.from} onChange={set('from')} placeholder="0:00" /></label>
        <label>To<input type="text" value={form.to} onChange={set('to')} placeholder={clock(record.time.extent_seconds).replace(/\.\d$/, '')} /></label>
        <label>Longer than (seconds)<input type="text" inputMode="decimal" value={form.longer} onChange={set('longer')} /></label>
        <label>Shorter than (seconds)<input type="text" inputMode="decimal" value={form.shorter} onChange={set('shorter')} /></label>
        <div><button type="submit" className="button">Search</button> <button type="button" className="text-button" onClick={() => { setForm(blank); setFault(''); }}>Clear filters</button></div>
      </form>
      <small>From and To compare the time each entry starts.</small>
    </details>
    <div role="status" aria-live="polite">
      {fault && <p className="find-ask-fault">{fault}</p>}
      {reply && <div className={`find-ask-reply ${reply.kind}`}>
        <strong>{heading[reply.kind]}</strong>
        <p>{reply.text}</p>
        {reply.read && reply.kind !== 'unread' && <small>Read as: {reply.read}.</small>}
      </div>}
    </div>
    {reply && listed.length > 0 && <>
      <h4 id={`${id}-rests`}>{reply.kind === 'answer' && reply.refs.some(r => !/^(not-)?measured-/.test(r)) ? `The ${listed.length === 1 ? 'entry' : `${listed.length} entries`} this rests on` : 'Where the timeline looked, and where it did not'}</h4>
      <ul className="context-entries" aria-labelledby={`${id}-rests`}>{listed.slice(0, limit).map(e => <li key={e.id}><Row {...(live ? {} : {type:'button', onClick:() => onOpen(e.sample, e.start)})} className={e.kind === 'not-measured' ? 'gap' : undefined}>
        <span>{range(e)}</span><strong>{e.label}</strong><small>{e.kind === 'not-measured' ? 'Gap' : channelLabel(record, e.channel)}</small></Row></li>)}</ul>
      {listed.length > limit && <button type="button" className="button" onClick={() => setLimit(n => n + PAGE * 2)}>Show more of {listed.length - limit}</button>}
    </>}
  </div>;
}
