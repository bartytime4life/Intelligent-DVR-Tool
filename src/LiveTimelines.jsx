import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ContextTimeline from './ContextTimeline.jsx';
import PatternSettings from './PatternSettings.jsx';
import { clearTimeline, liveTimelines } from './live-timeline.mjs';
import { defaultSettings } from './patterns.mjs';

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
  const [, redraw] = useState(0), outline = useRef(onOutline);
  outline.current = onOutline;
  const draw = useCallback(draft => { if (timeline) timeline.draft = draft; outline.current(); }, [timeline]);
  if (!run) return null;
  const change = value => { timeline.patterns = value; redraw(n => n + 1); onOutline(); };
  const patterns = timeline.patterns.settings ? timeline.patterns : (timeline.patterns = {...timeline.patterns, settings:defaultSettings});
  return <section className="live-timelines" aria-label="Live timeline">
    <div className="live-timeline-choice">
      {ready.length > 1 && <label>Camera <select value={shown.key} onChange={e => setChoice(e.target.value)}>{ready.map(t => <option key={t.key} value={t.key}>{t.timeline.name}</option>)}</select></label>}
      <p><strong>{timeline.name}</strong> · since {new Date(timeline.startedAt).toLocaleTimeString()} · {run.live.running ? 'updating every 2 seconds' : 'AI is not running'}. Kept in this tab only, for up to {Math.round(run.live.window_seconds / 60)} minutes. No pictures are kept.</p>
      <button type="button" className="text-button" disabled={timeline.active} title={timeline.active ? 'Stop AI first' : undefined} onClick={() => { clearTimeline(shown.key); setChoice(null); setTick(n => n + 1); onOutline(); }}>Clear this timeline</button>
    </div>
    <ContextTimeline key={shown.key} run={run} reviews={noReviews} patterns={patterns} player={noPlayer} sourceKey={shown.key} seconds={run.live.end}>
      <PatternSettings key={shown.key} value={patterns} areas={noAreas} onChange={change} onDraft={draw} live />
    </ContextTimeline>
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
