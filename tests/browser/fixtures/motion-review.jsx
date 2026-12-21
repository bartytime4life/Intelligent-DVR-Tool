import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import MotionLab from '../../../src/MotionLab.jsx';
import {readKinescope} from '../../../src/kinescope.mjs';
function fixture(local=true, count=24) {
  const raw={schema:'kinescope.review.v2',source:'local single clip',reviewRequired:true,
    source_sha256:'a'.repeat(64),model:'MediaPipe Holistic 0.5.1675471629',durationSeconds:count/12,
    visualSpeechGuess:null,samples:Array.from({length:count},(_,i)=>({t:i/12,gap:null,wrist:null,tilt:null})),
    pose:{schema:'kinescope.pose.v1',width:640,height:480,fixedCamera:false,
      points:Array.from({length:count},(_,i)=>Array.from({length:12},(_,j)=>j===4 && i>=8 && i<=10?null:[180+j*12+i*2,100+(j>>1)*50]))}};
  const data=readKinescope(JSON.stringify(raw),raw.source_sha256,raw.durationSeconds);
  if(local) data.generated={frames:raw.samples.map(s=>({pts:s.t,vectors:[],w:160,h:120,stability:'unknown'}))};
  return data;
}
function App(){
  const [data,setData]=useState(()=>fixture()),[seek,setSeek]=useState(null);
  return <main className="ks-review"><h1>Generated motion review fixture</h1>
    <p>Component harness only; generated coordinates, no footage or inference.</p>
    <button onClick={()=>setData(fixture(false))}>Replace with import</button>
    <button onClick={()=>setData(fixture(true,6))}>Replace with short measurement</button>
    <output aria-label="Selected DVR frame">{seek}</output>
    <MotionLab data={data} frames={data.samples.map(s=>({seconds:s.t}))} onSeek={setSeek}/>
  </main>;
}
createRoot(document.getElementById('root')).render(<App/>);
