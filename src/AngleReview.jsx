import AngleChat, { AngleAttachment } from './AngleChat.jsx';
import React, { useEffect, useRef, useState } from 'react';
import { MAX_VIDEO_BYTES } from './recognition.mjs';
import { sha256File } from './sha256.mjs';
import { coverage, target, addMark } from './angle-review.mjs';
import './angle-review.css';

function stamp(t) {
  const ticks = Math.round(t * 100);
  return Math.floor(ticks / 6000) + ':' + ((ticks % 6000) / 100).toFixed(2).padStart(5, '0');
}
const valid = v => v && !v.error && v.videoWidth && Number.isFinite(v.duration) && v.duration > 0;

function Angle({ player, clip, update, remove }) {
  const ref = clip.video;
  const [cue, setCue] = useState(0);
  const [message, setMessage] = useState('Loading');
  const { id, url, offset, duration, failed } = clip;
  const linked = Number.isFinite(offset);
  useEffect(() => {
    const a = player.current, v = ref.current;
    if (!linked || !a || failed) return;
    let blocked = false, pending = false, disposed = false;
    function sync() {
      if (disposed) return;
      const t = valid(a) && valid(v) && !a.seeking && a.readyState >= 2
        ? target(a.currentTime, v.duration, offset, v.seekable) : null;
      if (t === null || blocked) {
        v.pause();
        setMessage(blocked ? 'Playback blocked · re-align' :
          !valid(a) || !valid(v) || a.seeking || a.readyState < 2 ? 'Waiting for video' : 'No footage');
        return;
      }
      const run = !a.paused && !a.ended && a.readyState >= 3;
      if (!run) v.pause();
      const delta = Math.abs(v.currentTime - t);
      if (v.seeking || delta > (run ? .15 : .015)) {
        setMessage('Seeking');
        if (!v.seeking) v.currentTime = t;
        return;
      }
      setMessage(v.readyState >= 2 ? '' : 'Buffering');
      v.playbackRate = a.playbackRate;
      if (run && v.paused && !pending) {
        pending = true;
        v.play().catch(e => { if (e.name !== 'AbortError') blocked = true; })
          .finally(() => { pending = false; });
      }
    }
    const events = ['play','pause','seeking','seeked','ended','waiting','error'];
    events.forEach(e => a.addEventListener(e, sync));
    v.addEventListener('seeked', sync);
    const timer = setInterval(sync, 60);
    sync();
    return () => {
      disposed = true;
      clearInterval(timer);
      events.forEach(e => a.removeEventListener(e, sync));
      v.removeEventListener('seeked', sync);
      v.pause();
    };
  }, [player, linked, offset, failed]);

  function align() {
    const a = player.current, v = ref.current;
    a.pause();
    v.pause();
    if (!valid(a) || !valid(v) || a.seeking || v.seeking || a.readyState < 2 || v.readyState < 2 ||
        a.ended || v.ended || target(v.currentTime, v.duration, 0, v.seekable) === null) {
      setMessage('Pause both clips on playable frames');
      return;
    }
    setMessage('Seeking');
    update({ offset: v.currentTime - a.currentTime });
  }

  return <div className="ar-tile">
    <div className="ar-picture">
      <video ref={ref} src={url} muted controls={!linked} playsInline preload="auto"
        onTimeUpdate={e => { if (!linked) setCue(e.currentTarget.currentTime); }}
        aria-label={'Angle ' + id} onLoadedMetadata={e => {
          const v = e.currentTarget;
          update(valid(v) ? { duration: v.duration } : { failed: true });
          if (!linked) setMessage('');
        }} onError={() => update({ failed: true })} />
      <b>{id} · {linked ? (offset >= 0 ? '+' : '') + offset.toFixed(2) + ' s' : 'Independent'}</b>
      {(failed || message) && <span className="ar-mask">{failed ? 'Video unavailable' : message}</span>}
    </div>
    <div className="ar-actions">
      {!failed && (linked ? <button onClick={() => {
        player.current.pause();
        setMessage('');
        setCue(ref.current.currentTime);
        update({ offset: null });
      }}>Re-align {id}</button> : <>
        <input aria-label={'Cue ' + id} type="range" min="0" max={duration || 0} value={cue} step=".01"
          onChange={e => { setCue(+e.target.value); ref.current.pause(); ref.current.currentTime = +e.target.value; setMessage(''); }} />
        <button disabled={!duration} onClick={align}>Link {id} here</button>
      </>)}
      <button onClick={remove}>Remove {id}</button>
    </div>
    {linked && duration && !failed && clip.hash && <AngleAttachment clip={clip} update={update}/>}
  </div>;
}

export default function AngleReview({ reference, player, hash, example, events = [], onEvent }) {
  const [clips, setClips] = useState(() => (example || []).map(c=>({...c,video:React.createRef()})));
  const [allowed, setAllowed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [marks, setMarks] = useState([]);
  const [clock, setClock] = useState({ time: 0, duration: 0 });
  const urls = useRef(new Set()), job = useRef(null);
  const { time, duration } = clock;
  useEffect(() => {
    const a = player.current, owned = urls.current;
    const read = () => setClock({ time: a.currentTime || 0, duration: valid(a) ? a.duration : 0 });
    const events = ['loadedmetadata','timeupdate','seeking','seeked','error','durationchange'];
    events.forEach(e => a.addEventListener(e, read));
    read();
    return () => {
      events.forEach(e => a.removeEventListener(e, read));
      job.current?.abort();
      owned.forEach(url => URL.revokeObjectURL(url));
      owned.clear();
    };
  }, [player]);

  async function attach(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!allowed || !file || job.current || clips.length >= 3) return;
    if (!file.size || file.size > MAX_VIDEO_BYTES) return setError('Choose a nonempty video up to 512 MiB.');
    player.current.pause();
    const abort = new AbortController();
    job.current = abort;
    setBusy(true);
    setError('');
    try {
      const digest = await sha256File(file, { signal: abort.signal });
      if (abort.signal.aborted) return;
      if (digest === hash || clips.some(c => c.hash === digest)) return setError('Already in this review.');
      const url = URL.createObjectURL(file);
      urls.current.add(url);
      const id = ['B','C','D'].find(k => !clips.some(c => c.id === k));
      setClips(list => [...list, { id, hash: digest, url, video: React.createRef(), offset: null }]);
    } catch {
      if (!abort.signal.aborted) setError('Unable to read recording.');
    } finally {
      if (!abort.signal.aborted) { setBusy(false); job.current = null; }
    }
  }
  function jump(t) {
    player.current.pause();
    player.current.currentTime = t;
  }
  return <>
    {clips.map(c => <Angle key={c.url} clip={c} player={player}
      update={patch => setClips(list => list.map(x => x.url === c.url ? {...x, ...patch} : x))}
      remove={() => {
        if (urls.current.delete(c.url)) URL.revokeObjectURL(c.url);
        setClips(list => list.filter(x => x.url !== c.url));
      }} />)}
    <section className="ar-console" aria-label="Multi-angle review">
      <div className="ar-actions"><strong>Multi-angle review</strong>
        <span>A · Reference</span><output>{stamp(time)} / {stamp(duration)}</output>
      </div>
      {!!clips.length && <>
        <input type="range" aria-label="Shared timeline" min="0" max={duration} step=".01"
          value={time} disabled={!duration} onChange={e => jump(+e.target.value)} />
        {[{id:'A',duration,offset:0}, ...clips].map(c => {
          const span = !c.failed && coverage(duration, c.duration, c.offset);
          return <div className="ar-lane" key={c.id}>
            <b>{c.id}</b><div>{span && <i style={{left:100*span.start/duration+'%',width:100*(span.end-span.start)/duration+'%'}}/>}
              {!!duration && <em style={{left:100*time/duration+'%'}}/>}</div>
            <small>{span ? stamp(span.start)+' – '+stamp(span.end) : c.failed ? 'Unavailable' : 'Unlinked'}</small>
          </div>;
        })}
        <div className="ar-actions">
          <button disabled={!duration || marks.length >= 24} onClick={() => setMarks(addMark(marks, player.current.currentTime, duration))}>+ Mark moment</button>
          {marks.map(t => <button key={t} onClick={() => jump(t)}>{stamp(t)}</button>)}
          {!!marks.length && <button onClick={() => setMarks([])}>Clear marks</button>}
          {!!events.length && <select aria-label="Jump to observation" value="" onChange={e => onEvent(+e.target.value)}>
            <option value="" disabled>Jump to observation</option>
            {events.map((e,i) => <option key={i} value={i}>{stamp(e.seconds)} · {e.rule}</option>)}
          </select>}
        </div>
        <p>Play from A. Bars show estimated clip spans. Check for clock drift and missing frames. {!example && 'Only A supplies DVR detections.'}</p>
        {clips.some(c => c.offset === null) && <p>Pause A on a distinct moment. Find the same moment in the independent video and link here.</p>}
        <AngleChat key={JSON.stringify([!!reference,duration,clips.map(c=>[c.url,c.offset,c.duration,c.failed,!!c.data])])}
          player={player} reference={reference} clips={clips} jump={jump} example={example}/>
      </>}
      {!example && <>
        <label><input type="checkbox" checked={allowed} disabled={busy} onChange={e => {
          setAllowed(e.target.checked);
          if (!e.target.checked) {
            urls.current.forEach(url => URL.revokeObjectURL(url));
            urls.current.clear();
            setClips([]);
            setMarks([]);
            setError('');
          }
        }} /> I’m authorized to review additional local recordings and their metadata.</label>
        {allowed && clips.length < 3 && <label>{busy ? 'Checking file…' : 'Add angle · up to 512 MiB'}
          <input aria-label="Add local angle" type="file" accept="video/*" disabled={busy || !duration} onChange={attach} /></label>}
        {error && <p role="alert">{error}</p>}
        {allowed && <p>Temporary review only. Leaving this view clears added angles and marks.</p>}
      </>}
    </section>
  </>;
}
