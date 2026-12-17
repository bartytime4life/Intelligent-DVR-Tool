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
  const samples = x.samples.map((p, i) => {
    requireValue(p && Number.isFinite(p.t) && Math.abs(p.t - i / 12) < 1e-7 &&
      valid(p.gap, 0, 4) && valid(p.wrist, -15, 15) && valid(p.tilt, -180, 180));
    return { t:i / 12, gap:p.gap, wrist:p.wrist, tilt:p.tilt };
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
  return { samples, motion:readMotion(x.pose,samples.length), duration:d, speech:withheld ? null : speech, withheld, ...intervals };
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
  let start;
  for (let i = 0; i <= samples.length; i++) {
    if (samples[i]?.wrist > 0.12) start ??= i;
    else {
      if (i - start >= 3) arm.push([start,i-1]);
      start = undefined;
    }
  }
  for (const [a,b] of mouth) for (const [c,d] of arm) {
    if (a <= d && c <= b) overlap.push([Math.max(a,c),Math.min(b,d)]);
  }
  return { mouth, arm, overlap };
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

export function answer(data, question, second) {
  const {samples, mouth, arm, overlap} = data;
  const q = question.toLowerCase();
  const say = (text,ranges=[]) => ({ text, ranges });
  if (/intend|intent|danger|guilt|honest|lying|emotion|angry|identity|who |feel|threat|suspicious/.test(q))
    return say('I can describe visible movements only. These measurements cannot establish identity, emotion, intent or honesty.');
  if (/say|said|words?|transcript|speech|read lips/.test(q))
    return say(data.withheld ? 'Speech withheld. '+data.withheld : data.speech ? 'A whole-clip speech guess is available under Review speech. It has no word timestamps.' :
      'No speech candidate is attached. Mouth movement alone does not establish words.');
  const movement=motionAnswer(data.motion,q);
  if (movement) return movement;
  if (/coverage|quality|missing/.test(q))
    return say('Usable samples out of '+samples.length+' • mouth '+samples.filter(x=>x.gap!==null).length+
      ', wrist '+samples.filter(x=>x.wrist!==null).length+', head tilt '+samples.filter(x=>x.tilt!==null).length+'. Coverage does not measure accuracy.');
  if (/here|sample|frame|now/.test(q)) {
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
    'A wrist stayed above its shoulder for at least three samples in each interval.' : 'No sustained wrist lift measured. Check coverage.',arm);
  if (/mouth|lip/.test(q)) return say(mouth.length ?
    'The distance between the lips changed in these windows. This can occur without speech.' : 'No mouth movement window measured. Check coverage.',mouth);
  if (/summary|happen|review/.test(q)) return say(mouth.length+' mouth movement windows, '+arm.length+
    ' sustained wrist lifts and '+overlap.length+' overlaps. Select a topic for timing.');
  return say('Try “When did a hand rise?”, “Overlap”, “What did they say?” or “This sample”.');
}
