import React, { useRef, useState } from 'react';
import { clock } from './context-timeline.mjs';
import { useAbandon } from './PlaybackCopy.jsx';
import { listenTo, soundDefinitions, soundGaps, soundKinds, stopListening } from './sound.mjs';
import { downloadBlob } from './clip-capture.mjs';

const guide = 'https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/sound.md';
const names = {speech:'Speech', sounds:'Sounds', loud:'Sudden loud moments'};

/** Listens to the recording behind this timeline. Nothing starts until the button is pressed. value: {record} or null. */
export default function Sound({origin, run, value, extent, onChange}) {
  const [done, setDone] = useState(null), [message, setMessage] = useState(''), [stopping, setStopping] = useState(false);
  const job = useRef(null), latest = useRef(); latest.current = {run, onChange};
  const length = Math.max(1, Math.round(extent));
  useAbandon(job, origin, stopListening, () => setDone(null));
  async function start() {
    const controller = job.current = new AbortController();
    setDone(0); setMessage(''); setStopping(false);
    try {
      const record = await listenTo(origin, run, {signal:controller.signal, progress:n => setDone(n)});
      if (!controller.signal.aborted && latest.current.run === run) latest.current.onChange({record});
    } catch (error) { if (!controller.signal.aborted) setMessage(error.message); }
    finally { if (job.current === controller) { job.current = null; setDone(null); } }
  }
  // The step ends by itself after this and hands over what it heard so far.
  async function stop() {
    setStopping(true);
    try { await stopListening(origin); } catch (error) { setStopping(false); setMessage(error.message); }
  }
  const record = value?.record, heard = record?.listened.length > 0;
  return <section className="person-movement sound" aria-label="Sound">
    <h3>Sound</h3>
    {record ? <>
      <p role="status">{!record.track ? 'This recording has no sound track. The sound rows read not measured, which is not the same as silence.' :
        !heard ? 'The sound track carries no signal. The camera’s microphone may be off. The sound rows read not measured.' :
        `Listened up to ${clock(record.read_until)}.${record.stopped ? ` Then ${soundGaps[record.stopped]}, so the rest reads not measured.` : ''} ${record.speech.state === 'listened'
          ? `${record.speech.found.length} ${record.speech.found.length === 1 ? 'stretch' : 'stretches'} of speech, ${record.sounds.found.length} listed ${record.sounds.found.length === 1 ? 'sound' : 'sounds'} and ${record.loud.found.length} sudden loud ${record.loud.found.length === 1 ? 'moment' : 'moments'}.`
          : `${record.loud.found.length} sudden loud ${record.loud.found.length === 1 ? 'moment' : 'moments'}.`}`}</p>
      {record.track && record.speech.state !== 'listened' && <p>{record.speech.state === 'unusable' ? 'The speech and sound models on this computer could not be used.' : 'The speech and sound models are not installed on this computer, so only loudness was measured.'} <a href={guide} target="_blank" rel="noreferrer">How to install them</a>.</p>}
      {record.speech.found.length > 0 && <p>The words are a machine’s guess. Listen to the moment before relying on them.</p>}
      <div className="local-analysis-actions">
        {origin && done === null && <button type="button" className="button" onClick={start}>Listen again</button>}
        <button type="button" className="button" onClick={() => downloadBlob(new Blob([JSON.stringify(record)], {type:'application/json'}), `dvr-${record.source_sha256.slice(0, 12)}-sound.json`)}>Save sound record</button>
        <button type="button" className="text-button" onClick={() => { setMessage(''); onChange(null); }}>Remove from timeline</button></div>
    </> : !origin ? <p>To hear what is on the sound track, choose Analyze a recording above and analyze this file on this computer.</p> : done === null && <>
      <p>Adds speech with its words, a short list of sounds such as alarms and barking, and sudden loud moments. It runs on this computer, and no sound or text is sent anywhere.</p>
      <p>Recording or transcribing a conversation can need the consent of the people in it. The rules depend on where you are. Listen only to recordings you are allowed to use this way.</p>
      <button type="button" className="button" onClick={start}>Listen to this recording</button>
    </>}
    {done !== null && <div className="playback-copy-progress"><progress aria-label="Listening progress" value={Math.min(done, length)} max={length} />
      <span>{clock(Math.min(done, length))} of {clock(length)}</span>
      <button type="button" className="button" disabled={stopping} onClick={stop}>{stopping ? 'Stopping…' : 'Stop and keep what was heard'}</button></div>}
    {message && <p className="recognition-error" role="alert">{message}</p>}
    <details><summary>How each is decided</summary><dl>{Object.entries(names).map(([id, name]) => <div key={id}><dt>{name}</dt><dd>{soundDefinitions[id]}</dd></div>)}</dl>
      <p>Listed sounds: {Object.values(soundKinds).join(', ').toLowerCase()}.</p></details>
  </section>;
}
