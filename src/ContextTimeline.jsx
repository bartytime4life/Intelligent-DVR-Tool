import React, { useEffect, useMemo, useState } from 'react';
import { buildContext, clock, contextAt, contextExport, channelLabel } from './context-timeline.mjs';
import { downloadBlob } from './clip-capture.mjs';
import './context-timeline.css';

const PATTERNS = ['areas', 'travel', 'near'];
const PAGE = 40, WIDTH = 1000, LANE = 22;
const statusText = {'nothing-found':'Nothing found', 'not-measured':'Not measured'};
const range = e => e.end > e.start ? `${clock(e.start)} – ${clock(e.end)}` : clock(e.start);
const mark = e => e.kind === 'not-measured' ? 'Gap' : e.review && e.review !== 'pending' ? e.review : e.kind === 'track' && e.samples_missed ? `lost for ${e.samples_missed} samples` : '';

// Union of overlapping intervals, so thousands of tracks draw as a few bars.
function merged(intervals, least) {
  const out = [];
  for (const [a, b] of [...intervals].sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1), end = Math.max(b, a + least);
    if (last && a <= last[1]) last[1] = Math.max(last[1], end); else out.push([a, end]);
  }
  return out;
}

export default function ContextTimeline({run, reviews, movement, people, patterns, duration, matched, player, sourceKey, seconds, onOpen, children}) {
  const value = useMemo(() => {
    try { return {record:buildContext(run, {movement, people, patterns, reviews, duration, sourceMatched:matched})}; }
    catch (error) { return {error:error.message}; }
  }, [run, movement, people, patterns, reviews, duration, matched]);
  const [show, setShow] = useState('all'), [limit, setLimit] = useState(PAGE), [refs, setRefs] = useState(null);
  const [playing, setPlaying] = useState(null);
  // Follow playback; when paused on a sample the selected sample's own time is used.
  useEffect(() => {
    const el = player.current;
    setPlaying(null);
    if (!el) return;
    const follow = () => setPlaying(el.readyState >= 1 ? el.currentTime : null);
    const events = ['timeupdate', 'seeked', 'pause', 'play'];
    events.forEach(e => el.addEventListener(e, follow));
    return () => events.forEach(e => el.removeEventListener(e, follow));
  }, [player, sourceKey]);
  const {record} = value;
  const byId = useMemo(() => new Map(record?.entries.map(e => [e.id, e])), [record]);
  const lanes = useMemo(() => record && record.channels.map(({id, label}) => {
    const least = record.time.extent_seconds * .003, own = record.entries.filter(e => e.channel === (id === 'rules' ? 'objects' : id));
    const posture = e => id.startsWith('person-') && ['standing', 'seated'].includes(e.kind);
    const bars = keep => merged(record.entries.filter(e => e.channel === id && !['measured', 'not-measured'].includes(e.kind) && keep(e))
      .flatMap(e => e.segments || [[e.start, e.end]]), least);
    return {id, label,
      blind:own.filter(e => e.kind === 'not-measured'),
      // A posture can last for minutes. Draw it thin so raised wrists and other movement stand out.
      posture:bars(posture), found:bars(e => !posture(e))};
  }), [record]);
  // The report below raises the alert for the same cause; do not announce it twice.
  if (value.error) return <p className="recognition-error" role="status">Context timeline unavailable: {value.error}</p>;

  const extent = record.time.extent_seconds || 1, x = t => Math.min(WIDTH, t / extent * WIDTH);
  const now = Math.min(playing ?? seconds, extent);
  const live = Boolean(record.live), open = entry => onOpen(entry.sample, entry.start); // A live timeline has nothing to open.
  const listed = record.entries.filter(e => refs ? refs.has(e.id) : e.kind !== 'measured' &&
    (show === 'all' || (show === 'gaps' ? e.kind === 'not-measured' : e.kind !== 'not-measured' && (show === 'movement' ? !['objects', 'rules', ...PATTERNS].includes(e.channel) : show === 'patterns' ? PATTERNS.includes(e.channel) : e.channel === show))))
    .sort((a, b) => a.start - b.start);
  const Row = live ? 'div' : 'button';
  const choose = value => { setShow(value); setRefs(null); setLimit(PAGE); };
  return <section className="context-timeline" aria-label="Context timeline">
    <div className="context-heading"><div><p className="eyebrow">{live ? 'WHAT THE CAMERA SHOWED' : 'WHAT HAPPENS IN THIS VIDEO'}</p><h2>Context timeline</h2></div>
      <button type="button" className="button" onClick={() => downloadBlob(new Blob([contextExport(record)], {type:'application/json'}), live ? `dvr-live-${record.live.started_at.slice(0, 19).replace(/\D/g, '')}-context.json` : `dvr-${record.source.sha256.slice(0, 12)}-context.json`)}>Download timeline JSON</button></div>
    <div className="context-lanes" aria-hidden="true">
      <div className="context-names">{lanes.map(l => <span key={l.id}>{l.label}</span>)}</div>
      <svg viewBox={`0 0 ${WIDTH} ${lanes.length * LANE}`} preserveAspectRatio="none" style={{height:lanes.length * 26, ...(live ? {cursor:'default'} : {})}} onClick={live ? undefined : e => {
        const box = e.currentTarget.getBoundingClientRect(), t = (e.clientX - box.left) / box.width * extent;
        const frames = run.timeline || run.trace.frames; let best = 0;
        frames.forEach((f, i) => { if (Math.abs(f.seconds - t) < Math.abs(frames[best].seconds - t)) best = i; });
        onOpen(Math.abs(frames[best].seconds - t) <= record.time.sample_interval_seconds || !matched ? best : null, t);
      }}>
        <defs><pattern id="context-blind" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="9" height="9" fill="#1b2934"/><rect width="3" height="9" fill="#3c4f5c"/></pattern></defs>
        {lanes.map((lane, i) => <g key={lane.id} transform={`translate(0 ${i * LANE})`}>
          <rect y="2" width={WIDTH} height={LANE - 4} fill="#0d1a23"/>
          {lane.blind.map(e => <rect key={e.id} x={x(e.start)} y="2" width={x(e.end) - x(e.start)} height={LANE - 4} fill="url(#context-blind)"/>)}
          {lane.posture.map(([a, b]) => <rect key={a} x={x(a)} y={LANE / 2 - 1.5} width={Math.max(2, x(b) - x(a))} height="3" className="context-person"/>)}
          {lane.found.map(([a, b]) => <rect key={a} x={Math.min(x(a), WIDTH - 2)} y="4" width={Math.max(2, x(b) - x(a))} height={LANE - 8} className={`context-${lane.id.replace(/-\d+$/, '')}`}/>)}
        </g>)}
        <line x1={x(now)} x2={x(now)} y1="0" y2={lanes.length * LANE} stroke="#fff" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
      </svg>
      <div className="context-scale"><span>0:00.0</span><span>{clock(extent)}</span></div>
    </div>
    <p className="context-key"><i/> Striped areas were not measured. They do not mean nothing happened.</p>

    <h3>At {clock(now)}</h3>
    <dl className="context-now">{contextAt(record, now).map(c => <div key={c.channel} className={c.status}><dt>{c.label}</dt>
      <dd>{c.status === 'found' ? c.entries.slice(0, 6).map(e => e.label).join(', ') + (c.entries.length > 6 ? ` and ${c.entries.length - 6} more` : '') : statusText[c.status]}</dd></div>)}</dl>

    <h3>Summary</h3>
    <ol className="context-summary">{record.summary.map(({text, refs:ids}, i) => {
      const first = byId.get(ids[0]);
      return <li key={i}><p>{text}</p>{first && <div>{!live && <button type="button" className="text-button" onClick={() => open(first)} aria-label={`Show video at ${clock(first.start)} for: ${text}`}>Show {clock(first.start)}</button>}
        {ids.length > 1 && <button type="button" className="text-button" onClick={() => { setRefs(new Set(ids)); setLimit(PAGE); }} aria-label={`List all ${ids.length} entries for: ${text}`}>List all {ids.length}</button>}</div>}</li>;
    })}</ol>
    {children}
    {!movement && !live && <p className="hint">{matched ? 'To add mouth movement, use Measure movement or attach an export under Kinescope Intelligence. That works for one person in clips up to 12 seconds.' : 'Match the original recording to view these moments and to add movement.'}</p>}

    <div className="context-filter"><h3>Entries</h3>{refs ? <button type="button" className="text-button" onClick={() => choose('all')}>Showing {refs.size} for one sentence · Show everything</button> :
      <label>Show <select value={show} onChange={e => choose(e.target.value)}>
        <option value="all">Everything</option><option value="objects">People and objects</option><option value="rules">Rule observations</option>
        {patterns && <option value="patterns">Areas and patterns</option>}{!live && <option value="movement">Movement</option>}<option value="gaps">Not measured</option></select></label>}</div>
    {listed.length ? <ul className="context-entries">{listed.slice(0, limit).map(e => <li key={e.id}><Row {...(live ? {} : {type:'button', onClick:() => open(e)})} className={e.kind === 'not-measured' ? 'gap' : undefined}>
      <span>{range(e)}</span><strong>{e.label}</strong><small>{mark(e) || channelLabel(record, e.channel)}</small></Row></li>)}</ul> : <p>No entries of this kind.</p>}
    {listed.length > limit && <button type="button" className="button" onClick={() => setLimit(n => n + PAGE)}>Show {Math.min(PAGE, listed.length - limit)} more of {listed.length - limit}</button>}
    <details className="context-limits"><summary>What this can and cannot tell you</summary><ul>{record.limits.map(l => <li key={l}>{l}</li>)}</ul></details>
  </section>;
}
