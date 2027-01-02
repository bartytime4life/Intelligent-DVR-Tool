// Several cameras over one period. Two to four timelines are placed on one shared clock, each by
// its own offset. Every camera is still read on its own: nothing here links a track on one camera
// to a track on another, and no sentence says that anyone on one camera is the one on another.
import { clock } from './context-timeline.mjs';
import { buildChapters, describeRange, length } from './chapters.mjs';
import { startOf } from './printed-clock.mjs';
import { answerQuestion } from './timeline-search.mjs';

export const PERIOD_SCHEMA = 'intelligent-dvr.period.v1';
export const PERIOD_METHOD = 'shared-clock-v1';
export const MIN_CAMERAS = 2, MAX_CAMERAS = 4, MAX_OFFSET_SECONDS = 7 * 86400, MAX_PERIOD_CHAPTERS = 200, MAX_NAME = 80;
const round = n => Math.round(n * 1000) / 1000, finite = Number.isFinite;
const list = names => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** A date and time written in a file name, such as gate_20270101_120000.mp4 or 2027-01-01 12.00.00. Local time; null when there is none. */
export function timeInName(name) {
  const m = typeof name === 'string' && /(?<![0-9])(20[0-9]{2})[-_.]?([01][0-9])[-_.]?([0-3][0-9])[-_ T.]?([0-2][0-9])[-_.:]?([0-5][0-9])[-_.:]?([0-5][0-9])(?![0-9])/.exec(name);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number), t = new Date(y, mo - 1, d, h, mi, s);
  return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && h <= 23 && t.getMonth() === mo - 1 ? t.getTime() : null;
}

const printedStart = record => { const at = startOf(record.printed_clock); return at === null ? null : {at, from:record.printed_clock.jumps.length ? 'the printed clock, as it runs before its first jump' : 'the printed clock'}; };

/**
 * Offsets proposed from start times: a live timeline's own start, the clock printed on a recording's pictures once a
 * person confirmed it, or a date and time in a recording's file name.
 * They are only a proposal. Returns {offsets, basis} with basis null when any camera has no start time; the offsets are then all zero.
 */
export function proposeOffsets(cameras) {
  const starts = cameras.map(c => c.record.live ? {at:Date.parse(c.record.live.started_at), from:'the live start time'} : printedStart(c.record) ?? {at:timeInName(c.file), from:'the time in the file name'});
  if (starts.some(s => !finite(s.at))) return {offsets:cameras.map(() => 0), basis:null};
  const first = Math.min(...starts.map(s => s.at)), offsets = starts.map(s => round((s.at - first) / 1000));
  if (offsets.some(o => o > MAX_OFFSET_SECONDS)) return {offsets:cameras.map(() => 0), basis:null};
  return {offsets, basis:starts.map(s => s.from)};
}

/** Reads an offset typed as seconds or as 1:05, 1:02:03, with an optional sign. Null when it is not one. */
export function readOffset(text) {
  const m = /^\s*([+-])?\s*(?:(?:(\d{1,3}):)?(\d{1,3}):)?(\d{1,6}(?:\.\d{1,3})?)\s*$/.exec(String(text ?? ''));
  if (!m) return null;
  const value = (Number(m[2] || 0) * 3600 + Number(m[3] || 0) * 60 + Number(m[4])) * (m[1] === '-' ? -1 : 1);
  return Math.abs(value) <= MAX_OFFSET_SECONDS ? round(value) : null;
}

/**
 * Runs one piece of work at a time as far as its result goes: when another is started before this one ends, this one's
 * result or error is dropped (null is returned), so files chosen earlier never replace files chosen after them.
 */
export function latestOnly() {
  let turn = 0;
  return async work => {
    const mine = ++turn;
    try { const value = await work(); return mine === turn ? {value} : null; }
    catch (error) { return mine === turn ? {error} : null; }
  };
}

/** What typing in a camera's offset box changes. Text that is not an offset leaves that camera without one, so no period is built from a number no longer shown. */
export const typedOffset = typed => ({typed, offset:readOffset(typed)});

// One camera's record moved onto the shared clock. Time before and after it is marked not measured for that camera.
function place(record, shift, extent) {
  const own = record.time.extent_seconds, move = e => ({...e, start:round(e.start + shift), end:round(e.end + shift),
    ...(e.segments ? {segments:e.segments.map(([a, b]) => [round(a + shift), round(b + shift)])} : {})});
  const outside = record.channels.flatMap(c => [[0, shift, 'before'], [shift + own, extent, 'after']].filter(([a, b]) => b - a > 1e-6).map(([a, b, side]) =>
    ({id:`outside-${c.id}-${side}`, channel:c.id, kind:'not-measured', label:`${c.label}: not measured (${side === 'before' ? 'before this camera’s timeline starts' : 'after this camera’s timeline ends'})`,
      start:round(a), end:round(b), sample:null})));
  return {...record, time:{...record.time, extent_seconds:round(extent)}, entries:[...record.entries.map(move), ...outside].sort((a, b) => a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : 1))};
}

/**
 * cameras: [{name, record, offset}] where record is a context timeline and offset is where that camera's
 * zero falls on the shared clock, in seconds. The earliest camera starts the period at zero.
 * confirmed: the person has checked the offsets. basis: what a proposal came from, per camera, or null.
 */
export function buildPeriod(cameras, {confirmed = false, basis = null} = {}) {
  if (!Array.isArray(cameras) || cameras.length < MIN_CAMERAS || cameras.length > MAX_CAMERAS) throw Error(`Choose ${MIN_CAMERAS} to ${MAX_CAMERAS} timelines for one period.`);
  const names = new Set();
  for (const c of cameras) {
    if (typeof c.name !== 'string' || !c.name.trim() || c.name.length > MAX_NAME) throw Error('Each camera needs a name of up to 80 characters.');
    if (names.has(c.name.trim())) throw Error(`Two cameras are both named “${c.name.trim()}”. Give each its own name.`);
    names.add(c.name.trim());
    if (!finite(c.offset) || Math.abs(c.offset) > MAX_OFFSET_SECONDS) throw Error(`The offset for ${c.name.trim()} must be a number of seconds, at most seven days either way.`);
    if (!c.record?.entries || !finite(c.record.time?.extent_seconds)) throw Error(`${c.name.trim()} has no timeline to place.`);
  }
  const base = Math.min(...cameras.map(c => c.offset));
  const spans = cameras.map(c => ({start:round(c.offset - base), end:round(c.offset - base + c.record.time.extent_seconds)}));
  const extent = Math.max(...spans.map(s => s.end));
  const placed = cameras.map((c, i) => ({name:c.name.trim(), offset_seconds:round(c.offset), start:spans[i].start, end:spans[i].end,
    kind:c.record.source.kind, recording_sha256:c.record.source.sha256, sample_interval_seconds:c.record.time.sample_interval_seconds,
    record:place(c.record, spans[i].start, extent)}));
  const entries = placed.flatMap((c, n) => c.record.entries.map(e => ({...e, id:`camera-${n + 1}:${e.id}`, camera:c.name})))
    .sort((a, b) => a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : 1));
  const both = [Math.max(...spans.map(s => s.start)), Math.min(...spans.map(s => s.end))];
  const summary = [
    ...placed.map(c => `${c.name} covers ${clock(c.start)} to ${clock(c.end)} of the period.`),
    both[1] > both[0] ? `All ${placed.length} cameras cover ${clock(both[0])} to ${clock(both[1])}.` : 'There is no time that all of these cameras cover.',
    confirmed ? 'The offsets between the cameras were set or confirmed by a person.'
      : basis ? `The offsets were proposed from ${list([...new Set(basis)])} and have not been confirmed. Check them before comparing times.` : 'No start times were found, so every camera starts together until offsets are set. Check them before comparing times.',
  ];
  return {
    schema:PERIOD_SCHEMA, method:PERIOD_METHOD, qualification:'HOLD', review_required:true,
    extent_seconds:round(extent), offsets_confirmed:Boolean(confirmed), offsets_basis:confirmed ? null : basis,
    cameras:placed, entries, summary,
    limits:[
      'Each camera is read on its own. A track number belongs to one camera: the same number on two cameras is not the same person or thing, and nothing here says that anyone seen on one camera is the one seen on another.',
      'The cameras are lined up only by the offsets shown. An offset that is wrong by a second moves that camera by a second against the others.',
      ...cameras.filter(c => c.record.printed_clock?.jumps.length).map(c => `The printed clock of ${c.name.trim()} jumps during its recording. One offset can fit only the part before or after a jump, so compare times around it with care.`),
      'Time outside a camera’s own timeline is not measured for that camera. It does not mean nothing happened there.',
      'Made from sampled detections by fixed rules. Every line needs human review, and accuracy on real footage is unmeasured.',
    ],
  };
}

/**
 * Chapters for the period. A chapter lasts while each camera stays in the same state: something in view,
 * nothing found, or not measured. Each line of detail is about one camera only.
 */
export function periodChapters(period, {maxChapters = MAX_PERIOD_CHAPTERS} = {}) {
  let quiet = 10, own, out;
  for (;;) {
    own = period.cameras.map(c => buildChapters(c.record, {quietSeconds:quiet}).chapters);
    const cuts = [...new Set([0, period.extent_seconds, ...own.flatMap(list => list.flatMap(c => [c.start, c.end]))])].filter(t => t >= 0 && t <= period.extent_seconds).sort((a, b) => a - b);
    out = [];
    for (let i = 0; i + 1 < cuts.length; i++) {
      const a = cuts[i], b = cuts[i + 1], mid = (a + b) / 2;
      const here = own.map(list => list.find(c => mid >= c.start && mid < c.end) ?? null), state = here.map(c => c?.kind ?? 'not-measured').join(' ');
      const last = out.at(-1);
      if (last && last.state === state) last.end = b;
      else out.push({start:a, end:b, state});
    }
    if (out.length <= maxChapters || quiet > period.extent_seconds) break;
    quiet *= 2;
  }
  const omitted = Math.max(0, out.length - maxChapters);
  const chapters = out.slice(0, maxChapters).map((c, n) => {
    const kinds = c.state.split(' '), on = kind => period.cameras.filter((_, i) => kinds[i] === kind).map(cam => cam.name);
    const seen = on('activity'), empty = on('quiet'), blind = on('not-measured');
    const title = [seen.length ? `Something in view on ${list(seen)}` : null, empty.length ? `${seen.length ? 'nothing' : 'Nothing'} found on ${list(empty)}` : null,
      blind.length ? `${seen.length || empty.length ? 'not' : 'Not'} measured on ${list(blind)}` : null].filter(Boolean).join('; ');
    // One line for each camera with something in view. It tells only what that camera's own timeline holds inside this
    // chapter's time: a camera's longer stretch of activity can be cut here by another camera, and what it shows later
    // or showed earlier does not belong in this chapter. It names no other camera.
    const lines = period.cameras.flatMap((cam, i) => {
      if (kinds[i] !== 'activity') return [];
      const told = describeRange(cam.record, c.start, c.end, {reach:cam.sample_interval_seconds || 0});
      return [{camera:cam.name, text:`${cam.name}: ${told.title}. ${told.detail}`, refs:told.refs.map(id => `camera-${i + 1}:${id}`)}];
    });
    return {id:`period-chapter-${n + 1}`, start:round(c.start), end:round(c.end), title, in_view:seen, nothing_found:empty, not_measured:blind, lines};
  });
  return {chapters, chapters_omitted:omitted, quiet_seconds:quiet,
    limits:[`A period chapter lasts while every camera stays as it is: something in view, nothing found, or not measured. Within a camera, a chapter continues across up to ${length(quiet)} with nothing found.`,
      'A chapter that names two cameras says only that each had something in view at that time. It does not say they showed the same person or thing.']};
}

/** One fixed-rule answer for each camera, to a question asked on the shared clock. Answers are never combined. */
export function askPeriod(period, text) {
  const answers = period.cameras.map((cam, n) => {
    const reply = answerQuestion(cam.record, text), byId = new Map(cam.record.entries.map(e => [e.id, e]));
    return {camera:cam.name, kind:reply.kind, text:`${cam.name}: ${reply.text}`,
      entries:reply.refs.map(id => byId.get(id)).filter(Boolean).map(e => ({...e, id:`camera-${n + 1}:${e.id}`, camera:cam.name}))};
  });
  return {question:text, answers, entries:answers.flatMap(a => a.entries).sort((a, b) => a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : 1))};
}

/** The period as a file: offsets, each camera's span, the joined entries with their camera, and the chapters. No pictures. */
export function periodExport(period, generatedAt = new Date().toISOString()) {
  const {chapters, chapters_omitted, limits} = periodChapters(period);
  return JSON.stringify({schema:period.schema, method:period.method, generated_at:generatedAt, qualification:'HOLD', review_required:true,
    extent_seconds:period.extent_seconds, offsets_confirmed:period.offsets_confirmed, offsets_basis:period.offsets_basis,
    cameras:period.cameras.map(({record, ...c}) => ({...c, timeline_schema:record.schema, summary:record.summary.map(s => s.text)})),
    summary:period.summary, chapters, chapters_omitted, entries:period.entries, limits:[...period.limits, ...limits]}, null, 2);
}
