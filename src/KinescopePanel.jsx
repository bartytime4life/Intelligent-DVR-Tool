import MotionLab from "./MotionLab.jsx";
import MeasureClip, {QualityReadout} from './MeasureClip.jsx';
import React, { useEffect, useRef, useState } from 'react';
import {classifyReviewQuestion, discover, onLocalDvr} from './ollama.mjs';
import {followReview, restrictedQuestion, sceneAnswer, timedAnswer, answer, maxBytes, nearest, readKinescope} from './kinescope.mjs';
import {bones} from './kinescope-motion.mjs';
import './kinescope.css';

function BodyDiagram({motion, player, previewTime}) {
  const [sample,setSample]=useState(-1);
  useEffect(()=>{
    const el=player?.current;
    if (!el) return;
    let request;
    function update() {
      cancelAnimationFrame(request);
      setSample(el.seeking || el.error || el.readyState<2 ? -1 : Math.round(el.currentTime*12));
      if (!el.paused && !el.ended) request=requestAnimationFrame(update);
    }
    const events=['play','pause','seeking','seeked','loadeddata','error','ended'];
    for (const event of events) el.addEventListener(event,update);
    update();
    return ()=>{
      cancelAnimationFrame(request);
      for (const event of events) el.removeEventListener(event,update);
    };
  },[player]);
  const current=Number.isFinite(previewTime)?Math.round(previewTime*12):sample;
  const row=motion.rows[current], points=row?.joints || [];
  const unit=Math.max(motion.width,motion.height)/200;
  return <div className="ks-body">
    <svg role="img" aria-label="Estimated joints at playback time"
      viewBox={`0 0 ${motion.width} ${motion.height}`}>
      {bones.map(([a,b])=>points[a]&&points[b]&&
        <line key={a+'-'+b} x1={points[a][0]} y1={points[a][1]} x2={points[b][0]} y2={points[b][1]}
          stroke={b>=8?'#bdabff':'#64ebcb'} strokeWidth={unit} />)}
      {points.map((p,i)=>p&&<circle key={i} cx={p[0]} cy={p[1]} r={unit*1.6} fill="#f1fcff"/>)}
    </svg>
    <div>
      <small>{row?'PLAYBACK · '+(current/12).toFixed(2)+'s':'NO NEARBY SAMPLE'}</small>
      <p>{points.filter(Boolean).length}/12 visible joints</p>
      <p>{row?.posture ? row.posture+'-like geometry' : 'Posture uncertain'}</p>
      <small>{motion.fixedCamera?'Fixed camera declared by operator':'Travel and transitions withheld'}</small>
    </div>
  </div>;
}

export default function KinescopePanel({onMeasurements, player, scene, hash, duration, frames, index, onSeek, partial, copySha=null, example=null}) {
  const [data,setData] = useState(example);
  useEffect(()=>{
    if (!onMeasurements || !data || example) return;
    const { samples, mouth, arm, overlap, sides, motion, duration, model } = data;
    onMeasurements({hash,data:{ samples, mouth, arm, overlap, sides, motion, duration, model }, ...(data.measuredOnCopy ? {copySha:data.measuredOnCopy} : {})});
    return () => onMeasurements(null);
  },[data,hash,example,onMeasurements]);
  const [history,setHistory] = useState([]);
  const [question,setQuestion] = useState('');
  const [notice,setNotice] = useState('');
  const [reveal,setReveal] = useState(false);
  const [allowed,setAllowed] = useState(false);
  const [model,setModel]=useState(''), [models,setModels]=useState([]);
  const [pending,setPending]=useState(''), [info,setInfo]=useState('');
  const task=useRef(null);
  const ticket = useRef(0), log = useRef(null);
  useEffect(()=>()=>{ ticket.current++; task.current?.abort(); },[]);
  useEffect(()=>{if(log.current) log.current.scrollTop=log.current.scrollHeight;},[history]);
  function clear() {
    stopAI();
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
  function stopAI() {
    task.current?.abort(); task.current=null;
    setPending('');setModel('');setModels([]);setInfo('');
  }
  async function findModels() {
    stopAI();
    const control=new AbortController();
    task.current=control;setPending('Looking for local models…');
    try {
      const {names}=await discover(control.signal);
      if (!control.signal.aborted) {
        setModels(names);
        setInfo(names.length?'Select a model to route typed questions.':'No local chat models found. Built-in answers remain available.');
      }
    } catch {
      if (!control.signal.aborted) setInfo('Cannot reach local Ollama. Built-in answers remain available.');
    } finally {
      if (task.current===control) {task.current=null;setPending('');}
    }
  }
  async function ask(q,typed=false) {
    if (!q.trim() || task.current) return;
    const second=frames[index]?.seconds;
    const follow=followReview(history,q,frames);
    const local=()=>/\b(objects?|detections?|people|counts?)\b/i.test(q) && !restrictedQuestion(q)
      ? sceneAnswer(scene,second) : answer(data,q,second);
    const timed=timedAnswer(data,q);
    let response=follow || timed || local(), via='Built-in';
    if (typed) setQuestion('');
    if (follow?.seekIndex!==undefined) onSeek(follow.seekIndex);
    if (typed && model && !/\b(left|right)\s+(hand|wrist)\b/i.test(q) && !follow && !timed && !restrictedQuestion(q) && !/say|said|words?|transcript|speech|read lips/i.test(q)) {
      const control=new AbortController();
      task.current=control;setPending('Classifying locally…');
      try {
        const topic=await classifyReviewQuestion(model,q,control.signal);
        if (control.signal.aborted) return;
        if (topic!=='unknown') {
          response=topic==='objects'?sceneAnswer(scene,second):answer(data,topic,second);
          via='Ollama topic · '+topic;
        } else via='Built-in · topic unclear';
      } catch {
        if (control.signal.aborted) return;
        via='Built-in · Ollama unavailable';
      } finally {
        if (task.current===control) {task.current=null;setPending('');}
      }
    }
    setHistory(h=>[...h.slice(-7),{...response,q,via}]);
  }
  return <section className={data?'ks-review ks-linked':'ks-review'} aria-label="Kinescope movement review">
    <div className="ks-row"><strong>Kinescope Intelligence</strong><small>{example?'SIMULATED':'LOCAL REVIEW'} · {partial?'PARTIAL DVR':'UNSIGNED'}</small>
      {data && !example && <button type="button" onClick={clear}>Clear metadata</button>}</div>
    {!data ? <>
      <p>Measure movement locally or attach a Kinescope 2 export. No changes to Events or reports.</p>
      <label><input type="checkbox" checked={allowed} onChange={e=>{if(!e.target.checked) clear();else setAllowed(true);}}/> I have permission to review this footage and its metadata.</label>
      {allowed && player && <MeasureClip id="A" player={player} hash={hash} duration={duration}
        onResult={next=>{ticket.current++;setData(copySha ? {...next,measuredOnCopy:copySha} : next);setNotice('');setHistory([]);setReveal(false);}}/>}
      <input type="file" aria-label="Attach Kinescope metadata" accept=".json" disabled={!allowed || !Number.isFinite(duration)} onChange={attach}/>
      <p role="status">{notice || (!Number.isFinite(duration)?'Waiting for recording duration.':'')}</p>
    </> : <>
      <p>{example?'Fictional practice scene.':'Recording hash matches. Measurements are unverified.'} Selected DVR sample {frames[index].seconds.toFixed(2)}s · {data.samples.length} visual samples</p>
      {data.generated && <small>Measured locally · {data.generated.model} · {data.generated.usable}/{data.samples.length} samples with landmarks · SHA-256 {hash.slice(0,12)}…</small>}
      {data.measuredOnCopy && <small>Measured on the playable copy · SHA-256 {data.measuredOnCopy.slice(0,12)}…</small>}
      <QualityReadout data={data}/>
      {data.motion && <MotionLab key={hash} data={data} frames={frames} onSeek={onSeek}/>}
      {data.motion && <BodyDiagram motion={data.motion} player={player} previewTime={example?frames[index].seconds:null}/>}
      <svg role="img" aria-label="Mouth gap in mint, wrist height in violet, selected DVR sample in white" viewBox="0 0 720 92" width="100%">
        {data.samples.map((p,i)=>{
          const x=p.t/data.duration*720, h=Math.min(36,p.gap*120);
          return <g key={i}>{p.gap!==null&&<rect x={x} y={40-h} width={Math.min(5,540/data.samples.length)} height={h+1} fill="#64ebcb"/>}
            {p.wrist!==null&&<circle cx={x} cy={68-17*Math.max(-1,Math.min(1,p.wrist))} r="2.3" fill="#bdabff"/>}</g>;
        })}
        <line x1={frames[index].seconds/data.duration*720} x2={frames[index].seconds/data.duration*720} y1="0" y2="92" stroke="white" strokeWidth="2"/>
      </svg>
      <small>Mouth gap · Wrist height · Missing values leave gaps</small>
      <div className="ks-lanes" aria-label="Movement intervals">
        {[['Mouth',data.mouth],['Wrist',data.arm],['Overlap',data.overlap],
          ...(data.motion?[['Posture',data.motion.poses],['Transitions',data.motion.changes],
            ['Reach',data.motion.reach],['Direction',data.motion.travel]]:[])].map(([name,runs])=>{
          const withheld=['Direction','Transitions'].includes(name) && !data.motion?.fixedCamera;
          return <button type="button" key={name} aria-label={name} disabled={!!pending} onClick={()=>ask(name)}>
            {name}<b aria-hidden="true">{withheld?'—':runs.length}</b>
          </button>;
        })}
      </div>
      <div className="ks-row">{['Summary','This sample','Coverage',...(scene?['Objects']:[])].map(k=>
        <button type="button" key={k} disabled={!!pending} onClick={()=>ask(k)}>{k}</button>)}</div>
      <div ref={log} role="log" aria-label="Movement answers" className="ks-chat">
        {history.length===0 && <p>{answer(data,'summary').text}</p>}
        {history.map(({q,text,ranges,via,cursor},i)=><div key={i}><small>{via}</small><br/><b>{q}</b><p>{text}</p><div className="ks-row">{ranges.map(([a,b],position)=>{
          const target=data.samples[a].t, link=nearest(frames,target);
          const range=target.toFixed(2)+(a===b?'':'–'+data.samples[b].t.toFixed(2))+'s';
          return link?<button type="button" key={a} aria-current={position===cursor || undefined} onClick={()=>{onSeek(link.index);setHistory(h=>h.map((entry,j)=>j===i?{...entry,cursor:position}:entry));}}>{range} → DVR {link.seconds.toFixed(2)}s (Δ {link.offset.toFixed(2)}s)</button>:
            <span key={a}>{range} · No aligned DVR sample</span>;
        })}</div></div>)}
      </div>
      <form className="ks-row" onSubmit={e=>{e.preventDefault();ask(question,true);}}>
        <input aria-label="Ask Kinescope" maxLength={180} value={question} disabled={!!pending}
          placeholder="What happened at 2s?" onChange={e=>setQuestion(e.target.value)}/>
        <button type="submit" disabled={!!pending || !question.trim()}>Ask ↑</button>
      </form>
      {history.at(-1)?.ranges.length>0 && <div className="ks-row" aria-label="Review follow-ups">
        {['Show me','Previous','Next'].map(k=><button key={k} type="button" disabled={!!pending} onClick={()=>ask(k)}>{k}</button>)}
      </div>}
      {onLocalDvr() && <details className="ks-local">
        <summary>{model?'Local routing · '+model:'Optional local AI'}</summary>
        <p>With a model selected, typed questions can go to Ollama on this computer. Keep private details out. No frames, measurements, speech candidates or chat history are attached. Answers use local measurements.</p>
        <div className="ks-row">
          <button type="button" disabled={!!pending} onClick={findModels}>Find local models</button>
          {models.length>0 && <select aria-label="Local question model" disabled={!!pending} value={model} onChange={e=>{setModel(e.target.value);setInfo('');}}>
            <option value="">Built-in only</option>
            {models.map(name=><option key={name} value={name}>{name}</option>)}
          </select>}
          {model && <button type="button" onClick={stopAI}>Turn off AI</button>}
        </div>
      </details>}
      {(pending||info) && <div className="ks-row"><small role="status">{pending||info}</small>
        {pending && <button type="button" onClick={stopAI}>Cancel</button>}</div>}
      {data.withheld && <p role="status">Speech withheld. {data.withheld}</p>}
      {data.speech && <div className="ks-speech"><button type="button" aria-expanded={reveal} onClick={()=>setReveal(!reveal)}>{reveal?'Hide speech':'Review speech'}</button>
        {reveal && <><p>Unverified visual guess for the entire clip. No word timing. Do not treat as a quotation.</p><bdi>{data.speech}</bdi></>}</div>}
    </>}
  </section>;
}
