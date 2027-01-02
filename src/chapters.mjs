import { clock } from './context-timeline.mjs';

// Chapters and key moments of one context timeline. Fixed rules over entries the
// timeline already lists; no model runs and nothing is inferred. Every chapter and
// key moment names the entries it rests on. Speech guesses never reach a timeline,
// so they cannot reach this either. Stills are made separately and are not part of
// this record.
export const REPORT_SCHEMA = 'intelligent-dvr.recording-report.v1';
export const CHAPTER_METHOD = 'fixed-rules-chapters-v1';
export const QUIET_SECONDS = 10; // Shorter stretches with nothing found stay inside a chapter.
export const MAX_CHAPTERS = 200;
export const MAX_MOMENTS = 40;

const round = n => Math.round(n * 1e6) / 1e6;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const list = words => words.length < 3 ? words.join(' and ') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
const times = n => n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`;
const quote = label => `“${label}”`;
export function length(seconds) {
  const s = Math.round(seconds);
  return s < 60 ? plural(s, 'second') : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min`;
}

const pieces = e => e.segments || [[e.start, e.end]];
const seen = e => e.channel === 'objects' && (e.kind === 'track' || e.kind === 'sighting');
// Kinds that are worth a line in a chapter, in the order they are told.
const told = [
  ['rule', n => `a rule was met ${times(n)}`],
  ['enter', n => `${plural(n, 'entry')} into an area`.replace('entrys', 'entries')],
  ['return', n => `${plural(n, 'return')} to an area`],
  ['near', n => `people near each other ${times(n)}`],
  ['object-stays', n => `${plural(n, 'object')} left on its own after arriving beside a person`.replace('objects left on its own', 'objects left on their own')],
  ['object-leaves', n => `${plural(n, 'object')} gone from its place after being beside a person`.replace('objects gone from its', 'objects gone from their')],
  ['vehicle-stop', n => `a vehicle stopped and moved again ${times(n)}`],
  ['break', n => `a track number starts again ${times(n)}`],
];

// Most boxes of one class in view at the same time, and when that first happens.
function peak(tracks, from, to, reach = 0) {
  const edges = [];
  for (const e of tracks) for (const [a, b] of pieces(e)) if ((b >= from || b + reach > from + 1e-6) && a <= to) edges.push([Math.max(a, from), 1, e], [Math.max(from, Math.min(b, to)), -1, e]);
  edges.sort((x, y) => x[0] - y[0] || y[1] - x[1]); // A box that starts as another ends counts as together.
  let now = 0, most = 0, at = from, entry = null;
  for (const [t, step, e] of edges) { now += step; if (now > most) { most = now; at = t; entry = e; } }
  return {most, at, entry};
}

// Kinds, besides what is in view, that a chapter tells.
const events = ['enter', 'return', 'near', 'visit', 'exit', 'object-stays', 'object-leaves', 'vehicle-stop'];
/**
 * What one stretch of a timeline holds, told the way an activity chapter tells it: only entries inside start to end count.
 * reach: how long a sample stands for after its own time. Zero for a chapter, whose end already allows for it; the time
 * between samples when the stretch is cut somewhere else, so something last sampled just before the cut is still told.
 */
export function describeRange(record, start, end, {reach = 0} = {}) {
  const extent = record.time.extent_seconds, entries = record.entries, things = entries.filter(seen), c = {start, end};
  const overlaps = e => pieces(e).some(([a, b]) => (b >= c.start - 1e-6 || b + reach > c.start + 1e-6) && a <= c.end + 1e-6 && (a < c.end - 1e-6 || c.end >= extent - 1e-6 || a === b && a <= c.end));
  const inside = entries.filter(e => !['measured', 'not-measured'].includes(e.kind) && (e.channel === 'objects' || e.channel === 'rules' || events.includes(e.kind)) &&
    e.start >= c.start - 1e-6 && e.start <= c.end + 1e-6 && (seen(e) ? overlaps(e) : true));
  const here = things.filter(overlaps), refs = [...new Set([...here, ...inside].map(e => e.id))];
  const classes = [...new Set(here.map(e => e.class))];
  const counts = classes.map(label => ({label, ...peak(here.filter(e => e.class === label), c.start, c.end, reach), tracks:here.filter(e => e.class === label).length}));
  const extra = told.flatMap(([kind, text]) => { const n = inside.filter(e => e.kind === kind).length; return n ? [text(n)] : []; });
  const first = here.toSorted((a, b) => a.start - b.start)[0];
  return {title:`${list(classes.map(quote))} in view`,
    detail:`${list(counts.map(k => `${quote(k.label)}: ${plural(k.tracks, record.analysis.tracker ? 'track' : 'sighting')}, at most ${k.most} at once`))}.` + (extra.length ? ` Also: ${list(extra)}.` : ''),
    refs, sample:first?.start >= c.start - 1e-6 ? first.sample : null, classes:counts.map(({label, most, tracks}) => ({label, most_at_once:most, tracks}))};
}

/** record: a context timeline from buildContext. Returns chapters and key moments over it. */
export function buildChapters(record, {quietSeconds = QUIET_SECONDS, maxChapters = MAX_CHAPTERS, maxMoments = MAX_MOMENTS} = {}) {
  const extent = record.time.extent_seconds, interval = record.time.sample_interval_seconds || 0;
  const entries = record.entries, things = entries.filter(seen);
  const blind = entries.filter(e => e.channel === 'objects' && e.kind === 'not-measured').sort((a, b) => a.start - b.start);
  const looked = entries.filter(e => e.channel === 'objects' && e.kind === 'measured').sort((a, b) => a.start - b.start);
  const hidden = t => blind.some(g => t >= g.start - 1e-6 && t < g.end - 1e-6);

  // Where anything was in view. Each sample stands for the time until the next one, but never for time that was not measured.
  const busy = [];
  for (const e of things) for (const [a, b] of pieces(e)) {
    const stop = blind.find(g => g.start >= b - 1e-6 && g.start < b + interval);
    busy.push([a, Math.min(extent, stop ? stop.start : b + interval)]);
  }
  busy.sort((x, y) => x[0] - y[0]);

  let quiet = Math.max(quietSeconds, interval * 3), chapters;
  for (;;) {
    // Join stretches that a short quiet time separates, but never across time that was not measured.
    const active = [];
    for (const [a, b] of busy) {
      const last = active.at(-1);
      if (last && a - last[1] < quiet && !blind.some(g => g.start < a && g.end > last[1])) last[1] = Math.max(last[1], b); else active.push([a, b]);
    }
    const cuts = [...blind.map(g => ({kind:'not-measured', start:g.start, end:g.end, gap:g})), ...active.map(([a, b]) => ({kind:'activity', start:a, end:b}))]
      .sort((x, y) => x.start - y.start);
    chapters = []; let at = 0;
    const rest = to => { if (to - at > 1e-6) chapters.push({kind:'quiet', start:at, end:to}); };
    for (const c of cuts) { rest(c.start); if (c.end > Math.max(at, c.start) + 1e-9 || c.kind === 'activity') chapters.push({...c, start:Math.max(at, c.start)}); at = Math.max(at, c.end); }
    rest(extent);
    // A sliver of quiet beside activity is part of it, not a chapter.
    chapters = chapters.filter((c, i) => {
      if (c.kind !== 'quiet' || c.end - c.start >= Math.max(interval, 1e-6)) return true;
      const before = chapters[i - 1], after = chapters[i + 1];
      if (before?.kind === 'activity') before.end = c.end; else if (after?.kind === 'activity') after.start = c.start; else return true;
      return false;
    });
    if (chapters.length <= maxChapters || quiet > extent) break;
    quiet *= 2;
  }

  const reasonOf = g => g.label.match(/\(([^)]*)\)\s*$/)?.[1] ?? null;
  chapters = chapters.map((c, n) => {
    const id = `chapter-${n + 1}`, base = {id, kind:c.kind, start:round(c.start), end:round(c.end)};
    if (c.kind === 'not-measured') { const reason = reasonOf(c.gap); return {...base, title:`Not measured${reason ? ` (${reason})` : ''}`, detail:'Nothing is known about this time. It does not mean nothing happened.', refs:[c.gap.id], sample:c.gap.sample}; }
    if (c.kind === 'quiet') {
      const cover = looked.find(e => e.start <= c.start + 1e-6 && e.end >= c.end - 1e-6) ?? looked.find(e => e.end > c.start && e.start < c.end);
      return {...base, title:'Nothing found', detail:`Checked for ${length(c.end - c.start)}; no person or object was found in the sampled pictures.`, refs:cover ? [cover.id] : [], sample:cover && c.start === cover.start ? cover.sample : null};
    }
    return {...base, ...describeRange(record, c.start, c.end)};
  });
  const chapterAt = t => (chapters.find(c => t >= c.start - 1e-6 && t < c.end - 1e-6) ?? chapters.findLast(c => t >= c.start - 1e-6))?.id ?? null;

  // Key moments, most useful kind first. The list is cut from the end of this order when it is full.
  const moments = [];
  const put = (kind, entry, title, seconds = entry.start, refs = [entry.id]) => moments.push({kind, seconds:round(seconds), sample:seconds === entry.start ? entry.sample ?? null : null, title, refs});
  for (const e of entries.filter(e => e.kind === 'rule')) put('rule', e, `Rule ${quote(e.label)} met`);
  const tracks = things.filter(e => e.kind === 'track'), top = peak(tracks, 0, extent);
  if (top.most >= 2) {
    const together = tracks.filter(e => pieces(e).some(([a, b]) => a <= top.at + 1e-6 && b >= top.at - 1e-6));
    put('most', top.entry, `Most in view at once: ${list(together.map(e => e.label))}`, top.at, together.map(e => e.id));
  }
  for (const e of entries.filter(e => ['object-stays', 'object-leaves', 'vehicle-stop', 'picture-moved', 'picture-changed', 'picture-dark', 'picture-covered'].includes(e.kind))) put(e.kind.startsWith('picture') ? 'picture' : 'object', e, e.label[0].toUpperCase() + e.label.slice(1));
  for (const e of entries.filter(e => e.channel === 'sounds' && e.kind.startsWith('sound-') || e.kind === 'loud')) put('sound', e, e.kind === 'loud' ? 'Sudden loud sound' : `Heard: ${e.label.toLowerCase()}`);
  for (const e of entries.filter(e => ['enter', 'return', 'near'].includes(e.kind))) put('pattern', e, e.label[0].toUpperCase() + e.label.slice(1));
  for (const c of chapters.filter(c => c.kind === 'activity')) {
    const first = things.filter(e => c.refs.includes(e.id) && e.start >= c.start - 1e-6).sort((a, b) => a.start - b.start);
    const same = first.filter(e => e.start - first[0].start < 1e-6);
    if (same.length) put('arrival', same[0], c.start <= interval + 1e-6 && !hidden(0) ? `In view at the start: ${list(same.map(e => e.label))}` : `Comes into view: ${list(same.map(e => e.label))}`, same[0].start, same.map(e => e.id));
  }
  for (const g of blind) if (g.start > 1e-6) put('gap', g, `Measurement stops here${reasonOf(g) ? ` (${reasonOf(g)})` : ''}`);
  const kept = moments.slice(0, maxMoments).sort((a, b) => a.seconds - b.seconds || a.kind.localeCompare(b.kind));
  const omitted = moments.length - kept.length;

  return {
    schema:REPORT_SCHEMA, method:CHAPTER_METHOD, qualification:'HOLD', review_required:true,
    source:{...record.source}, timeline_schema:record.schema, extent_seconds:extent,
    settings:{quiet_seconds:round(quiet), max_chapters:maxChapters, max_key_moments:maxMoments},
    chapters, key_moments:kept.map((m, n) => ({id:`moment-${n + 1}`, ...m, chapter:chapterAt(m.seconds)})), key_moments_omitted:omitted,
    summary:record.summary.map(s => s.text),
    limits:[
      'Chapters and key moments are fixed rules over the timeline entries. No model wrote them, and each needs human review; accuracy is unmeasured.',
      `A chapter lasts while something is in view, and continues across up to ${length(quiet)} with nothing found.`,
      '“Nothing found” means no box in the sampled pictures. It does not show that nobody was there.',
      `A key moment is a rule being met, the most boxes in view at once, an object or vehicle entry, a change in the picture itself, ${record.sound ? 'a listed sound or a sudden loud moment, ' : ''}an entry or return to an area, people near each other, something coming into view, or the start of time that was not measured. It is not a judgement that the moment matters.`,
      ...(omitted ? [`The key moment list is full. ${plural(omitted, 'later-ranked moment')} ${omitted === 1 ? 'was' : 'were'} left out; the entries still list them.`] : []),
      ...record.limits,
    ],
  };
}

// Stills are pictures from the recording. They stay in this page and are never written to the file.
export function reportExport(report, generatedAt = new Date().toISOString()) {
  return JSON.stringify({...report, generated_at:generatedAt}, null, 2);
}
export const chapterRange = c => `${clock(c.start)} – ${clock(c.end)}`;

/** What to say when the key-moment list is empty. It may only claim full coverage when no time was left unmeasured. */
export function noMomentsText(report) {
  const blind = report.chapters.filter(c => c.kind === 'not-measured');
  if (!blind.length) return 'No key moments. Nothing was found, no rule was met and all of the time was measured.';
  const seconds = blind.reduce((n, c) => n + c.end - c.start, 0);
  return `No key moments. Nothing was found and no rule was met in the time that was measured. ${length(seconds)} was not measured, as the chapters show, and this says nothing about that time.`;
}
