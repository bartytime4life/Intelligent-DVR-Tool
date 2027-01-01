import React, { useRef, useState } from 'react';
import { cancelMovement, measureMovement } from './track-movement.mjs';
import { clock } from './context-timeline.mjs';
import { movementSummary } from './whole-movement.mjs';
import { useAbandon } from './PlaybackCopy.jsx';
import { downloadBlob } from './clip-capture.mjs';

const stops = {limit:'It stopped at its time limit, so later movement is marked not measured.',
  damaged:'The recording is damaged partway, so later movement is marked not measured.',
  'ended-early':'The recording ended early, so later movement is marked not measured.'};

// Measures every tracked person in the analyzed recording. Nothing starts until the button is pressed.
export default function PersonMovement({origin, run, value, fixedCamera = false, onChange}) {
  const [done, setDone] = useState(null), [message, setMessage] = useState('');
  const job = useRef(null), frames = run.trace.frames.at(-1).frame_index + 1;
  // A measurement can take minutes. Use what the reviewer has set by then, not what was set at the start.
  const latest = useRef(); latest.current = {run, fixedCamera, onChange};
  useAbandon(job, origin, cancelMovement, () => setDone(null));
  const people = new Set(run.trace.frames.flatMap(f => f.detections.filter(d => d.label === 'person' && Number.isInteger(d.track)).map(d => d.track)));
  if (!people.size) return null;
  async function start() {
    const controller = job.current = new AbortController();
    setDone(0); setMessage('');
    try {
      const record = await measureMovement(origin, run, {signal:controller.signal, progress:n => setDone(n)});
      const now = latest.current;
      if (!controller.signal.aborted && now.run === run) now.onChange({record, fixedCamera:now.fixedCamera});
    } catch (error) { if (!controller.signal.aborted) setMessage(error.message); }
    finally { if (job.current === controller) { job.current = null; setDone(null); } }
  }
  async function cancel() {
    job.current?.abort(); job.current = null;
    setDone(null);
    try { await cancelMovement(origin); setMessage('Measurement cancelled. The recording and its results are unchanged.'); }
    catch (error) { setMessage(error.message); }
  }
  return <section className="person-movement" aria-label="Movement of each person">
    <h3>Movement of each person</h3>
    {value ? <>
      <p>Measured {value.record.tracks.length === 1 ? 'one person track' : `${value.record.tracks.length} person tracks`} up to {clock(value.record.seconds.at(-1))}. Each has its own row above. {stops[value.record.stopped] || ''}</p>
      <label><input type="checkbox" checked={value.fixedCamera} onChange={e => onChange({...value, fixedCamera:e.target.checked})} /> This camera does not move or zoom. Adds direction, and sitting or standing changes.</label>
      <div className="local-analysis-actions"><button type="button" className="button" onClick={() => downloadBlob(new Blob([JSON.stringify(value.record)], {type:'application/json'}), `dvr-${value.record.source_sha256.slice(0, 12)}-movement.json`)}>Save movement record</button>
        <button type="button" className="text-button" onClick={() => onChange(null)}>Remove from timeline</button></div>
    </> : !origin ? <p>To measure raised wrists, posture and reach for each person, choose Analyze a recording above and analyze this file on this computer.</p> : done === null ? <>
      <p>Adds raised wrists, posture and reach for each person track, over the whole recording. It runs on this computer and can take longer than the recording itself.</p>
      <button type="button" className="button" onClick={start}>Measure movement for {people.size === 1 ? 'one person track' : `${Math.min(12, people.size)} person tracks`}</button>
      {people.size > 12 && <p>The 12 tracks seen most often are measured.</p>}
    </> : <div className="playback-copy-progress"><progress aria-label="Movement progress" value={Math.min(done, frames)} max={frames} />
      <span>{Math.min(done, frames).toLocaleString()} of {frames.toLocaleString()} frames</span>
      <button type="button" className="button" onClick={cancel}>Cancel measurement</button></div>}
    {message && <p className="recognition-error" role="alert">{message}</p>}
  </section>;
}

// Movement for a recording analyzed in parts. It is measured by the full analysis, part by part; this only reports it.
export function WholeMovement({run, value, onChange}) {
  const lines = value ? movementSummary(value.record, run) : [];
  return <section className="person-movement" aria-label="Movement of each person">
    <h3>Movement of each person</h3>
    {value ? <>
      {lines.map((line, i) => <p key={i}>{line}</p>)}
      <p>Each measured person track has its own row above. Nothing is joined across the boundary between two parts.{value.record.budget_seconds ? ` One run may spend ${Math.max(1, Math.round(value.record.budget_seconds / 60))} ${Math.round(value.record.budget_seconds / 60) > 1 ? 'minutes' : 'minute'} measuring movement. The last run used about ${Math.max(1, Math.round(value.record.used_seconds / 60))}.` : ''}</p>
      <label><input type="checkbox" checked={value.fixedCamera} onChange={e => onChange({...value, fixedCamera:e.target.checked})} /> This camera does not move or zoom. Adds direction, and sitting or standing changes.</label>
    </> : <p>Movement was not measured for this recording. Choose Full analysis under Longer recordings to add it. Parts that are finished are not analyzed again.</p>}
  </section>;
}
