import { call, follow } from './playback-copy.mjs';

// What was heard in one recording, measured by the local service (edge/sound.py) when someone asks for it.
// Words are a machine's guess at speech. No voice is tied to a person in view, and this has nothing to do
// with the lip-reading guesses, which stay apart and hidden.
export const SOUND_SCHEMA = 'intelligent-dvr.sound.v1';
export const SOUND_METHOD = 'decoded-audio-v1';
export const MAX_SPEECH = 3000, MAX_SOUNDS = 1000, MAX_LOUD = 500, MAX_WORDS = 600, MAX_STRETCHES = 20000;

export const soundKinds = {
  alarm:'Alarm', siren:'Siren', dog:'Dog barking', glass:'Glass', shouting:'Shouting', horn:'Vehicle horn',
  bang:'Bang or thud', knock:'Knock or doorbell', baby:'Baby crying',
};
export const soundChannels = [
  {id:'speech', label:'Speech'},
  {id:'sounds', label:'Sounds'},
  {id:'loud', label:'Sudden loud moments'},
];
export const soundDefinitions = {
  speech:'A speech finder and a sound model both say that someone is speaking. The words are written down by a speech model that knows English only. Who is speaking is not known.',
  sounds:'A sound model gives one of the listed sounds a score of at least 0.4 in a four-second piece of the recording. Times can be about two seconds early or late.',
  loud:'The sound rises at least 25 decibels above the ten seconds before it. This is arithmetic on loudness and does not say what made the sound.',
};
// Why time was not listened to, as shown.
export const soundGaps = {
  'no-track':'this recording has no sound track',
  'no-signal':'the sound track carries no signal there',
  'no-sound':'the sound track does not cover this time',
  stopped:'listening was stopped', limit:'listening reached its time limit', damaged:'the sound track is damaged from here', full:'the list is full',
  'not-installed':'the speech and sound models are not installed',
  unusable:'the speech and sound models could not be used',
};

const finite = Number.isFinite, count = (v, high) => Number.isInteger(v) && v >= 0 && v <= high;
const text = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;

/** Checks a sound record before it is used: it must belong to this recording and be well formed. */
export function checkSound(record, run) {
  const fail = () => { throw Error('These sound results do not belong to this recording, so they were not used. Listen to the recording again.'); };
  if (record?.schema !== SOUND_SCHEMA || record.method !== SOUND_METHOD || record.source_sha256 !== run.receipt.source_sha256 ||
      !finite(record.read_until) || record.read_until < 0 || ![null, 'stopped', 'limit', 'damaged', 'full'].includes(record.stopped)) fail();
  const t = record.track;
  if (t !== null && !(text(t?.codec, 40) && count(t.sample_rate, 1e6) && count(t.channels, 64) && count(t.tracks, 64))) fail();
  const ordered = (list, max, fields) => {
    if (!Array.isArray(list) || list.length > max) fail();
    let at = 0;
    for (const e of list) {
      const [a, b] = Array.isArray(e) ? e : [e?.start, e?.end];
      if (!finite(a) || !finite(b) || a < at || b < a || b > record.read_until + 1 || (fields && !fields(e))) fail();
      at = Array.isArray(e) ? b : a;
    }
  };
  ordered(record.listened, MAX_STRETCHES); ordered(record.no_signal, MAX_STRETCHES);
  if (t === null && (record.listened.length || record.no_signal.length)) fail();
  for (const part of [record.speech, record.sounds]) if (!['listened', 'not-installed', 'unusable'].includes(part?.state) || (part.state === 'listened') !== text(part.model?.name, 120) || (part.state !== 'listened' && part.found?.length)) fail();
  ordered(record.speech.found, MAX_SPEECH, e => e.words === null || text(e.words, MAX_WORDS));
  ordered(record.sounds.found, MAX_SOUNDS, e => Object.hasOwn(soundKinds, e.kind) && finite(e.score) && e.score > 0 && e.score <= 1);
  ordered(record.loud?.found, MAX_LOUD, e => finite(e.level_db) && finite(e.rise_db));
  if (!count(record.loud.omitted, 1e7)) fail();
  return record;
}

/** Entries and measured time for the timeline. Everything stays inside [0, extent]. */
export function soundLanes(record, extent) {
  const inside = ([a, b]) => [Math.min(a, extent), Math.min(b, extent)], listened = record.listened.map(inside).filter(([a, b]) => b > a);
  const quote = words => `“${words.length > 140 ? words.slice(0, 139).trimEnd() + '…' : words}”`;
  const entry = (channel, kind, label, e, n, more = {}) => { const [start, end] = inside([e.start, e.end]); return {id:`${channel}-${n + 1}`, channel, kind, label, start, end, ...more}; };
  const entries = [
    ...record.speech.found.map((e, n) => entry('speech', 'speech', e.words ? quote(e.words) : 'Words not clear', e, n, {words:e.words})),
    ...record.sounds.found.map((e, n) => entry('sounds', `sound-${e.kind}`, soundKinds[e.kind], e, n, {score:e.score})),
    ...record.loud.found.map((e, n) => entry('loud', 'loud', `Sudden loud sound, about ${Math.round(e.rise_db)} decibels above the moments before`, e, n)),
  ].filter(e => e.start < extent);
  // Why a stretch [a, b] was not listened to.
  const why = (channel, a, b) => {
    if (record.track === null) return soundGaps['no-track'];
    const state = record[channel]?.state;
    if (state && state !== 'listened') return soundGaps[state];
    if (record.stopped && b > record.read_until - .2) return soundGaps[record.stopped];
    return soundGaps[record.no_signal.some(([x, y]) => x < b - .05 && y > a + .05) ? 'no-signal' : 'no-sound'];
  };
  const measured = Object.fromEntries(soundChannels.map(({id}) => [id, record.track && (record[id].state ?? 'listened') === 'listened' ? listened : []]));
  return {entries, measured, why};
}

/** Fixed sentences for the summary. say(text, entries). */
export function describeSound({entries, coverage, sound, time}, say, {clock, when, times, plural}) {
  const of = (channel, ...kinds) => entries.filter(e => e.channel === channel && (kinds.length ? kinds.includes(e.kind) : !['measured', 'not-measured'].includes(e.kind)));
  const row = id => coverage.find(c => c.channel === id);
  if (!sound.track) { say('This recording has no sound track, so nothing could be listened to.', of('loud', 'not-measured')); return; }
  const heard = of('loud', 'measured'), missed = of('loud', 'not-measured');
  if (!heard.length) { say('The sound track carries no signal, so nothing could be listened to. The camera’s microphone may be off.', missed); return; }
  const speech = of('speech'), worded = speech.filter(e => e.words);
  if (sound.speech.state === 'listened') {
    if (speech.length) {
      say(`Speech was heard ${times(speech.length)}${speech.length > 1 ? ', first' : ''} ${when(speech[0])}. Who was speaking is not known.`, speech);
      for (const e of worded.slice(0, 3)) say(`${clock(e.start)}, written down by a machine: ${e.label}`, [e]);
      if (worded.length > 3) say(`${plural(worded.length - 3, 'more stretch').replace('stretchs', 'stretches')} of speech also ${worded.length === 4 ? 'has' : 'have'} a machine transcript.`, worded.slice(3));
    } else say(`No speech was heard in the ${row('speech').measured_seconds.toFixed(1)} seconds that were listened to.`, of('speech', 'measured'));
    const sounds = new Map();
    for (const e of of('sounds')) sounds.set(e.label, [...(sounds.get(e.label) ?? []), e]);
    for (const [label, list] of sounds) say(`A sound like “${label.toLowerCase()}” was heard ${times(list.length)}${list.length > 1 ? ', first' : ''} ${when(list[0])}.`, list);
    if (!sounds.size) say('None of the listed sounds was heard.', of('sounds', 'measured'));
  } else say(`Speech and sounds were not measured: ${soundGaps[sound.speech.state]}.`, of('speech', 'not-measured'));
  const loud = of('loud');
  if (loud.length) say(`The sound suddenly became much louder ${times(loud.length)}${loud.length > 1 ? ', first' : ''} at ${clock(loud[0].start)}.`, loud);
  else say('No sudden loud moment was found.', heard);
  if (missed.length) say(`Sound was not listened to for ${row('loud').unmeasured_seconds.toFixed(1)} of ${time.extent_seconds.toFixed(1)} seconds.`, missed);
}

export const soundLimits = sound => [
  'Words are a machine’s guess at what was said, in English only. It can miss speech, mishear it, or write down words nobody said. Listen to the moment before relying on any of them.',
  'No voice is tied to anyone. Speech heard while a person is in view does not show that this person was speaking, and a microphone can pick up people who are out of view.',
  'A listed sound is the closest match in a fixed list. A television, a game or a phone can sound the same as the real thing.',
  'A sudden loud moment is a jump in loudness. It does not say what made the sound, and someone starting to talk close to the microphone can cause one.',
  ...(sound.track?.tracks > 1 ? [`The file has ${sound.track.tracks} sound tracks. Only the first was listened to.`] : []),
  ...(sound.loud.omitted ? [`The list of loud moments is full. The ${sound.loud.omitted} smallest jumps were left out.`] : []),
];

export const stopListening = (origin, options) => call(origin, 'sound/cancel', {timeout:60000, ...options, body:{}});

/** Starts listening, follows it, and checks the record. Stopping it on the service still gives what was heard so far. */
export async function listenTo(origin, run, {signal, progress = () => {}, fetcher = fetch, interval = 400} = {}) {
  const state = await follow(origin, 'sound', {signal, progress, fetcher, interval, failed:'The sound of this recording could not be read.'});
  return checkSound(state.record, run);
}
