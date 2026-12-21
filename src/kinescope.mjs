import {readMotion, motionAnswer} from './kinescope-motion.mjs';
// Kinescope is an unsigned, optional review aid. Never merge its text into Events.
export const maxBytes = 256 * 1024;
function requireValue(ok, reason = 'Invalid Kinescope measurements.') {
  if (!ok) throw new Error(reason);
}
const valid = (x, min, max) => x === null || (Number.isFinite(x) && x >= min && x <= max);

export function readKinescope(raw, hash, duration) {
  requireValue(typeof raw === 'string' && raw.length <= maxBytes, 'Attachment too large.');
  let x;
  try { x = JSON.parse(raw); } catch { throw new Error('Choose a JSON export.'); }
  requireValue(x?.schema === 'kinescope.review.v2' && x.source === 'local single clip' &&
    x.reviewRequired === true && x.model === 'MediaPipe Holistic 0.5.1675471629',
    'Choose a real Kinescope 2 metadata export. Demo files and lab receipts cannot be attached.');
  requireValue(typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash) && x.source_sha256 === hash,
    'The recording fingerprint differs. Open metadata for this exact recording.');
  const d = x.durationSeconds;
  requireValue(Number.isFinite(duration) && duration > 0 && Number.isFinite(d) && d > 0 &&
    d <= 12.01 && Math.abs(duration - d) <= 0.05, 'The recording duration could not be matched.');
  requireValue(Array.isArray(x.samples) && x.samples.length > 0 && x.samples.length <= 145 &&
    x.samples.length === Math.ceil((d - 0.001) * 12 - 1e-10));
  const sided = x.samples.some(p=>p && (Object.hasOwn(p,"left") || Object.hasOwn(p,"right")));
  const samples = x.samples.map((p, i) => {
    requireValue(p && Number.isFinite(p.t) && Math.abs(p.t - i / 12) < 1e-7 &&
      valid(p.gap, 0, 4) && valid(p.wrist, -15, 15) && valid(p.tilt, -180, 180));
    if (sided) requireValue(valid(p.left,-15,15) && valid(p.right,-15,15) &&
      p.wrist === (p.left===null?p.right:p.right===null?p.left:Math.max(p.left,p.right)));
    return { t:i / 12, gap:p.gap, wrist:p.wrist, tilt:p.tilt,
      ...(sided ? {left:p.left,right:p.right} : {}) };
  });
  const speech = x.visualSpeechGuess;
  requireValue(speech === null || (typeof speech === 'string' && speech.trim() &&
    speech.length <= 600 && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(speech)),
    'Invalid speech field.');
  // Recompute movement windows. Ignore imported counts, summaries and practice phrase labels.
  const intervals = windows(samples);
  let withheld = null;
  if (speech) {
    if (samples.filter(p => p.gap !== null).length < 0.9 * samples.length)
      withheld = 'Fewer than 90% of mouth samples are usable.';
    else if (!intervals.mouth.length)
      withheld = 'No qualifying mouth movement window.';
    else if (x.speechTiming !== 'continuous-pts-v1' || d < 1)
      withheld = 'Source timing check missing. Regenerate the speech candidate and metadata.';
  }
  return { sourceHash:hash, model:x.model, samples, motion:readMotion(x.pose,samples.length), duration:d, speech:withheld ? null : speech, withheld, ...intervals };
}

export function windows(samples) {
  const mouth = [], arm = [], overlap = [];
  for (let i = 0; i + 4 < samples.length; i++) {
    const gaps = samples.slice(i, i+5).map(p => p.gap);
    if (gaps.includes(null) || Math.max(...gaps) - Math.min(...gaps) < 0.09) continue;
    const last = mouth.at(-1);
    if (last && last[1] >= i) last[1] = i+4;
    else mouth.push([i,i+4]);
  }
  function lifts(key) {
    const runs=[];
    let start;
    for (let i=0;i<=samples.length;i++) {
      if (samples[i]?.[key] > .12) start ??= i;
      else {
        if (i-start>=3) runs.push([start,i-1]);
        start=undefined;
      }
    }
    return runs;
  }
  const sides=samples[0]?.left!==undefined ? {left:lifts('left'),right:lifts('right')} : null;
  if (sides) {
    for (const [a,b] of [...sides.left,...sides.right].sort((a,b)=>a[0]-b[0])) {
      const last=arm.at(-1);
      if (last && last[1]>=a) last[1]=Math.max(last[1],b);
      else arm.push([a,b]);
    }
  } else arm.push(...lifts('wrist'));
  for (const [a,b] of mouth) for (const [c,d] of arm) {
    if (a <= d && c <= b) overlap.push([Math.max(a,c),Math.min(b,d)]);
  }
  return { mouth, arm, overlap, sides };
}

export function nearest(frames, time) {
  if (!frames.length || !Number.isFinite(time)) return null;
  let i = 0;
  for (let j = 1; j < frames.length; j++) {
    if (Math.abs(frames[j].seconds-time) < Math.abs(frames[i].seconds-time)) i = j;
  }
  const f = frames[i], offset = Math.abs(f.seconds-time);
  // The host player seeks by frame.seconds. Withhold links if recorded PTS disagrees.
  if (!Number.isFinite(offset) || offset > 0.25 ||
      ('source_seconds' in f && (!Number.isFinite(f.source_seconds) ||
       Math.abs(f.source_seconds-f.seconds) > 0.05 || Math.abs(f.source_seconds-time)>0.25))) return null;
  return { index:i, seconds:f.seconds, offset };
}

export function restrictedQuestion(question) {
  return /intend|intent|danger|guilt|honest|lying|emotion|angry|identity|who\b|feel|threat|suspicious/i.test(question);
}

export function wristSide(q) {
  return q.match(/\b(left|right)\s+(?:hand|wrist)\b/i)?.[1].toLowerCase();
}

export function answer(data, question, second) {
  const {samples, mouth, arm, overlap} = data;
  const q = question.toLowerCase();
  const say = (text,ranges=[]) => ({ text, ranges });
  if (restrictedQuestion(q))
    return say('I can describe visible movements only. These measurements cannot establish identity, emotion, intent or honesty.');
  if (/say|said|words?|transcript|speech|read lips/.test(q))
    return say(data.withheld ? 'Speech withheld. '+data.withheld : data.speech ? 'A whole-clip speech guess is available under Review speech. It has no word timestamps.' :
      'No speech candidate is attached. Mouth movement alone does not establish words.');
  const side=wristSide(q);
  if (side && !/both|overlap|together/.test(q)) {
    const runs=data.sides?.[side];
    if (!runs) return say('No independent wrist measurements attached.');
    return say(runs.length ? 'Sustained '+side+' wrist lifts in the marked intervals.' :
      'No sustained '+side+' lift measured. Check coverage.', runs);
  }
  const movement=motionAnswer(data.motion,q);
  if (movement) return movement;
  if (/coverage|quality|missing/.test(q))
    return say('Usable samples out of '+samples.length+' • mouth '+samples.filter(x=>x.gap!==null).length+
      ', wrist '+samples.filter(x=>x.wrist!==null).length+', head tilt '+samples.filter(x=>x.tilt!==null).length+'. Coverage does not measure accuracy.');
  if (/\b(here|sample|frame|now)\b/.test(q)) {
    const p=samples.reduce((a,b)=>Math.abs(a.t-second)<=Math.abs(b.t-second)?a:b);
    if (!Number.isFinite(second) || Math.abs(p.t-second)>0.09) return say('No nearby measurement.');
    return say('At '+p.t.toFixed(2)+'s • mouth gap '+(p.gap===null?'unknown':Math.round(100*p.gap)+'% of mouth width')+
      ', wrist '+(p.wrist===null?'unknown':p.wrist>0.12?'above shoulder':'no clear lift')+
      ', head tilt '+(p.tilt===null?'unknown':p.tilt.toFixed(1)+'°')+'.');
  }
  if (/overlap|together|same time|while/.test(q)) return say(overlap.length ?
    'Mouth movement and a raised wrist overlap in the marked intervals. Timing alone does not establish meaning.' :
    'No measured overlap. Missing samples may hide movement.',overlap);
  if (/wrist|arm|hand|gesture|body/.test(q)) return say(arm.length ?
    'Raised wrist activity over at least three samples. Intervals can include either side.' : 'No sustained wrist lift measured. Check coverage.',arm);
  if (/mouth|lip/.test(q)) return say(mouth.length ?
    'The distance between the lips changed in these windows. This can occur without speech.' : 'No mouth movement window measured. Check coverage.',mouth);
  if (/summary|happen|review/.test(q)) return say(mouth.length+' mouth movement windows, '+arm.length+
    ' sustained wrist lifts and '+overlap.length+' overlaps. Select a topic for timing.');
  return say('Try “When did a hand rise?”, “Overlap”, “What did they say?” or “This sample”.');
}

// Follow-ups are explicit user actions. Model output never invokes seek.
export function followReview(history, question, frames) {
  const command=question.trim().toLowerCase().replace(/[.!?]+$/,'');
  if (!['show me','show first','next','previous'].includes(command)) return null;
  const last=history.at(-1);
  if (!last?.ranges.length) return {text:'Choose a movement with timed results first.',ranges:[]};
  const delta=command==='previous'?-1:1;
  let cursor=command.startsWith('show') ? 0 : (last.cursor??(delta===1?-1:last.ranges.length))+delta;
  for (;cursor>=0 && cursor<last.ranges.length; cursor+=delta) {
    const time=last.ranges[cursor][0]/12;
    const link=nearest(frames,time);
    if (link) return {
      text:'Interval '+(cursor+1)+' of '+last.ranges.length+' starts at '+time.toFixed(2)+
        's. Selected DVR sample '+link.seconds.toFixed(2)+'s (Δ '+link.offset.toFixed(2)+'s).',
      ranges:last.ranges,cursor,seekIndex:link.index
    };
  }
  return {...last,text:'No further aligned DVR samples in that direction.',seekIndex:undefined};
}

export function sceneAnswer(scene, second) {
  if (!scene || !Number.isFinite(second)) return {text:'No DVR detections available for this sample.',ranges:[]};
  const counts=scene.counts.slice(0,8).map(([name,n])=>n+' × '+name).join(', ');
  const more=scene.counts.length>8?' and '+(scene.counts.length-8)+' more classes':'';
  return {text:'DVR sample '+second.toFixed(2)+'s · '+(scene.sharpened?'Sharpened':'Original')+
    ' · score ≥ '+scene.threshold.toFixed(2)+' · '+(counts?counts+more:'No displayed detections')+
    '. Counts describe this frame only.',ranges:[]};
}

// Resolve single clip-relative timestamps locally. Never give guessed words
// a timestamp, even when the user includes a time in a speech question.
export function timedAnswer(data, question) {
  if (restrictedQuestion(question) || /say|said|words?|transcript|speech|read lips/i.test(question)) return null;
  const match=question.match(/(?:^|\s)(-?\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b/i);
  if (!match) return null;
  const t=Number(match[1]);
  if (t<0 || t>=data.duration) return {text:'That time is outside this recording.',ranges:[]};
  const i=Math.min(data.samples.length-1,Math.round(t*12));
  const sample=data.samples[i];
  if (!sample || Math.abs(sample.t-t)>.09) return {text:'No nearby measurement.',ranges:[]};
  const side=wristSide(question);
  if (side) {
    const value=sample[side];
    const state=value==null?'unknown':value>.12?'above shoulder':'no clear lift';
    return {text:'At '+sample.t.toFixed(2)+'s · '+side+' wrist '+state+'.',ranges:[[i,i]]};
  }
  const result=answer(data,'This sample',sample.t);
  const row=data.motion?.rows[i];
  if (row?.posture) result.text+=' '+row.posture+'-like geometry.';
  if (row?.reach) result.text+=' An arm appears extended in this sample.';
  return {...result,ranges:[[i,i]]};
}
