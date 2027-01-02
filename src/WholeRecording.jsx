import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { fullState, fullSteps, setFull, watchFull } from './full-analysis.mjs';
import { analysisRequest, openWholeRun, refused } from './local-analysis.mjs';

const size = bytes => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(2)} GiB` : `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
const minutes = seconds => { const n = Math.max(1, Math.round(seconds / 60)); return `${n} ${n === 1 ? 'minute' : 'minutes'}`; };
const stepWords = {waiting:'Waiting', running:'Running', done:'Done', partial:'Done in part', failed:'Not measured'};
const phases = {planning:'Reading the recording to find where its parts begin', cutting:'Copying the next part', analyzing:'Analyzing', measuring:'Measuring movement of people', cancelling:'Stopping'};

/**
 * A recording longer than one analysis may read, done in parts on this computer.
 * Starts only on its own button. Finished parts are kept, so Continue picks up where a run stopped.
 */
export default function WholeRecording({ token, whole, model, rules, compatible, ready, connected, blocked, onRunning, onResult, reviewOpening, active = true }) {
  const [run, setRun] = useState(whole.run), [saved, setSaved] = useState(whole.saved);
  const [recording, setRecording] = useState(''), [working, setWorking] = useState(false);
  const [message, setMessage] = useState(''), [error, setError] = useState(''), [opening, setOpening] = useState(null);
  const misses = useRef(0), controller = useRef(null), finished = useRef(whole.run?.state === 'running' ? null : whole.run);
  const running = run?.state === 'running';
  // A full analysis: the run with movement, then the timeline opened, then picture health in the review below.
  const full = useSyncExternalStore(watchFull, fullState), wantFull = useRef(false);
  // The saved run a full analysis still has to open. It is kept while Recognition is not in front, where nothing can be opened,
  // and taken up again when the person comes back.
  const [pendingFull, setPendingFull] = useState(null);
  useEffect(() => { if (pendingFull && active && !opening) open({id:pendingFull}, true); }, [pendingFull, active, opening]);
  useEffect(() => { setRun(whole.run); setSaved(whole.saved); }, [whole]);
  useEffect(() => { onRunning(running || working || Boolean(opening)); }, [running, working, opening, onRunning]);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => { if (!active) controller.current?.abort(); }, [active]);
  useEffect(() => { setRecording(previous => whole.recordings.some(r => r.id === previous) ? previous : ''); }, [whole.recordings]);

  async function request(path, options = {}, timeout = 15000) {
    return (await analysisRequest('/whole' + path, { token: token.current, signal: AbortSignal.timeout(timeout), ...options })).json();
  }
  useEffect(() => {
    if (!connected || !running || working) return;
    let disposed = false;
    const timer = setTimeout(async () => {
      try { const value = await request(''); misses.current = 0; if (!disposed) { setRun(value.run); setSaved(value.saved); } }
      catch (err) {
        if (disposed) return;
        if (!refused(err) && ++misses.current < 3) { setRun(r => r && {...r}); return; }
        misses.current = 0; setError(`${err.message} Choose Refresh choices to see how far the run got. Finished parts are kept.`);
      }
    }, 700);
    return () => { disposed = true; clearTimeout(timer); };
  }, [connected, run, working]);
  useEffect(() => {
    if (!run || running || finished.current === run) return;
    finished.current = run;
    setMessage(run.state === 'completed'
      ? run.parts_failed + run.parts_skipped ? `Finished. ${run.parts_failed + run.parts_skipped} of ${run.parts} parts have no result and will read as not measured. Open the timeline below, or choose Continue to try those parts again.`
        : `Finished. All ${run.parts} parts have a result. Open the timeline below.`
      : run.state === 'cancelled' ? 'Cancelled. Finished parts are kept. Choose Continue to analyze the rest.'
      : 'The run stopped. Finished parts are kept.');
    // The full analysis goes on by itself: open what there is, then check the picture.
    if (wantFull.current && run.state === 'completed' && run.saved && run.parts_completed) { wantFull.current = false; setPendingFull(run.saved); }
    else if (wantFull.current) { wantFull.current = false; setFull(old => old && {...old, health:{state:'waiting', message:run.state === 'cancelled' ? 'not started, because the run was cancelled' : 'not started, because the run has no result to open'}}); }
  }, [run, running]);
  function startFull(body) {
    wantFull.current = true; setPendingFull(null);
    setFull({key:null, health:null, cancel:null});
    return start({...body, movement:true});
  }
  function cancelFull() {
    wantFull.current = false; setPendingFull(null);
    if (running) { setFull(old => old && {...old, health:{state:'waiting', message:'not started, because the run was cancelled'}}); return cancel(); }
    full?.cancel?.();
  }

  async function start(body) {
    setWorking(true); setError(''); setMessage('Starting…');
    try { setRun(await request('', { method:'POST', body }, 30000)); setMessage('Running on this computer. You can keep reviewing below, or leave this page and come back.'); }
    catch (err) { setMessage(''); setError(refused(err) ? err.message : `${err.message} Choose Refresh choices to check whether the run started.`); }
    finally { setWorking(false); }
  }
  async function cancel() {
    setWorking(true); setError('');
    try { setRun(await request('/cancel', { method:'POST', body:{} }, 30000)); }
    catch (err) { setError(refused(err) ? err.message : `${err.message} The cancel is unconfirmed. Choose Refresh choices to check.`); }
    finally { setWorking(false); }
  }
  async function forget(row) {
    setWorking(true); setError('');
    try { setSaved((await request(`/runs/${row.id}/forget`, { method:'POST', body:{} })).saved); setMessage(`Removed the saved parts for ${row.recording}. The recording itself is untouched.`); }
    catch (err) { setError(err.message); }
    finally { setWorking(false); }
  }
  async function open(row, asFull = false) {
    const intent = reviewOpening.begin();
    if (!intent) return;
    controller.current?.abort(); controller.current = new AbortController();
    const {signal} = controller.current;
    setOpening(row.id); setError(''); setMessage('Opening…');
    try {
      const value = await openWholeRun(row.id, token.current, signal, { onProgress:setMessage });
      if (signal.aborted) return; // Recognition was left while this was opening. A full analysis keeps what it still has to open.
      if (!reviewOpening.isCurrent(intent)) { if (asFull) setPendingFull(null); return; } // Something else was opened on purpose.
      if (asFull) setPendingFull(null);
      if (onResult({...value, full:asFull, listen:{path:`analysis/whole/runs/${row.id}`, token:token.current}}, intent) === false) return;
      setMessage(value.file ? 'Timeline opened with its recording.' : 'Timeline opened. Choose the original recording below to watch its moments.');
    } catch (err) { if (!signal.aborted) { if (asFull) setPendingFull(null); setMessage(''); setError(err.message); } }
    finally { if (controller.current?.signal === signal) setOpening(null); }
  }
  // Continue needs the same file still in the folder; the service checks its fingerprint again.
  const listed = row => whole.recordings.find(r => r.name === row.recording && r.bytes === row.bytes);
  const busy = working || running || Boolean(opening) || blocked || !connected;
  const done = run ? run.parts_completed + run.parts_failed + run.parts_skipped : 0;
  return <div className="whole-recording" role="group" aria-label="Analyze a whole recording in parts">
    <h3>Longer recordings</h3>
    <p>One analysis reads up to {(6000).toLocaleString()} frames. A longer recording can be done in parts and joined into one timeline. Up to {whole.limits.parts} parts or {size(whole.limits.recording_bytes)} in one run. The recording is not changed and nothing leaves this computer.</p>
    <div className="whole-recording-start">
      <label>Recording<select aria-label="Long recording" value={recording} disabled={busy} onChange={e => setRecording(e.target.value)}>
        <option value="">Choose a recording…</option>{whole.recordings.map(r => <option key={r.id} value={r.id}>{r.name} · {size(r.bytes)}</option>)}</select></label>
      <button className="button amber" disabled={busy || !ready || !recording || !compatible} onClick={() => startFull({recording, model, rules})}>Full analysis</button>
      <button className="button" disabled={busy || !ready || !recording || !compatible} onClick={() => start({recording, model, rules})}>Analyze whole recording</button>
      {running && !full && <button className="button" disabled={working || !connected} onClick={cancel}>Cancel run</button>}
    </div>
    <p className="local-analysis-limits">Full analysis does everything in one go: objects, tracks and rules, then movement of each tracked person, then picture health, and opens one timeline. Analyze whole recording does the first step only. Movement may use up to {minutes(whole.limits.movement_seconds ?? 3600)} in one run; what does not fit is named as not measured.</p>
    {full && <div className="full-analysis" role="group" aria-label="Full analysis">
      <ol aria-label="Full analysis steps">{fullSteps(run?.movement ? run : null, full.health).map(step => <li key={step.id} data-state={step.state}>
        <strong>{step.label}</strong> <span>{stepWords[step.state]}{step.detail ? ` · ${step.detail}` : ''}</span></li>)}</ol>
      {full.health?.state === 'running' && <progress aria-label="Picture health progress" value={full.health.done} max={full.health.total} />}
      <div className="local-analysis-actions">
        {(running || full.cancel) && <button className="button" disabled={working || !connected} onClick={cancelFull}>Cancel full analysis</button>}
        {!running && !full.cancel && !opening && <button className="text-button" onClick={() => setFull(null)}>Hide these steps</button>}</div>
    </div>}
    <p className="local-analysis-limits">Uses the model and rules chosen above. {whole.retention === 'private-local-folder' ? 'Finished parts are kept in a private folder on this computer, so a run can continue after the app restarts.' : 'Finished parts are kept until the local app stops.'}</p>
    {run && <div className="local-analysis-job" role="status" aria-live="polite">
      <strong>{run.recording}</strong><span>{running ? `${phases[run.phase] || run.phase}${run.part !== null && run.parts ? ` · part ${run.part + 1} of ${run.parts}` : ''}` : run.state} · {run.elapsed_seconds}s</span>
      {run.parts > 0 && <p>{run.parts_completed} of {run.parts} parts have a result{run.parts_reused ? ` · ${run.parts_reused} kept from before, not analyzed again` : ''}{run.parts_failed ? ` · ${run.parts_failed} could not be analyzed` : ''}{run.parts_skipped ? ` · ${run.parts_skipped} cannot be cut` : ''}</p>}
      {running && <progress aria-label="Parts finished" value={run.parts ? done : undefined} max={run.parts || undefined} />}
      {run.error && run.state === 'failed' && <p className="recognition-error">{run.error.message}</p>}
    </div>}
    {saved.length > 0 && <ul className="whole-recording-saved" aria-label="Saved whole-recording runs">{saved.map(row => {
      const current = running && run.saved === row.id, again = listed(row);
      return <li key={row.id}><div><strong>{row.recording}</strong>
        <span>{row.parts_completed} of {row.parts} parts have a result{row.finished ? '' : ' · not finished'}{row.movement ? ` · movement in ${row.movement_measured}${row.movement_left_out ? `, left out in ${row.movement_left_out}` : ''}` : ''} · {row.model} · {row.rules}</span></div>
        <div className="local-analysis-actions">
          <button className="button" disabled={busy || !row.parts_completed} onClick={() => open(row)}>{opening === row.id ? 'Opening…' : 'Open timeline'}</button>
          {row.parts_completed < row.parts && !current && <button className="button" disabled={busy || !again || !ready} title={again ? undefined : 'Put the same recording back in the recordings folder, then choose Refresh choices.'}
            onClick={() => (row.movement ? startFull : start)({recording:again.id, model:row.model_id, rules:row.rules_id})}>{row.movement ? 'Continue full analysis' : 'Continue'}</button>}
          {row.parts_completed === row.parts && row.movement && row.movement_left_out > 0 && !current && <button className="button" disabled={busy || !again || !ready} title={again ? undefined : 'Put the same recording back in the recordings folder, then choose Refresh choices.'}
            onClick={() => startFull({recording:again.id, model:row.model_id, rules:row.rules_id})}>Measure the movement left out</button>}
          <button className="text-button" disabled={busy || current} onClick={() => forget(row)} aria-label={`Remove saved parts for ${row.recording}`}>Remove</button>
        </div></li>;
    })}</ul>}
    {opening && <button className="button" onClick={() => { setPendingFull(null); controller.current?.abort(); }}>Cancel opening</button>}
    {message && <p className="local-analysis-message" role="status">{message}</p>}
    {error && <p className="recognition-error" role="alert">{error}</p>}
  </div>;
}
