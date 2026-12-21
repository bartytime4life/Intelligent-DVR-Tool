import MeasureClip, {QualityReadout} from './MeasureClip.jsx';
import React, { useRef, useState } from 'react';
import { maxBytes, readKinescope } from './kinescope.mjs';
import { compareAngles } from './angle-answers.mjs';
import { target } from './angle-review.mjs';

export function AngleAttachment({ clip, update }) {
  const [notice,setNotice] = useState('');
  const ticket = useRef(0);
  async function attach(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const id = ++ticket.current;
    setNotice('Checking…');
    try {
      if (file.size > maxBytes) throw new Error('Choose an export up to 256 KiB.');
      const data = readKinescope(await file.text(),clip.hash,clip.duration);
      if (id !== ticket.current) return;
      // No secondary speech guesses in the wall or its chat.
      const { samples, mouth, arm, overlap, sides, motion, duration } = data;
      update({ data:{ samples, mouth, arm, overlap, sides, motion, duration } });
      setNotice('');
    } catch (err) {
      if (id === ticket.current) setNotice(err instanceof DOMException ? 'Cannot read file.' : err.message);
    }
  }
  return <div className="ar-attachment">
    {!clip.data && <MeasureClip id={clip.id} player={clip.video} hash={clip.hash} duration={clip.duration}
      onResult={data=>{ticket.current++;setNotice('');update({data});}}/>}
    {clip.data?.generated && <p>Measured locally · {clip.data.generated.usable}/{clip.data.samples.length} samples with landmarks · SHA-256 {clip.hash.slice(0,12)}…</p>}
    {clip.data && <QualityReadout data={clip.data}/>}
    {clip.data ? <button type="button" onClick={()=>update({data:null})}>Clear {clip.id} measurements</button> :
      <label>Optional · {clip.id} movement export
        <input type="file" accept=".json" aria-label={'Attach movement metadata for '+clip.id} onChange={attach}/>
      </label>}
    {notice && <p role="status">{notice}</p>}
  </div>;
}

export default function AngleChat({ player, clips, reference, jump, example }) {
  const [question,setQuestion] = useState('');
  const [history,setHistory] = useState([]);
  const [error,setError] = useState('');
  function views() {
    const a = player.current;
    return [{ id:'A', duration:a.duration, ranges:a.seekable, offset:0, data:reference },
      ...clips.map(c=>({...c, ranges:c.video.current?.seekable || {length:0}}))];
  }
  function ask(q) {
    if (!q.trim()) return;
    const reply = compareAngles(views(),q,player.current.currentTime);
    setHistory(h=>[...h.slice(-4),{q,...reply}]);
    setError('');
    setQuestion('');
  }
  function replay(id,t) {
    const all = views(), v = all.find(x=>x.id===id);
    if (!v || [all[0],v].some(x=>target(t,x.duration,x.offset,x.ranges)===null)) {
      setError('Footage unavailable. Check the clips and ask again.');
      return;
    }
    setError('');
    jump(t);
    player.current.scrollIntoView({block:'nearest'});
  }
  return <div className="ar-chat">
    <div className="ar-actions"><strong>Ask across angles</strong>
      {(example ? ['Coverage','Which angles at 1s?','Which angles at 8s?'] :
        ['Coverage','What happened here?','Wrist lifts','Mouth movement','Reach']).map(q=>
        <button key={q} type="button" onClick={()=>ask(q)}>{q}</button>)}
    </div>
    <p>{example ? 'Generated clips demonstrate coverage only.' : 'Local answers use unsigned measurements. Measure or attach A in Kinescope Intelligence and other angles on their tiles. Alignment is approximate.'}</p>
    <form className="ar-actions" onSubmit={e=>{e.preventDefault();ask(question);}}>
      <input aria-label="Ask across angles" value={question} onChange={e=>setQuestion(e.target.value)}
        maxLength={180} placeholder="Which cameras cover 5s?"/>
      <button type="submit" disabled={!question.trim()}>Ask</button>
    </form>
    {error && <p role="alert">{error}</p>}
    <div role="log" aria-label="Angle answers">
      {[...history].reverse().map(({q,text,rows},i)=><article key={history.length-i}>
        <strong>{q}</strong><p>{text}</p>
        {rows.map(r=><div key={r.id}><b>{r.id}</b> {r.text}
          <div className="ar-actions">{r.links.map(({time,local})=>
            <button key={local} type="button" onClick={()=>replay(r.id,time)}>
              {r.id} {local.toFixed(2)}s → A {time.toFixed(2)}s
            </button>)}</div>
        </div>)}
      </article>)}
    </div>
  </div>;
}
