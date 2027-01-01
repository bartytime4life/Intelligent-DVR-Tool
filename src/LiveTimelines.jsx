import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ContextTimeline from './ContextTimeline.jsx';
import PatternSettings from './PatternSettings.jsx';
import { clearTimeline, liveTimelines } from './live-timeline.mjs';
import { defaultSettings } from './patterns.mjs';
import { MAX_SAVED_LIVE_BYTES, openSavedLive, saveLive } from './saved-live.mjs';
import { downloadBlob } from './clip-capture.mjs';
import { clock } from './context-timeline.mjs';

const REFRESH_MS = 2000, noPlayer = {current:null}, noAreas = [], noReviews = [];

// What live AI has seen on each camera in this tab. It follows a running session and stays after a disconnect.
export default function LiveTimelines({selected, onOutline}) {
  const [tick, setTick] = useState(0), [choice, setChoice] = useState(null);
  const ready = liveTimelines().filter(({timeline}) => !timeline.empty);
  useEffect(() => { const timer = setInterval(() => setTick(n => n + 1), REFRESH_MS); return () => clearInterval(timer); }, []);
  // Selecting a camera on the wall shows its timeline; the list below can still choose another.
  useEffect(() => { setChoice(null); }, [selected]);
  const shown = ready.find(t => t.key === choice) || ready.find(t => t.key === selected) || ready.find(t => t.timeline.active) || ready.at(-1);
  const timeline = shown?.timeline, run = useMemo(() => timeline?.run() ?? null, [timeline, tick]);
  const [, redraw] = useState(0), outline = useRef(onOutline), [note, setNote] = useState('');
  const health = useMemo(() => run?.health ?? null, [timeline, tick]);
  outline.current = onOutline;
  const draw = useCallback(draft => { if (timeline) timeline.draft = draft; outline.current(); }, [timeline]);
  if (!run) return null;
  const change = value => { timeline.patterns = value; redraw(n => n + 1); onOutline(); };
  function save() {
    try { const made = saveLive(run, {patterns:timeline.patterns}); downloadBlob(new Blob([made.text], {type:'application/json'}), made.file);
      setNote(`Saved as ${made.file}. It holds boxes, times, gaps and sessions up to now, and no picture. Open it again under Saved live timeline. There is no recording behind it.`); }
    catch (error) { setNote(error.message); }
  }
  const patterns = timeline.patterns.settings ? timeline.patterns : (timeline.patterns = {...timeline.patterns, settings:defaultSettings});
  return <section className="live-timelines" aria-label="Live timeline">
    <div className="live-timeline-choice">
      {ready.length > 1 && <label>Camera <select value={shown.key} onChange={e => setChoice(e.target.value)}>{ready.map(t => <option key={t.key} value={t.key}>{t.timeline.name}</option>)}</select></label>}
      <p><strong>{timeline.name}</strong> · since {new Date(timeline.startedAt).toLocaleTimeString()} · {run.live.running ? 'updating every 2 seconds' : 'AI is not running'}. Kept in this tab only, for up to {Math.round(run.live.keep_seconds / 3600)} hours: the newest {Math.round(run.live.window_seconds / 60)} minutes whole, older time thinned to stay within {run.live.limits.samples.toLocaleString('en-US')} samples and {run.live.limits.detections.toLocaleString('en-US')} boxes. No pictures are kept.
        {run.live.thinned.map(t => ` Thinned from ${clock(t.start)} to ${clock(t.end)}: one sample in about ${t.interval_seconds} seconds.`)}</p>
      <button type="button" className="text-button" disabled={timeline.active} title={timeline.active ? 'Stop AI first' : undefined} onClick={() => { clearTimeline(shown.key); setChoice(null); setTick(n => n + 1); onOutline(); }}>Clear this timeline</button>
    </div>
    {note && <p className="hint" role="status">{note}</p>}
    <ContextTimeline key={shown.key} run={run} reviews={noReviews} patterns={patterns} health={health} player={noPlayer} sourceKey={shown.key} seconds={run.live.end} onSave={save}>
      <PatternSettings key={shown.key} value={patterns} areas={noAreas} onChange={change} onDraft={draw} live />
    </ContextTimeline>
  </section>;
}

// A live timeline opened again from its file. Read-only: nothing can be added, and there is no recording to play.
export function SavedLive() {
  const [opened, setOpened] = useState(null), [message, setMessage] = useState('');
  async function choose(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    try {
      if (file.size > MAX_SAVED_LIVE_BYTES) throw Error('This file is larger than 32 MiB, so it was not opened.');
      let value; try { value = JSON.parse(await file.text()); } catch { throw Error('This file is not a saved live timeline from this app.'); }
      const saved = openSavedLive(value);
      setOpened({...saved, key:`${file.name}-${saved.run.live.saved_at}`}); setMessage(saved.notes.join(' '));
    } catch (error) { setOpened(null); setMessage(error.message); }
  }
  const run = opened?.run;
  return <section className="live-timelines saved-live" aria-label="Saved live timeline">
    <div className="live-timeline-choice">
      <p>{run ? <><strong>{run.receipt.camera}</strong> · saved live timeline from {new Date(run.live.started_at).toLocaleString()}, {clock(run.live.end)} long. Read-only. <strong>No recording is behind it</strong>, so nothing here can be played or checked against video.</>
        : 'A live timeline saved with Save timeline file can be opened here to read again. It holds no picture and has no recording behind it.'}</p>
      <label className="button">Open a saved live timeline<input type="file" accept=".json,application/json" onChange={choose} aria-label="Open a saved live timeline" /></label>
      {run && <button type="button" className="text-button" onClick={() => { setOpened(null); setMessage(''); }}>Close it</button>}
    </div>
    {message && <p className="hint" role="status">{message}</p>}
    {run && <ContextTimeline key={opened.key} run={run} reviews={noReviews} patterns={opened.patterns} health={run.health} player={noPlayer} sourceKey={opened.key} seconds={run.live.end} />}
  </section>;
}

// Areas on the camera tile, in the analyzed picture's own shape.
export function LiveAreas({timeline, size}) {
  const areas = [...(timeline?.patterns.areas || []), ...(timeline?.draft ? [{...timeline.draft, draft:true}] : [])];
  if (!areas.length || !size) return null;
  return <svg className="live-ai-overlay live-areas" viewBox={`0 0 ${size.width} ${size.height}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    {areas.map((a, i) => <rect key={i} className={a.draft ? 'draft' : undefined} x={a.rect[0] * size.width} y={a.rect[1] * size.height} width={a.rect[2] * size.width} height={a.rect[3] * size.height} />)}
  </svg>;
}
