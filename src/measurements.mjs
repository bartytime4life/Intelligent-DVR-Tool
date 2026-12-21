import { readKinescope } from './kinescope.mjs';

export const modelName = 'MediaPipe Holistic 0.5.1675471629';
const joints = [11,12,13,14,15,16,23,24,25,26,27,28];

export function sampleCount(duration) {
  if (!Number.isFinite(duration) || duration <= .001 || duration > 12.01) return 0;
  return Math.ceil((duration - .001) * 12 - 1e-10);
}

// Follow the companion's pixel-space thresholds. Missing landmarks stay unknown.
export function measure(result, width, height, index) {
  function point(p) {
    return p && (p.visibility ?? 1) > .65 && p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1
      ? [p.x * width,p.y * height] : null;
  }
  const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);
  const body = joints.map(i=>point(result.poseLandmarks?.[i]));
  const face = result.faceLandmarks?.map(point);
  const sample = { t:index/12, gap:null, tilt:null, wrist:null, left:null, right:null };
  if ([61,291,13,14,78,308,33,263,82,87,312,317].every(i=>face?.[i])) {
    const mouth = distance(face[61],face[291]), eyes = distance(face[33],face[263]);
    const gap = distance(face[13],face[14])/mouth;
    if (mouth >= 32 && eyes > 40 && mouth/eyes > .23 && mouth/eyes < 1.3 && gap <= 4) {
      sample.gap = gap;
      sample.tilt = Math.atan2(face[263][1]-face[33][1],face[263][0]-face[33][0])*180/Math.PI;
    }
  }
  const span = body[0] && body[1] && distance(body[0],body[1]);
  if (span > 50) for (const side of [0,1]) {
    if (!body[side+2] || !body[side+4]) continue;
    const wrist = (body[side][1]-body[side+4][1])/span;
    if (Math.abs(wrist)<=15) {
      sample[side?'right':'left'] = wrist;
      sample.wrist = Math.max(sample.wrist ?? -Infinity,wrist);
    }
  }
  return { sample, points:body.map(p=>p && p.map((v,i)=>Math.min(Math.round(v),(i?height:width)-1))) };
}

export function finishMeasurements({hash,duration,width,height,rows}) {
  // Reject isolated estimates separately per channel. A visible mouth cannot
  // validate a stray skeleton, or vice versa. Never bridge a missing sample.
  function sustained(usable) {
    const keep = Array(rows.length).fill(false);
    for (let i=2;i<rows.length;i++) {
      if (usable(rows[i-2]) && usable(rows[i-1]) && usable(rows[i])) keep.fill(true,i-2,i+1);
    }
    return keep;
  }
  const face = sustained(r=>r.sample.gap!==null);
  const body = sustained(r=>r.points[0] && r.points[1] &&
    Math.hypot(r.points[0][0]-r.points[1][0],r.points[0][1]-r.points[1][1])>50);
  const packet = {
    schema:'kinescope.review.v2', source:'local single clip', source_sha256:hash,
    reviewRequired:true, model:modelName, durationSeconds:duration, visualSpeechGuess:null,
    samples:rows.map(({sample},i)=>({
      t:sample.t, gap:face[i]?sample.gap:null, tilt:face[i]?sample.tilt:null,
      wrist:body[i]?sample.wrist:null,
      left:body[i]?sample.left:null, right:body[i]?sample.right:null
    })),
    pose:{schema:'kinescope.pose.v1', fixedCamera:false, width,height,points:rows.map((r,i)=>body[i]?r.points:Array(12).fill(null))}
  };
  const data = readKinescope(JSON.stringify(packet),hash,duration);
  const usable = rows.filter((_,i)=>face[i] || body[i]).length;
  if (!usable) throw new Error('No usable landmarks across three consecutive samples. Try a clearer view of one person.');
  return {...data,generated:{model:modelName,hash,usable}};
}
