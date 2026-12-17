// Pairs in image space: shoulders, elbows, wrists, hips, knees, ankles.
// Distances use source pixels so that non-square recordings preserve angles.
export const bones = [[0,1],[0,2],[2,4],[1,3],[3,5],[0,6],[1,7],[6,7],[6,8],[8,10],[7,9],[9,11]];
const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);
const middle = (a,b) => [(a[0]+b[0])/2,(a[1]+b[1])/2];

function angle(a,b,c,minimum) {
  if (!a || !b || !c) return null;
  const x = distance(a,b), y = distance(b,c);
  if (Math.min(x,y) < minimum) return null;
  const cosine = (x*x+y*y-distance(a,c)**2)/(2*x*y);
  return Math.acos(Math.max(-1,Math.min(1,cosine)))*180/Math.PI;
}

function measure(j) {
  const out = { joints:j, posture:null, reach:null, hip:null, step:0 };
  if (!j[0] || !j[1] || !j[6] || !j[7]) return out;
  const shoulders=middle(j[0],j[1]), hip=middle(j[6],j[7]);
  const scale=distance(shoulders,hip);
  if (scale<30 || hip[1]-shoulders[1]<0.7*scale) return out;
  out.scale=scale;
  out.hip=hip;
  const sides=[0,1];
  const reaches=sides.map(i=>{
    const elbow=angle(j[i],j[i+2],j[i+4],scale*.15);
    if (elbow===null) return null;
    const wrist=j[i+4], shoulder=j[i];
    return elbow>=150 && distance(shoulder,wrist)>=.85*scale &&
      (Math.abs(wrist[0]-shoulder[0])>=.6*scale || shoulder[1]-wrist[1]>=.6*scale);
  });
  out.reach=reaches.includes(true) ? true : reaches.includes(null) ? null : false;
  const knees=sides.map(i=>angle(j[i+6],j[i+8],j[i+10],scale*.25));
  if (knees.includes(null)) return out;
  out.legs=true;
  if (sides.every(i=>knees[i]>=155 && j[i+10][1]-j[i+6][1]>=scale*.95))
    out.posture='standing';
  else if (sides.every(i=>knees[i]>=65 && knees[i]<=125 &&
    Math.abs(j[i+8][1]-j[i+6][1])<=scale*.35 && j[i+10][1]-j[i+8][1]>=scale*.35))
    out.posture='seated';
  const separation=(j[10][0]-j[11][0])/scale;
  if (Math.abs(separation)>=.18) out.step=Math.sign(separation);
  return out;
}

function stable(rows, key, minimum) {
  const runs=[];
  for (let i=0;i<rows.length;) {
    const label=rows[i][key], first=i++;
    while (i<rows.length && rows[i][key]===label) i++;
    if (label && i-first>=minimum) runs.push({label,range:[first,i-1]});
  }
  return runs;
}

function transitions(rows, poses) {
  const changes=[];
  for(let i=1;i<poses.length;i++) {
    const prev=poses[i-1], next=poses[i], a=prev.range[1], b=next.range[0];
    if (prev.label===next.label || b-a>24 || !rows.slice(a,b+1).every(r=>r.legs)) continue;
    const span=rows.slice(a,b+1);
    if (span.some((r,i)=>Math.abs(r.scale/rows[a].scale-1)>.2 ||
        (i>0 && distance(r.hip,span[i-1].hip)>.4*r.scale))) continue;
    const delta=(rows[b].hip[1]-rows[a].hip[1])/rows[a].scale;
    const rising=next.label==='standing';
    if ((rising?-delta:delta)>=.25) changes.push({label:rising?'rise':'lower',range:[a,b]});
  }
  return changes;
}

// Look for two ankle-order reversals and net horizontal travel. Do not
// bridge missing joints, abrupt jumps, large scale changes or sitting.
function travel(rows) {
  const runs=[];
  let start=0;
  function finish(a,b) {
    // Trim still lead-in and tail so that seeking does not jump to an
    // unrelated pose at the beginning of a continuous track.
    while (b-a>=11 && Math.abs(rows[a+1].hip[0]-rows[a].hip[0])<.01*rows[a].scale) a++;
    while (b-a>=11 && Math.abs(rows[b].hip[0]-rows[b-1].hip[0])<.01*rows[b].scale) b--;
    if (b-a<11) return;
    const dx=(rows[b].hip[0]-rows[a].hip[0])/rows[a].scale;
    if (Math.abs(dx)<.75) return;
    let sign=0, switches=0;
    for(let i=a+1;i<=b;i++) {
      const step=rows[i].step;
      if (!step || step!==rows[i-1].step) continue;
      if (sign && step!==sign) switches++;
      sign=step;
    }
    if (switches>=2) runs.push({label:dx>0?'screen right':'screen left',range:[a,b]});
  }
  for (let i=0;i<=rows.length;i++) {
    const r=rows[i];
    const usable=r?.legs && r.posture!=='seated';
    if (!usable || (i>start && (distance(r.hip,rows[i-1].hip)>.4*r.scale ||
      Math.abs(r.scale/rows[start].scale-1)>.2))) {
      finish(start,i-1);
      start=usable?i:i+1;
    }
  }
  return runs;
}

export function readMotion(pose,count) {
  if (pose===undefined) return null;
  function check(ok) { if(!ok) throw new Error('Invalid body movement measurements.'); }
  check(pose?.schema==='kinescope.pose.v1' && typeof pose.fixedCamera==='boolean');
  const {width,height,points,fixedCamera}=pose;
  check([width,height].every(v=>Number.isInteger(v)&&v>=64&&v<=16384));
  check(Array.isArray(points)&&points.length===count);
  const rows=points.map(j=>{
    check(Array.isArray(j)&&j.length===12);
    for(const p of j) check(p===null || (Array.isArray(p)&&p.length===2 &&
      p.every((v,i)=>Number.isInteger(v)&&v>=0&&v<(i?height:width))));
    return measure(j);
  });
  const poses=stable(rows,'posture',5);
  return {width,height,rows,fixedCamera,poses,changes:fixedCamera?transitions(rows,poses):[],
    reach:stable(rows,'reach',4),travel:fixedCamera?travel(rows):[]};
}

export function motionAnswer(m,q) {
  if (!/posture|stand|stood|sit\b|sitting|sat\b|seat|reach|extend|walk|direction|travel|transition|rise|lower|skeleton|pose\b/.test(q)) return null;
  const say=(text,runs=[])=>({text,ranges:runs.map(r=>r.range)});
  if (!m) return say('No body samples attached. Enable body joints in the companion and export again.');
  if (/reach|extend/.test(q)) return m.reach.length ?
    say('An arm appears extended outward or upward. Contact with an object is unknown.',m.reach):
    say('No sustained extension measured. Usable arm samples: '+m.rows.filter(r=>r.reach!==null).length+'/'+m.rows.length+'.');
  const moving=/walk|direction|travel/.test(q), changing=/transition|rise|lower|stood up|sat down|stand up|sit down/.test(q);
  if ((moving||changing)&&!m.fixedCamera) return say('Camera stability unconfirmed. Direction and posture changes are withheld.');
  let runs=moving?m.travel:changing?m.changes:m.poses;
  if (!moving&&!changing && /seat|\bsit|sat|stand|stood/.test(q)) {
    const label=/seat|sit|sat/.test(q)?'seated':'standing';
    runs=runs.filter(r=>r.label===label);
  }
  if (!runs.length) return say('No qualifying interval. Usable leg samples: '+m.rows.filter(r=>r.legs).length+'/'+m.rows.length+'. Missing or ambiguous poses are inconclusive.');
  const names=runs.map(r=>r.label+(moving||changing?'':'-like'));
  return say((moving?'Alternating ankles and hip displacement toward ':changing?'Possible posture changes: ':'Pose estimates: ')+
    names.join(' → ')+'. '+(moving?'Image direction only. Walking is unconfirmed.':'A single view can be misleading.'),runs);
}
