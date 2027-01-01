import React, { useEffect, useRef, useState } from 'react';
import { cancelCopy, makeCopy } from './playback-copy.mjs';
import { downloadBlob } from './clip-capture.mjs';

// Leaving this recording or the page also stops the local work, which would otherwise
// block the next analysis with no control left to cancel it.
export function useAbandon(job, origin, cancel, reset) {
  useEffect(() => {
    const abandon = () => {
      if (!job.current) return;
      job.current.abort(); job.current = null; reset();
      cancel(origin, {keepalive:true}).catch(() => {}); // Nobody is left to tell.
    };
    window.addEventListener('pagehide', abandon);
    return () => { window.removeEventListener('pagehide', abandon); abandon(); };
  }, [origin]);
}

// Shown in place of the picture when this browser cannot play the original.
export default function PlaybackCopy({origin, expected, frames, onReady}) {
  const [done, setDone] = useState(null), [message, setMessage] = useState('');
  const job = useRef(null);
  useAbandon(job, origin, cancelCopy, () => setDone(null));
  async function start() {
    const controller = job.current = new AbortController();
    setDone(0); setMessage('');
    try {
      const copy = await makeCopy(origin, expected, {signal:controller.signal, progress:n => setDone(n)});
      if (!controller.signal.aborted) onReady(copy);
    } catch (error) { if (!controller.signal.aborted) setMessage(error.message); }
    finally { if (job.current === controller) { job.current = null; setDone(null); } }
  }
  async function cancel() {
    job.current?.abort(); job.current = null;
    setDone(null);
    try { await cancelCopy(origin); setMessage('Copy cancelled. The original and its results are unchanged.'); }
    catch (error) { setMessage(error.message); }
  }
  return <div className="playback-copy" role="region" aria-label="Playable copy">
    <strong>This browser can’t play this recording’s video format.</strong>
    {origin ? <>
      <p>The analysis is complete and the original is unchanged. Make a playable copy on this computer to see the picture and boxes here.</p>
      {done === null ? <button type="button" className="button amber" onClick={start}>Make a playable copy</button> :
        <div className="playback-copy-progress"><progress aria-label="Playable copy progress" value={Math.min(done, frames)} max={frames} />
          <span>{Math.min(done, frames).toLocaleString()} of {frames.toLocaleString()} frames</span>
          <button type="button" className="button" onClick={cancel}>Cancel copy</button></div>}
    </> : <p>The results below still work. To see the picture, choose Analyze a recording above and analyze this file on this computer. A playable copy can then be made here.</p>}
    {message && <p className="recognition-error" role="alert">{message}</p>}
  </div>;
}

const codecs = {hevc:'H.265', h264:'H.264', mjpeg:'Motion JPEG', mpeg4:'MPEG-4', mpeg2video:'MPEG-2'};

export function CopyNotice({copy, name}) {
  const stem = `${name.replace(/\.[^.]+$/, '')}-playable-copy`;
  const {record} = copy;
  return <details className="playback-copy-notice"><summary>Showing a playable copy. The original is unchanged.</summary>
    <p>Made on this computer from this {codecs[record.parent.codec] ?? record.parent.codec} recording, without sound. Boxes, rules and fingerprints come from the original; each picture keeps its original time.
      {' '}Stills and movement measured here come from the copy, which is slightly compressed.{record.complete ? '' : ` The copy covers the first ${record.frames.toLocaleString()} frames.`}</p>
    <p>Original SHA-256: <code>{record.parent_sha256}</code></p><p>Copy SHA-256: <code>{record.copy_sha256}</code></p>
    <p>{record.made_with.tool} · {record.made_with.encoder} · {record.width}×{record.height}</p>
    <div className="local-analysis-actions"><button type="button" className="button" onClick={() => downloadBlob(copy.file, `${stem}.mp4`)}>Save copy</button>
      <button type="button" className="button" onClick={() => downloadBlob(new Blob([JSON.stringify(record, null, 2)], {type:'application/json'}), `${stem}.json`)}>Save copy record</button></div>
  </details>;
}
