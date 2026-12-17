import React, { useEffect, useRef, useState } from 'react';
import {answer, maxBytes, nearest, readKinescope} from './kinescope.mjs';
import './kinescope.css';

export default function KinescopePanel({hash, duration, frames, index, onSeek, partial, example=null}) {
  const [data,setData] = useState(example);
  const [history,setHistory] = useState([]);
  const [question,setQuestion] = useState('');
  const [notice,setNotice] = useState('');
  const [reveal,setReveal] = useState(false);
  const [allowed,setAllowed] = useState(false);
  const ticket = useRef(0), log = useRef(null);
  useEffect(()=>()=>{ ticket.current++; },[]);
  useEffect(()=>{if(log.current) log.current.scrollTop=log.current.scrollHeight;},[history]);
  function clear() {
    ticket.current++;
    setHistory([]); setQuestion(''); setNotice(''); setData(null); setReveal(false); setAllowed(false);
  }
  async function attach(e) {
    const file=e.target.files[0];
    e.target.value='';
    if (!file || !allowed) return;
    const id=++ticket.current;
    setNotice('Checking metadata…');
    try {
      if (file.size>maxBytes) throw new Error('Choose an export up to 256 KiB.');
      const next=readKinescope(await file.text(),hash,duration);
      if (id!==ticket.current) return;
      setData(next); setNotice(''); setHistory([]); setReveal(false);
    } catch (err) {
      if (id===ticket.current) setNotice(err instanceof DOMException?'Could not open the selected file.':err.message);
    }
  }
  function ask(q) {
    if (!q.trim()) return;
    const response=answer(data,q,frames[index]?.seconds);
    setHistory(h=>[...h.slice(-7),{q,...response}]);setQuestion('');
  }
  return <section className="ks-review" aria-label="Kinescope movement review">
    <div className="ks-row"><strong>Kinescope</strong><small>{example?'SIMULATED':'LOCAL REVIEW'} · {partial?'PARTIAL DVR':'UNSIGNED'}</small>
      {data && !example && <button type="button" onClick={clear}>Clear metadata</button>}</div>
    {!data ? <>
      <p>Inspect movement and optional speech guesses from a Kinescope 2 export for this recording. No changes to Events or reports.</p>
      <label><input type="checkbox" checked={allowed} onChange={e=>{if(!e.target.checked) clear();else setAllowed(true);}}/> I have permission to review this footage and its metadata.</label>
      <input type="file" aria-label="Attach Kinescope metadata" accept=".json" disabled={!allowed || !Number.isFinite(duration)} onChange={attach}/>
      <p role="status">{notice || (!Number.isFinite(duration)?'Waiting for recording duration.':'')}</p>
    </> : <>
      <p>{example?'Fictional practice scene.':'Recording hash matches. Measurements are unverified.'} Selected DVR sample {frames[index].seconds.toFixed(2)}s · {data.samples.length} visual samples</p>
      <svg role="img" aria-label="Mouth gap in mint, wrist height in violet, selected DVR sample in white" viewBox="0 0 720 92" width="100%">
        {data.samples.map((p,i)=>{
          const x=p.t/data.duration*720, h=Math.min(36,p.gap*120);
          return <g key={i}>{p.gap!==null&&<rect x={x} y={40-h} width={Math.min(5,540/data.samples.length)} height={h+1} fill="#64ebcb"/>}
            {p.wrist!==null&&<circle cx={x} cy={68-17*Math.max(-1,Math.min(1,p.wrist))} r="2.3" fill="#bdabff"/>}</g>;
        })}
        <line x1={frames[index].seconds/data.duration*720} x2={frames[index].seconds/data.duration*720} y1="0" y2="92" stroke="white" strokeWidth="2"/>
      </svg>
      <small>Mouth gap · Wrist height · Missing values leave gaps</small>
      <div className="ks-row">{['Mouth','Wrist','Overlap','This sample','Coverage'].map(k=>
        <button type="button" key={k} onClick={()=>ask(k)}>{k}</button>)}</div>
      <div ref={log} role="log" aria-label="Movement answers" className="ks-chat">
        {history.length===0 && <p>{answer(data,'summary').text}</p>}
        {history.map(({q,text,ranges},i)=><div key={i}><b>{q}</b><p>{text}</p><div className="ks-row">{ranges.map(([a,b])=>{
          const target=data.samples[a].t, link=nearest(frames,target);
          const range=target.toFixed(2)+'–'+data.samples[b].t.toFixed(2)+'s';
          return link?<button type="button" key={a} onClick={()=>onSeek(link.index)}>{range} → DVR {link.seconds.toFixed(2)}s (Δ {link.offset.toFixed(2)}s)</button>:
            <span key={a}>{range} · No aligned DVR sample</span>;
        })}</div></div>)}
      </div>
      <form className="ks-row" onSubmit={e=>{e.preventDefault();ask(question);}}>
        <input aria-label="Ask Kinescope" maxLength={180} value={question} placeholder="When did a hand rise?" onChange={e=>setQuestion(e.target.value)}/>
        <button type="submit">Ask ↑</button>
      </form>
      {data.withheld && <p role="status">Speech withheld. {data.withheld}</p>}
      {data.speech && <div className="ks-speech"><button type="button" aria-expanded={reveal} onClick={()=>setReveal(!reveal)}>{reveal?'Hide speech':'Review speech'}</button>
        {reveal && <><p>Unverified visual guess for the entire clip. No word timing. Do not treat as a quotation.</p><bdi>{data.speech}</bdi></>}</div>}
    </>}
  </section>;
}
