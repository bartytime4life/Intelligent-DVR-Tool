import React, {useEffect, useRef, useState} from 'react';
import {onLocalDvr} from './ollama.mjs';
import {sampleCount} from './measurements.mjs';

let running = null;
export default function MeasureClip({id,player,hash,duration,onResult}) {
  const job = useRef(null);
  const [done,setDone] = useState(null);
  const [status,setStatus] = useState('');
  useEffect(()=>()=>job.current?.abort(),[hash,duration,player]);
  if (!onLocalDvr() || !Number.isFinite(duration)) return null;
  if (sampleCount(duration)<3) return <p>Local measurement needs at least three samples at 12 Hz and a clip up to 12 seconds.</p>;
  async function start() {
    if (running) return setStatus('Finish or cancel the current measurement first.');
    const url = player.current?.src;
    const controller = new AbortController();
    running = job.current = controller;
    const signal = controller.signal;
    setDone(0);
    setStatus('Preparing local model…');
    try {
      const {analyze} = await import('./local-holistic.mjs');
      const data = await analyze({hash,duration,url,signal,progress:(n,total)=>{
        if (signal.aborted) return;
        setDone(n/total);
        setStatus(n+' of '+total+' samples');
      }});
      if (signal.aborted || player.current?.src !== url) return;
      setStatus('');
      onResult(data);
    } catch (error) {
      if (!signal.aborted) setStatus(/^(No usable landmarks|Frame timing)/.test(error.message) ? error.message :
        'Local analysis failed. Check WebGL, the installed model and clip playback, or attach an export.');
    } finally {
      running = job.current = null;
      if (!signal.aborted) setDone(null);
    }
  }
  return <div className="ks-measure">
    {done===null ? <button type="button" onClick={start}>Measure movement · {id}</button> :
      <><progress aria-label={'Measurement '+id} value={done} max="1"/>
        <button type="button" onClick={()=>{job.current?.abort();setDone(null);setStatus('Cancelled.');}}>Cancel {id}</button></>}
    <small role="status">{status || 'On this computer · single person · no audio'}</small>
  </div>;
}

export function QualityReadout({data}) {
  const q=data.generated?.quality;
  if (!q) return null;
  return <p>Distinct frame times verified · {q.score}% passed brightness and detail checks.
    Border motion in {q.moving} pairs · {q.quiet} quiet · {q.unknown} uncertain.
    Camera stability remains unverified.</p>;
}
