import { answer, restrictedQuestion, timedAnswer, wristSide } from './kinescope.mjs';
import { coverage, target } from './angle-review.mjs';

const sec = t => t.toFixed(2) + 's';

// Each view supplies its own browser seekable ranges and optional validated export.
// A is the time origin. Never borrow observations from a neighboring camera.
export function compareAngles(views, question, now) {
  const q = question.trim().toLowerCase();
  const result = text => ({ text, rows: [] });
  if (restrictedQuestion(q) || /say|said|words?|transcri|speech|read lips|same person|identify|recognize|liar|mood/.test(q))
    return result('I can compare visible movements and timing only. I cannot establish identity, intent, emotion or spoken words.');
  const times = [...q.matchAll(/(?:^|\s)(-?\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b/g)];
  if (times.length > 1 || /\d/.test(times.length ? q.replace(times[0][0],'') : q))
    return result('Ask about one time on A, for example “What happened at 4.5s?”');
  const master = views[0];
  const side=wristSide(q);
  const wrist=side ? side+' wrist' : 'wrist';
  const point = times.length ? Number(times[0][1]) : /\b(now|here|current|moment|frame|this time)\b/.test(q) ? now : null;
  const spans = /coverage|available|angles?|cameras?|footage/.test(q);
  const movement = /mouth|lip|wrist|arm|hand|overlap|posture|reach|travel|walk|direction|transition|gesture|mov|happen|summary|stand|sit/.test(q);
  if (point === null && !spans && !movement)
    return result('Try “Which cameras cover 5s?”, “When did a wrist lift?” or “Reach”.');
  if (point !== null && target(point,master.duration,0,master.ranges) === null)
    return result('That time is unavailable on A.');
  const rows = views.map(v => {
    const row = (text,links=[]) => ({id:v.id,text,links});
    if (v.failed) return row('Video unavailable.');
    if (!Number.isFinite(v.offset)) return row('Link this angle first.');
    const span = coverage(master.duration,v.duration,v.offset);
    if (!span) return row('No shared footage.');
    const link = (time,local) => ({time,local});
    if (point !== null) {
      const local = target(point,v.duration,v.offset,v.ranges);
      if (local === null) return row('No seekable footage at this time.');
      const measurement = v.data && timedAnswer(v.data,wrist+' at '+local.toFixed(7)+'s');
      return row(measurement?.text || 'Footage available. No movement metadata.',[link(point,local)]);
    }
    if (spans && !movement) return row(sec(span.start)+' – '+sec(span.end)+' on A. Estimated span only.');
    if (!v.data) return row('No movement metadata attached.');
    const topic = /overlap|together/.test(q) ? 'overlap' : /hand|wrist/.test(q) ? wrist
      : /mouth|lip/.test(q) ? 'mouth' : /reach|travel|walk|direction|transition|posture|sit|stand|arm|gesture/.test(q) ? q : 'summary';
    const response = answer(v.data,topic);
    const windows = topic === 'summary' ? [...v.data.mouth,...v.data.arm].sort((a,b)=>a[0]-b[0]) : response.ranges;
    const links = [];
    for (const [first,last] of windows) {
      for (let i=first; i<=last; i++) {
        const local = v.data.samples[i].t, time = local-v.offset;
        if (target(time,master.duration,0,master.ranges) !== null && target(time,v.duration,v.offset,v.ranges) !== null) {
          if (!links.some(item=>item.local===local)) links.push(link(time,local));
          break;
        }
      }
    }
    return row('Full clip · '+response.text+(windows.length && !links.length ? ' No playable match on A.' : ''),links);
  });
  return { text:point === null ? 'Times use A. Replay links cover shared footage only.' : 'At '+sec(point)+' on A · closest local samples', rows };
}
