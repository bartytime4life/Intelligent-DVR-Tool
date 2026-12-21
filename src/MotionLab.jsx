import React, {useState} from 'react';
import MotionReview from './MotionReview.jsx';
import {bones} from './kinescope-motion.mjs';
import {nearest} from './kinescope.mjs';
import {joints,limbTrack,trail} from './limb-track.mjs';
import './motion-lab.css';

export default function MotionLab({data,frames,onSeek}) {
  const [index,setIndex]=useState(4);
  const [cursor,setCursor]=useState(0);
  const [showFlow,setFlow]=useState(true);
  const {motion,generated,samples,sides}=data;
  if (!motion) return null;
  const {width,height,rows}=motion;
  const i=Math.min(cursor,rows.length-1);
  const field=generated?.frames?.[i];
  const t=field?.pts??samples[i].t;
  const link=nearest(frames,t);
  const track=limbTrack(motion,index,generated?.frames);
  const {point,speed}=track.samples[i];
  const path=trail(track.samples,i);
  const pose=rows[i].joints;
  const side=index%2?'right':'left';
  const radius=Math.min(width,height)/60;
  const moving=field?.vectors?.filter(v=>v.dx||v.dy) ?? [];
  const validSteps=track.samples.filter(s=>s.step!==null).length;
  return <details className="motion-lab">
    <summary>Motion Lab <span>Joint trails &amp; optical flow</span></summary>
    <div className="ml-controls">
      <select aria-label="Tracked joint" value={index>>1} onChange={e=>setIndex(2*Number(e.target.value)+index%2)}>
        {joints.map((name,j)=><option key={name} value={j}>{name}</option>)}
      </select>
      {['Left','Right'].map((name,j)=><button key={name} type="button" aria-pressed={j===index%2}
        onClick={()=>setIndex(index-index%2+j)}>{name}</button>)}
      {field && <label><input type="checkbox" checked={showFlow} onChange={e=>setFlow(e.target.checked)}/> Flow</label>}
    </div>
    <svg className="ml-field" width="100%" viewBox={`0 0 ${width} ${height}`} role="img"
      aria-label={side+' '+joints[index>>1]+' path and current pose in image coordinates'}>
      {showFlow && field && <g transform={`scale(${width/field.w} ${height/field.h})`}>
        {moving.map(({x,y,dx,dy})=><g key={x+'-'+y}>
          <line x1={x} y1={y} x2={x+dx} y2={y+dy} stroke="#ffbc63" strokeWidth=".6"/>
          <circle cx={x+dx} cy={y+dy} r=".8" fill="#ffbc63"/>
        </g>)}
      </g>}
      {bones.map(([a,b])=>pose[a] && pose[b] && <line key={a+'-'+b} x1={pose[a][0]} y1={pose[a][1]}
        x2={pose[b][0]} y2={pose[b][1]} stroke="#91abbf" strokeWidth={radius*.44}/>)}
      {path.slice(1).map(([x,y],j)=><line key={j} x1={path[j][0]} y1={path[j][1]} x2={x} y2={y}
        stroke="#53f2cd" opacity={(j+2)/path.length} strokeWidth={radius*.85}/>)}
      {point && <circle cx={point[0]} cy={point[1]} r={radius} fill="#53f2cd" stroke="#092834" strokeWidth={radius*.28}/>}
    </svg>
    <div className="ml-controls">
      <button type="button" disabled={!i} aria-label="Previous sample" onClick={()=>setCursor(i-1)}>−</button>
      <input type="range" aria-label="Motion sample" min="0" max={rows.length-1} value={i}
        onChange={e=>setCursor(Number(e.target.value))}/>
      <button type="button" disabled={i===rows.length-1} aria-label="Next sample" onClick={()=>setCursor(i+1)}>+</button>
      <output>{t.toFixed(3)}s · {field?'presented':'grid'}</output>
    </div>
    <div className="ml-stats">
      <span>Visible<b>{track.covered} / {rows.length}</b></span>
      <span>Path in view<b>{validSteps?Math.round(track.distance)+' px':'Unknown'}</b></span>
      <span>Image speed<b>{speed===null?'Unknown':Math.round(speed)+' px/s'}</b></span>
    </div>
    <p>{point?'Mint shows up to 12 consecutive samples.':'Joint missing here. Trail paused.'}
      {' '}{field ? i ? 'Amber dots mark vector ends. '+moving.length+' moving / '+field.vectors.length+
        ' matched patches. Border motion: '+field.stability+'.' : 'Flow starts at sample 2.' :
        'Measure locally for flow and frame times.'} Camera movement affects these values.</p>
    {(index>>1)===2 && <div className="ml-controls">
      {sides ? <><span>{sides[side].length} {side} wrist lifts</span>
        {sides[side].map(([a,b])=><button type="button" key={a} onClick={()=>setCursor(a)}>
          {samples[a].t.toFixed(2)}–{samples[b].t.toFixed(2)}s</button>)}</> : 'This export has combined wrist intervals only.'}
    </div>}
    {link?<button type="button" onClick={()=>onSeek(link.index)}>Show DVR sample at {link.seconds.toFixed(2)}s (Δ {link.offset.toFixed(2)}s)</button>:
      <small>No matching DVR sample within 0.25 seconds.</small>}
    <MotionReview data={data} cursor={i} onCursor={setCursor} index={index} onJoint={setIndex}/>
  </details>;
}
