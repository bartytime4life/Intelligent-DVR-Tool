import React, { useEffect, useMemo, useRef, useState } from 'react';
import { clock } from './context-timeline.mjs';
import { checkHealthSettings, defaultHealthSettings, healthDefinitions, healthIntervals, healthLabels, healthMoments, healthJobs, healthSettings, measureHealth } from './picture-health.mjs';

const names = {dark:'Dark', covered:'Covered or blank', frozen:'No change at all', moved:'Shifted', changed:'Changed everywhere'};
const span = e => e.end > e.start ? `${clock(e.start)} – ${clock(e.end)}` : clock(e.start);

/**
 * Picture health for the recording open in the player. Starts only on its button, runs in this
 * page on small grey copies of the pictures, and keeps none of them.
 * value: {record, settings} or null.
 */
export default function PictureHealth({run, value, failed = false, player, matched, extent, fixedCamera, onChange, onOpen}) {
  const [work, setWork] = useState(null), [message, setMessage] = useState(''), [typed, setTyped] = useState({});
  const jobs = useRef(null); jobs.current ??= healthJobs();
  // When this review is replaced, an unfinished check is dropped: its partial result belongs to the old review.
  useEffect(() => () => jobs.current.discard(), []);
  const settings = value?.settings ?? defaultHealthSettings;
  const found = useMemo(() => value ? healthIntervals(value.record, settings) : [], [value, settings]);
  const plan = healthMoments(extent);
  async function check() {
    setMessage(''); setWork({done:0, total:plan.times.length});
    try {
      const record = await jobs.current.run(signal => measureHealth(player.current?.currentSrc, run.receipt.source_sha256, extent, {signal, onProgress:(done, total) => setWork({done, total})}));
      if (!record) return;
      onChange({record, settings});
      setMessage(record.stopped === 'stopped' ? 'Stopped. What was checked so far is kept; the rest is marked not measured.' : record.stopped ? 'The recording could not be read to the end. The rest is marked not measured.' : '');
    } catch (error) { setMessage(error.message); }
    finally { if (!jobs.current.busy) setWork(null); }
  }
  function setting(id, raw) {
    setTyped(t => ({...t, [id]:raw}));
    const next = {...settings, [id]:raw.trim() === '' ? NaN : Number(raw)};
    try { checkHealthSettings(next); setMessage(''); if (value) onChange({...value, settings:next}); } catch (error) { setMessage(error.message); }
  }
  const shifted = found.filter(e => e.kind === 'moved' || e.kind === 'changed');
  return <section className="person-movement picture-health" aria-label="Picture health">
    <h3>Picture health</h3>
    <p>Checks whether the picture itself went dark, lost its detail, stopped changing, or shifted as a whole. It looks at {plan.times.length} moments, one every {plan.interval} {plan.interval === 1 ? 'second' : 'seconds'}, on this computer. No picture is kept or sent anywhere.</p>
    {work ? <><p role="status">Checking the picture… {work.done} of {work.total}</p><button type="button" className="button" onClick={() => jobs.current.stop()}>Stop</button></> :
      <button type="button" className="button" disabled={!matched} onClick={check}>{value ? 'Check picture health again' : 'Check picture health'}</button>}
    {!matched && !work && <p className="hint">Match the original recording to check its picture.</p>}
    {message && <p className="recognition-error" role="alert">{message}</p>}
    {failed && !value && !work && !message && <p className="recognition-error" role="status">The full analysis could not check the picture, so its row reads not measured. The other rows stand. You can try the check again here.</p>}
    {value && !work && <div role="status">
      {fixedCamera && shifted.length > 0 && <p className="picture-health-warning"><strong>“This camera does not move” is ticked, but the picture shifted or changed.</strong> Direction of travel, objects with people and vehicles stopping are not measured during {shifted.length === 1 ? 'that stretch' : 'those stretches'}. Areas drawn before a shift may no longer fit. Look at the moment, and untick the box if the camera moves.</p>}
      {found.length === 0 ? <p>Nothing dark, blank, unchanging or shifted was found at the {value.record.samples.length} moments checked. A change shorter than the time between two moments can be missed.</p> :
        <ul className="picture-health-list" aria-label="Picture health findings">{found.map((e, i) => <li key={i}><button type="button" className="text-button" onClick={() => onOpen(null, e.start)} aria-label={`Show video at ${clock(e.start)}: ${healthLabels[e.kind]}`}>{span(e)}</button><span>{healthLabels[e.kind]}</span></li>)}</ul>}
    </div>}
    <details><summary>How each is decided</summary>
      <dl>{Object.entries(names).map(([id, name]) => <div key={id}><dt>{name}</dt><dd>{healthDefinitions[id]}</dd></div>)}</dl>
      <div className="pattern-form">{healthSettings.map(s => <label key={s.id}>{s.label} ({s.unit})
        <input type="number" min={s.min} max={s.max} step={s.step} value={typed[s.id] ?? settings[s.id]} onChange={e => setting(s.id, e.target.value)} disabled={!value} aria-describedby={`health-${s.id}`} />
        <small id={`health-${s.id}`}>{s.help}</small></label>)}</div>
      {value ? <button type="button" className="text-button" onClick={() => { setTyped({}); setMessage(''); onChange({...value, settings:defaultHealthSettings}); }}>Use the standard values</button> : <small>Thresholds can be changed after a check. Changing one does not check the recording again.</small>}
    </details>
  </section>;
}
