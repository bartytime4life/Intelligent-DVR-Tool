import { call, follow } from './playback-copy.mjs';

// The date and time a recorder printed on its pictures. edge/printed_clock.py returns what was read and when;
// everything here is fixed rules on that text. A person confirms the result before the timeline uses it.
// Printed times have no time zone. They are kept as seconds counted as if the clock ran in UTC, only to compare them.
export const CLOCK_SCHEMA = 'intelligent-dvr.printed-clock.v1';
export const CLOCK_METHOD = 'sampled-text-v1';
export const clockChannel = {id:'clock', label:'Printed clock'};
export const MAX_READINGS = 1200, MAX_TEXT = 80, MAX_EVENTS = 500;
const AGREE = 2, STILL = 3, NEAR = 4; // Seconds of disagreement allowed, seconds without moving, readings compared on each side.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const NAMED = `(${MONTHS.join('|')})[a-z]*`, WORD = new RegExp(String.raw`(\d{1,2})[-\s/.]?${NAMED}[-\s/.,]*(\d{4}|\d{2})`, 'i'), FRONT = new RegExp(String.raw`${NAMED}[-\s/.]?(\d{1,2}),?\s?(\d{4})`, 'i');

export const orderNames = {ymd:'year, month, day', dmy:'day first, then month', mdy:'month first, then day'};
export const clockDefinitions = {
  time:'The printed clock is read at moments spread over the recording. Between two readings that agree with each other, the time is worked out from the recording’s own times, to within about a second.',
  jump:'The printed clock moved more than two seconds further, or less far, than the recording did, and at least two readings after it agree. A recorder that saves only movement leaves many of these.',
  stop:'The printed clock showed the same time for at least three seconds while the recording went on.',
  misread:'A single reading that fits neither the readings before it nor those after it is taken as misread and not used.',
};

const finite = Number.isFinite, round = n => Math.round(n * 1000) / 1000;
const median = list => { const s = [...list].sort((a, b) => a - b); return s[s.length >> 1]; };
const stamp = (y, m, d, seconds) => {
  const full = y < 100 ? 2000 + y : y, t = Date.UTC(full, m - 1, d), back = new Date(t);
  return full >= 1970 && full <= 2099 && back.getUTCMonth() === m - 1 && back.getUTCDate() === d ? t / 1000 + seconds : null;
};

/** What one piece of text can mean: {time, dates}. time is seconds of the day; dates holds [year, month, day] for each possible order. Null without a time. */
export function readText(text) {
  // The date goes first and is taken out, because its last digit can touch the hour: "2027-01-1312:04:58".
  let rest = text.replace(/(?<=\d)\s*([-/:.;])\s*(?=\d)/g, '$1'); // The reader sometimes puts a space beside a mark.
  const take = pattern => { const m = pattern.exec(rest); if (m) rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`; return m; };
  const month = w => MONTHS.indexOf(w.slice(0, 3).toLowerCase()) + 1, dates = {};
  const full = take(/(\d{4})\s?[-/.年]\s?(\d{1,2})\s?[-/.月]\s?(\d{1,2})/), last = full ? null : take(/(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})/);
  const word = full || last ? null : take(WORD), front = full || last || word ? null : take(FRONT);
  if (full) dates.ymd = full.slice(1).map(Number);
  else if (last) { const [a, b, y] = last.slice(1).map(Number); dates.dmy = [y, b, a]; dates.mdy = [y, a, b]; }
  else if (word) dates.ymd = [Number(word[3]), month(word[2]), Number(word[1])];
  else if (front) dates.ymd = [Number(front[3]), month(front[1]), Number(front[2])];
  const time = take(/(\d{1,2})[:.;](\d{2})[:.;](\d{2})(?!\d)\s*(?:([AP])\.?\s?M)?/i);
  if (!time) return null;
  if (!Object.keys(dates).length) {
    const short = take(/(?<!\d)(\d{2})[-/.](\d{2})[-/.](\d{2})(?!\d)/)?.slice(1).map(Number);
    if (short) { dates.ymd = short; dates.dmy = [short[2], short[1], short[0]]; dates.mdy = [short[2], short[0], short[1]]; }
  }
  let h = Number(time[1]); const m = Number(time[2]), s = Number(time[3]);
  if (time[4]) { if (h < 1 || h > 12) return null; h = h % 12 + (/p/i.test(time[4]) ? 12 : 0); }
  return h > 23 || m > 59 || s > 59 ? null : {time:h * 3600 + m * 60 + s, dates};
}

/** Checks a clock record before it is used: it must belong to this recording and be well formed. */
export function checkClock(record, run) {
  const fail = () => { throw Error('This clock reading does not belong to this recording, so it was not used. Read the printed clock again.'); };
  const box = b => Array.isArray(b) && b.length === 4 && b.every(v => finite(v) && v >= 0 && v <= 1);
  if (record?.schema !== CLOCK_SCHEMA || record.method !== CLOCK_METHOD || record.source_sha256 !== run.receipt.source_sha256 || !finite(record.interval_seconds) || record.interval_seconds <= 0 ||
      !finite(record.read_until) || record.read_until < 0 || ![null, 'stopped', 'limit'].includes(record.stopped) || !(record.area === null || box(record.area)) ||
      !Array.isArray(record.places) || record.places.length > 2 || !record.places.every(box) || typeof record.model?.name !== 'string' || record.model.name.length > 120 ||
      !Array.isArray(record.readings) || record.readings.length > MAX_READINGS) fail();
  let at = -1;
  for (const r of record.readings) {
    if (!Array.isArray(r) || r.length !== 3 || !finite(r[0]) || r[0] <= at || typeof r[1] !== 'string' || r[1].length > MAX_TEXT || !finite(r[2])) fail();
    at = r[0];
  }
  if (!Array.isArray(record.samples) || record.samples.length > 3 || record.samples.some(s => !finite(s?.seconds) || typeof s.text !== 'string' || s.text.length > MAX_TEXT ||
      typeof s.jpeg !== 'string' || s.jpeg.length > 400000 || !/^[A-Za-z0-9+/=]*$/.test(s.jpeg))) fail();
  return record;
}

// Readings that move with the recording, as segments. Each reading is {t, v}: recording time and printed seconds.
function segments(readings, daily) {
  const gap = (a, b) => daily ? ((a - b + 43200) % 86400 + 86400) % 86400 - 43200 : a - b;
  const out = [], stops = [], still = new Set();
  for (let i = 0; i < readings.length; i++) {
    let j = i;
    while (j + 1 < readings.length && readings[j + 1].v === readings[i].v) j++;
    if (readings[j].t - readings[i].t >= STILL) { stops.push({start:readings[i].t, end:readings[j].t, v:readings[i].v}); for (let k = i + 1; k <= j; k++) still.add(readings[k]); }
    i = j;
  }
  let misread = 0, pending = [];
  const offset = r => r.v - r.t, last = s => s.list.at(-1);
  const fits = (r, list) => Math.abs(gap(offset(r), median(list.slice(-NEAR).map(x => offset(list.at(-1)) + gap(offset(x), offset(list.at(-1))))))) <= AGREE;
  for (const r of readings) {
    if (still.has(r)) { misread += pending.length; pending = []; continue; }
    const now = out.at(-1);
    if (now && fits(r, now.list) && !stops.some(s => s.start >= last(now).t && s.start < r.t)) { misread += pending.length; pending = []; now.list.push(r); continue; }
    if (pending.length && fits(r, pending)) { out.push({list:[...pending, r]}); pending = []; continue; }
    misread += pending.length; pending = [r];
  }
  misread += pending.length;
  return {list:out.map(s => s.list), stops, misread};
}

// Offsets inside one segment. Printed seconds are cut off, so the true offset lies between the largest
// one seen and the smallest plus a second. Neighbouring readings narrow it down and follow a slow drift.
function points(list, daily) {
  const first = list[0].v - list[0].t, near = (a, b) => daily ? b + ((a - b + 43200) % 86400 + 86400) % 86400 - 43200 : a;
  const offsets = list.map(r => near(r.v - r.t, first)), out = [];
  list.forEach((r, i) => {
    const around = offsets.slice(Math.max(0, i - NEAR), i + NEAR + 1), o = (Math.max(...around) + Math.min(...around) + 1) / 2;
    if (!out.length || Math.abs(out.at(-1)[1] - o) > .25 || i === list.length - 1) out.push([round(r.t), round(o)]);
  });
  return out;
}

/**
 * The printed clock over the recording. order: how the person says the date is written, when that is not plain from the text.
 * state: none (no clock found), unreadable, ask (the date can be read more than one way), or read.
 */
export function readClock(record, {order = null} = {}) {
  const empty = {segments:[], stops:[], jumps:[], misread:0, orders:[], order:null, dated:false, readable:0, asked:record.readings.length};
  if (!record.places.length) return {...empty, state:'none'};
  const read = record.readings.flatMap(([t, text]) => { const r = readText(text); return r ? [{t, ...r}] : []; });
  const value = (r, o) => { const d = r.dates.ymd && !r.dates.dmy ? r.dates.ymd : r.dates[o]; return d ? stamp(...d, r.time) : null; };
  // A date order is possible when most dates exist in it and the days follow each other through the recording.
  const dated = read.filter(r => Object.keys(r.dates).length), useDates = dated.length >= 2 && dated.length >= read.length / 2;
  const tries = useDates ? ['ymd', 'dmy', 'mdy'].map(o => {
    const list = dated.flatMap(r => { const v = value(r, o); return v === null ? [] : [{t:r.t, v}]; }), made = segments(list, false);
    const kept = made.list.flat().length + made.stops.length, far = made.list.slice(1).some((s, i) => Math.abs((s[0].v - s[0].t) - (made.list[i].at(-1).v - made.list[i].at(-1).t)) > 20 * 86400);
    return {o, list, made, kept, far};
  }).filter(x => x.kept >= 2 && x.list.length >= dated.length * .8) : [];
  // An order that makes the days leap by weeks where another does not is the wrong one.
  const calm = tries.some(x => !x.far) ? tries.filter(x => !x.far) : tries;
  const distinct = calm.filter((x, i) => calm.findIndex(y => y.list.length === x.list.length && y.list.every((r, n) => r.v === x.list[n].v)) === i);
  const orders = distinct.map(x => x.o), chosen = distinct.length === 1 ? distinct[0] : distinct.find(x => x.o === order);
  if (distinct.length > 1 && !chosen) return {...empty, state:'ask', orders, readable:read.length,
    examples:distinct.map(x => ({order:x.o, text:printed(x.list[0].v)}))};
  const daily = !chosen, made = chosen ? chosen.made : segments(read.map(r => ({t:r.t, v:r.time})), true);
  if (!made.list.length && !made.stops.length) return {...empty, state:'unreadable', readable:read.length, misread:made.misread};
  const end = record.read_until, step = record.interval_seconds * 1.5;
  const list = made.list.map(s => ({start:s[0].t, end:s.at(-1).t, points:points(s, daily)}));
  // The clock is only known at readings. The few moments before the first and after the last one continue it.
  if (list.length && list[0].start <= step && !made.stops.some(s => s.end <= list[0].start)) list[0].start = 0;
  if (list.length && end - list.at(-1).end <= step && !made.stops.some(s => s.start >= list.at(-1).end)) list.at(-1).end = end;
  const jumps = list.slice(1).flatMap((s, i) => {
    const before = list[i], b = s.points[0][1], still = made.stops.findLast(x => x.start >= before.end - .05 && x.end <= s.start);
    // After standing still the clock goes on from where it stood. Only a step beyond that is a jump.
    const a = still ? still.v - still.end : before.points.at(-1)[1], by = daily ? ((b - a + 43200) % 86400 + 86400) % 86400 - 43200 : b - a;
    const from = still ? still.end : before.end;
    return Math.abs(by) > AGREE && !(still && by < 0 && s.start + b >= still.v) ? [{start:from, end:s.start, seconds:Math.round(by), from:from + a, to:s.start + b}] : [];
  });
  return {state:'read', order:chosen?.o ?? null, orders, dated:!daily, segments:list, stops:made.stops, jumps, misread:made.misread, readable:read.length, asked:record.readings.length};
}

/** Printed seconds as text: date and time, or only the time of day. */
export function printed(value, dated = true) {
  const iso = new Date(Math.floor(value + 1e-6) * 1000).toISOString();
  return dated ? `${iso.slice(0, 10)} ${iso.slice(11, 19)}` : iso.slice(11, 19);
}

/** What the printed clock showed at a moment of the recording, in printed seconds, or null where it is not known. */
export function valueAt(clock, t) {
  const s = clock?.segments.find(x => t >= x.start - .05 && t <= x.end + .05);
  if (!s) return clock?.stops.find(x => t >= x.start && t <= x.end)?.v ?? null;
  const after = s.points.findIndex(p => p[0] >= t), b = s.points[after < 0 ? s.points.length - 1 : after], a = s.points[after > 0 ? after - 1 : 0];
  const o = after <= 0 || b[0] === a[0] ? b[1] : a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]);
  return t + o;
}
export const textAt = (clock, t) => { const v = valueAt(clock, t); return v === null ? null : printed(v, clock.dated); };

/** The moment the recording starts by its printed clock, as local time in milliseconds like a file name's time. Null without a date at the start. */
export function startOf(clock) {
  if (!clock?.dated || !clock.segments.length) return null;
  const first = clock.segments[0], v = first.points[0][1], d = new Date(Math.round(v * 1000));
  // Before the first agreeing reading the clock may have jumped, so nothing is worked out backwards from it.
  if (clock.stops.some(s => s.start < first.start) || valueAt(clock, 0) === null) return null;
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()).getTime();
}

const amount = s => {
  const n = Math.abs(Math.round(s)), d = Math.floor(n / 86400), h = Math.floor(n % 86400 / 3600), m = Math.floor(n % 3600 / 60), parts = [[d, 'day'], [h, 'hour'], [m, 'minute'], [n % 60, 'second']].filter(([v]) => v);
  return parts.slice(0, 2).map(([v, w]) => `${v} ${w}${v === 1 ? '' : 's'}`).join(' ') || '0 seconds';
};

/** Entries and known time for the timeline. Everything stays inside [0, extent]. */
export function clockLanes(clock, extent) {
  const cut = (a, b) => [Math.min(a, extent), Math.min(b, extent)], show = v => printed(v, clock.dated);
  const entries = [
    ...clock.jumps.map(j => ({kind:'clock-jump', at:cut(j.start, j.end), label:`Printed clock jumps ${j.seconds > 0 ? 'forward' : 'back'} ${amount(j.seconds)}, from ${show(j.from)} to ${show(j.to)}`})),
    ...clock.stops.map(s => ({kind:'clock-stop', at:cut(s.start, s.end), label:`Printed clock stands still at ${show(s.v)}`})),
  ].sort((a, b) => a.at[0] - b.at[0]).slice(0, MAX_EVENTS).map((e, n) => ({id:`clock-${n + 1}`, channel:'clock', kind:e.kind, label:e.label, start:e.at[0], end:e.at[1]}));
  const known = [...clock.segments, ...clock.stops, ...clock.jumps].map(s => cut(s.start, s.end)).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]), measured = [];
  for (const [a, b] of known) { const last = measured.at(-1); if (last && a <= last[1] + 1e-6) last[1] = Math.max(last[1], b); else measured.push([a, b]); }
  return {entries, measured, omitted:Math.max(0, clock.jumps.length + clock.stops.length - MAX_EVENTS)};
}

/** Fixed sentences for the summary. say(text, entries). */
export function describeClock({entries, printed_clock:clock, time}, say, {times, clock:at}) {
  const own = entries.filter(e => e.channel === 'clock'), of = kind => own.filter(e => e.kind === kind), known = of('measured');
  const first = textAt(clock, clock.segments[0]?.start ?? clock.stops[0].start), end = clock.segments.at(-1)?.end;
  say(`The clock printed on the picture shows ${first} at ${at(clock.segments[0]?.start ?? clock.stops[0].start)}${end > 0 ? ` and ${textAt(clock, Math.min(end, time.extent_seconds))} at ${at(Math.min(end, time.extent_seconds))}` : ''}. A person confirmed this reading.`, known);
  const jumps = of('clock-jump'), stops = of('clock-stop');
  if (jumps.length) say(`The printed clock jumps ${times(jumps.length)}${jumps.length > 1 ? ', first' : ''} at ${at(jumps[0].start)}. Time may be missing from the recording there, or the clock was set.`, jumps);
  if (stops.length) say(`The printed clock stands still ${times(stops.length)}${stops.length > 1 ? ', first' : ''} from ${at(stops[0].start)} to ${at(stops[0].end)}.`, stops);
}

export const clockLimits = [
  'Printed times are what the recorder wrote on the picture. The recorder’s own clock can be wrong, and no time zone is known.',
  'Printed times were read by a machine at sampled moments and confirmed by a person from examples. Between readings they are worked out from the recording’s own times.',
];

export const stopReading = (origin, options) => call(origin, 'clock/cancel', {timeout:60000, ...options, body:{}});

/** Starts reading, follows it, and checks the record. area: [left, top, width, height] as shares of the picture, or null to look everywhere. */
export async function readPrinted(origin, run, {area = null, signal, progress = () => {}, fetcher = fetch, interval = 400} = {}) {
  const state = await follow(origin, 'clock', {signal, progress, fetcher, interval, body:area ? {area} : {}, failed:'The printed clock could not be read.'});
  return checkClock(state.record, run);
}
