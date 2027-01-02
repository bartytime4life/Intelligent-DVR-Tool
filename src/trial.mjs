import { buildChapters } from './chapters.mjs';
import { clock } from './context-timeline.mjs';

// A small check of one timeline against its own video, done by the person watching.
// The app draws a sample of entries, of quiet stretches and of unmeasured stretches;
// the person marks each right, wrong or unclear; the report counts the marks.
// Nothing here judges the footage, and nothing leaves this computer.
export const TRIAL_SCHEMA = 'intelligent-dvr.trial-worksheet.v1';
export const TRIAL_METHOD = 'stratified-sample-v1';
export const MARKS = ['right', 'wrong', 'unclear'];
export const MAX_ITEMS = 400, MAX_NOTE = 300, WINDOW_SECONDS = 10;
export const defaultPlan = {per_kind:10, quiet:10, unmeasured:5};
const INTERVAL_FROM = 30; // Below this many marked items, only counts are given.

// What is sampled, what to ask, and what "right" means for it.
export const trialGroups = [
  {id:'objects', label:'People and objects', test:e => e.channel === 'objects' && (e.kind === 'track' || e.kind === 'sighting'), ask:e => `Is there a ${e.class} in the picture for most of this time?`},
  {id:'rule', label:'Rule observations', test:e => e.kind === 'rule', ask:e => `Was the rule “${e.label}” really met here?`},
  {id:'enter', label:'Entries into an area', test:e => e.kind === 'enter', ask:() => 'Does it go into the area at about this time?'},
  {id:'exit', label:'Exits from an area', test:e => e.kind === 'exit', ask:() => 'Does it leave the area at about this time?'},
  {id:'visit', label:'Time in an area', test:e => e.kind === 'visit', ask:() => 'Is it inside the area for about this long?'},
  {id:'return', label:'Returns to an area', test:e => e.kind === 'return', ask:() => 'Is it the same person or thing coming back?'},
  {id:'travel', label:'Direction of travel', test:e => e.channel === 'travel' && e.kind.startsWith('travel-'), ask:() => 'Does it move that way across the picture?'},
  {id:'near', label:'People near each other', test:e => e.kind === 'near', ask:() => 'Are the two people close to each other, at a similar distance from the camera?'},
  {id:'object-stays', label:'Object arrives with a person and stays', test:e => e.kind === 'object-stays', ask:() => 'Did the object come into view beside that person, and is it then on its own?'},
  {id:'object-leaves', label:'Object gone after being beside a person', test:e => e.kind === 'object-leaves', ask:() => 'Was the object there before, beside that person last, and is its place then empty?'},
  {id:'vehicle-stop', label:'Vehicle stops and later moves', test:e => e.kind === 'vehicle-stop', ask:() => 'Does the vehicle stand still for about this long and then move?'},
  {id:'movement', label:'Body movement', test:e => !['measured', 'not-measured'].includes(e.kind) && (['mouth', 'arms', 'posture'].includes(e.channel) || e.channel.startsWith('person-')), ask:e => `Does this happen here: ${e.label.toLowerCase()}?`},
  {id:'picture', label:'Picture health', test:e => e.channel === 'picture' && e.kind.startsWith('picture-'), ask:e => `Is this true of the picture here: ${e.label.toLowerCase()}?`},
  {id:'speech', label:'Speech', test:e => e.kind === 'speech', ask:e => e.words ? 'Is someone speaking here, and do the words match what you hear?' : 'Is someone speaking here?'},
  {id:'sounds', label:'Sounds', test:e => e.channel === 'sounds' && e.kind.startsWith('sound-'), ask:e => `Do you hear this within about two seconds of here: ${e.label.toLowerCase()}?`},
  {id:'loud', label:'Sudden loud moments', test:e => e.kind === 'loud', ask:() => 'Does the sound suddenly become much louder here?'},
];
const special = {
  quiet:{label:'Quiet stretches (nothing found)', ask:'Nothing was found in these seconds. Is the picture really free of people and objects?'},
  unmeasured:{label:'Stretches that were not measured', ask:'This time was not measured. Was it also free of people and objects?'},
};
export const groupLabel = id => trialGroups.find(g => g.id === id)?.label ?? special[id]?.label ?? id;

// Small seeded generator, so the same seed draws the same sample again.
function random(seed) {
  let a = seed >>> 0;
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function pick(list, count, next) {
  const pool = [...list], out = [];
  while (pool.length && out.length < count) out.push(pool.splice(Math.floor(next() * pool.length), 1)[0]);
  return out;
}
// Windows of a few seconds at random places inside the given stretches, longer stretches more often, without overlap.
// A stretch is cut into equal cells of at least one window each, and the window is placed at random inside its cell,
// so every second of a stretch can be drawn, whatever its length.
const cells = ([a, b]) => Math.max(1, Math.floor((b - a) / WINDOW_SECONDS));
export function windows(stretches, count, next) {
  const slots = stretches.flatMap(([a, b]) => { const n = cells([a, b]), width = (b - a) / n; return Array.from({length:n}, (_, i) => [a + i * width, width]); });
  return pick(slots, count, next).map(([from, width]) => { const start = from + next() * Math.max(0, width - WINDOW_SECONDS); return [Math.round(start * 10) / 10, Math.round((start + Math.min(width, WINDOW_SECONDS)) * 10) / 10]; });
}
const whole = (value, low, high) => Number.isInteger(value) && value >= low && value <= high;

/** Draws a worksheet from a context timeline. The same record, plan and seed give the same worksheet. */
export function drawWorksheet(record, {plan = defaultPlan, seed = 1, createdAt = new Date().toISOString()} = {}) {
  const use = {...defaultPlan, ...plan};
  for (const [key, value] of Object.entries(use)) if (!whole(value, 0, 50)) throw Error(`Choose from 0 to 50 for each kind (${key.replace('_', ' ')}).`);
  if (!whole(seed, 0, 2 ** 31)) throw Error('The sample number must be a whole number.');
  if (record.live) throw Error('A live timeline has no recording to check against.');
  const next = random(seed), items = [], available = {};
  for (const group of trialGroups) {
    const all = record.entries.filter(group.test);
    available[group.id] = all.length;
    for (const e of pick(all, use.per_kind, next)) items.push({group:group.id, entry:e.id, label:e.label, start:e.start, end:e.end, sample:e.sample ?? null, question:group.ask(e)});
  }
  const chapters = buildChapters(record).chapters, quiet = chapters.filter(c => c.kind === 'quiet').map(c => [c.start, c.end]);
  const blind = record.entries.filter(e => e.channel === 'objects' && e.kind === 'not-measured').map(e => [e.start, e.end]);
  for (const [id, stretches, count] of [['quiet', quiet, use.quiet], ['unmeasured', blind, use.unmeasured]]) {
    available[id] = stretches.reduce((n, stretch) => n + cells(stretch), 0);
    for (const [a, b] of windows(stretches, count, next)) items.push({group:id, entry:null, label:id === 'quiet' ? 'Nothing found' : 'Not measured', start:a, end:b, sample:null, question:special[id].ask});
  }
  if (!items.length) throw Error('There is nothing to sample in this timeline.');
  // Never cut the list short: the items are in time order, so that would drop the end of the recording from a sample said to be drawn by chance.
  if (items.length > MAX_ITEMS) throw Error(`That would be ${items.length} items to mark, and the most is ${MAX_ITEMS}. Choose fewer of each kind.`);
  items.sort((a, b) => a.start - b.start || a.group.localeCompare(b.group));
  return {schema:TRIAL_SCHEMA, method:TRIAL_METHOD, qualification:'HOLD', created_at:createdAt, seed, plan:use,
    recording:{sha256:record.source.sha256, extent_seconds:record.time.extent_seconds}, timeline_schema:record.schema, available,
    items:items.map((item, n) => ({id:n + 1, ...item, mark:null, note:''}))};
}

/** Checks a worksheet read from storage or a file. Returns it, or throws. */
export function checkWorksheet(value, sha = null) {
  const fail = message => { throw Error(message); };
  if (value?.schema !== TRIAL_SCHEMA || value.method !== TRIAL_METHOD) fail('This is not a trial worksheet from this app.');
  if (typeof value.recording?.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(value.recording.sha256)) fail('The worksheet does not name its recording.');
  if (sha && value.recording.sha256 !== sha) fail('This worksheet belongs to a different recording.');
  if (!Array.isArray(value.items) || !value.items.length || value.items.length > MAX_ITEMS) fail('The worksheet has no items.');
  for (const [n, item] of value.items.entries())
    if (item?.id !== n + 1 || typeof item.group !== 'string' || groupLabel(item.group) === item.group || typeof item.label !== 'string' || typeof item.question !== 'string' ||
        !Number.isFinite(item.start) || !Number.isFinite(item.end) || item.end < item.start || item.start < 0 ||
        !(item.mark === null || MARKS.includes(item.mark)) || typeof item.note !== 'string' || item.note.length > MAX_NOTE) fail('The worksheet is damaged.');
  return value;
}

/**
 * Where to show an item in the timeline that is open now. A worksheet is kept under the recording's fingerprint, so it can
 * outlive the analysis it was drawn from. Its picture number is used only when the open timeline still has that entry at
 * that time; otherwise the item opens by its time, which means the same in any analysis of the recording.
 */
export function itemTarget(record, item) {
  const entry = item.entry === null ? null : record.entries.find(e => e.id === item.entry);
  const same = entry && entry.start === item.start && entry.end === item.end && (entry.sample ?? null) === item.sample;
  return {sample:same ? item.sample : null, seconds:item.start, current:item.entry === null || Boolean(same)};
}
/** How many items name an entry that the open timeline does not have as the worksheet recorded it. */
export const staleItems = (record, worksheet) => worksheet.items.filter(item => !itemTarget(record, item).current).length;

export function markItem(worksheet, id, change) {
  if ('mark' in change && !(change.mark === null || MARKS.includes(change.mark))) throw Error('Mark it right, wrong or unclear.');
  return {...worksheet, items:worksheet.items.map(item => item.id === id ? {...item, ...('mark' in change ? {mark:change.mark} : {}), ...('note' in change ? {note:String(change.note).slice(0, MAX_NOTE)} : {})} : item)};
}

// Wilson score interval for a share, as whole percentages.
function interval(right, n) {
  const z = 1.96, p = right / n, d = 1 + z * z / n, mid = (p + z * z / (2 * n)) / d, half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return [Math.max(0, Math.round((mid - half) * 100)), Math.min(100, Math.round((mid + half) * 100))];
}

/** Counts per kind of entry. Sentences give counts and sample sizes; a range appears only from 30 clear marks. */
export function trialReport(worksheet) {
  const rows = [];
  for (const id of [...trialGroups.map(g => g.id), 'quiet', 'unmeasured']) {
    const items = worksheet.items.filter(i => i.group === id); if (!items.length) continue;
    const count = mark => items.filter(i => i.mark === mark).length, right = count('right'), wrong = count('wrong'), unclear = count('unclear'), marked = right + wrong + unclear, clear = right + wrong;
    const of = `${marked} of ${items.length} sampled ${items.length === 1 ? 'item' : 'items'} marked`;
    let text;
    if (!marked) text = `${groupLabel(id)}: none of the ${items.length} sampled marked yet.`;
    else if (id === 'quiet') text = `${groupLabel(id)}: ${right} of ${marked} watched were free of people and objects, ${wrong} had something the timeline did not list, ${unclear} unclear (${of}).`;
    else if (id === 'unmeasured') text = `${groupLabel(id)}: ${wrong} of ${marked} watched had a person or object in them, ${right} did not, ${unclear} unclear (${of}). These are not errors; they show what the unmeasured time may hold.`;
    else text = `${groupLabel(id)}: ${right} right, ${wrong} wrong, ${unclear} unclear (${of}).`;
    const range = clear >= INTERVAL_FROM && id !== 'unmeasured' ? interval(right, clear) : null;
    if (range) text += ` With ${clear} clear marks, entries like these in this recording are right somewhere between ${range[0]}% and ${range[1]}% of the time.`;
    else if (marked && id !== 'unmeasured') text += ` ${clear} clear ${clear === 1 ? 'mark is' : 'marks are'} too few to say more than the counts.`;
    rows.push({group:id, label:groupLabel(id), available:worksheet.available?.[id] ?? null, sampled:items.length, marked, right, wrong, unclear, range_percent:range, text});
  }
  const total = worksheet.items.length, done = worksheet.items.filter(i => i.mark).length;
  return {schema:'intelligent-dvr.trial-report.v1', qualification:'HOLD', recording:worksheet.recording, seed:worksheet.seed, sampled:total, marked:done, complete:done === total, rows,
    notes:[
      `${done} of ${total} sampled items are marked, from one recording of ${clock(worksheet.recording.extent_seconds)}.`,
      'These are counts from a small sample of one recording, marked by one person. They describe this recording on this day. They are not a measure of how well the system works in general.',
      'Quiet stretches count what the timeline missed; the other rows count what it listed wrongly. A kind with few sampled items says little either way.',
      'Unclear marks are left out of any range. Many unclear marks mean the video itself does not settle the question.',
    ]};
}

export const worksheetKey = sha => `dvr.trial.${sha}`;
export function worksheetExport(worksheet, generatedAt = new Date().toISOString()) {
  return JSON.stringify({...worksheet, report:trialReport(worksheet), generated_at:generatedAt}, null, 2);
}
