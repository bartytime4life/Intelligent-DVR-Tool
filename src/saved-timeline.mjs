import { joinMovement, WHOLE_MOVEMENT_SCHEMA } from './whole-movement.mjs';
import { parseRecognition } from './recognition.mjs';
import { joinParts, parseManifest } from './recording-parts.mjs';
import { checkArea, checkSettings, defaultSettings, MAX_OWN_AREAS } from './patterns.mjs';
import { checkMovement } from './track-movement.mjs';
import { checkHealth, checkHealthSettings, defaultHealthSettings } from './picture-health.mjs';
import { checkSound } from './sound.mjs';
import { checkClock, orderNames } from './printed-clock.mjs';

// One file that reopens a timeline as it was: the analysis results, the areas and
// thresholds, and movement measured for each person. It holds no video and no stills.
// The recording is named by its fingerprint, and must be chosen and matched again.
export const SAVED_SCHEMA = 'intelligent-dvr.saved-timeline.v1';
export const MAX_SAVED_BYTES = 64 * 1024 ** 2;
const REVIEW = 'intelligent-dvr.recognition-review.v1';
const hash = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const fail = message => { throw Error(message); };

// A joined run keeps what it was joined from here. Not enumerable, so copies made for the
// background builder do not carry every part a second time.
export function keepParts(run, manifest, reviews, movement = null) {
  Object.defineProperty(run, 'joinedFrom', {value:{manifest, reviews, movement}, enumerable:false, configurable:true});
  return run;
}

/** Text of a saved timeline. people: {record, fixedCamera} or null. Throws when the result cannot be saved whole. */
export function saveTimeline(run, {patterns = null, people = null, health = null, sound = null, printedClock = null, name = null, savedAt = new Date().toISOString()} = {}) {
  if (run.live) fail('A live timeline has no recording to reopen with. Use Download timeline JSON instead.');
  const base = {schema:SAVED_SCHEMA, saved_at:savedAt, qualification:'HOLD', review_required:true,
    recording:{sha256:run.receipt.source_sha256, name:typeof name === 'string' ? name.slice(0, 160) : null},
    picture_health:health ? {record:health.record, settings:{...defaultHealthSettings, ...health.settings}} : null,
    sound:sound?.record ?? null,
    // The small pictures of the clock are left out: this file holds no stills.
    printed_clock:printedClock ? {record:{...printedClock.record, samples:[]}, order:printedClock.order ?? null, confirmed:printedClock.confirmed === true} : null,
    patterns:{areas:(patterns?.areas ?? []).map(a => ({name:a.name, rect:a.rect})), settings:{...defaultSettings, ...patterns?.settings}, fixed_camera:Boolean(patterns?.fixedCamera)}};
  let body;
  if (run.whole) {
    const from = run.joinedFrom;
    if (!from) fail('This joined timeline cannot be saved from here. Open it from its saved run and try again.');
    const reviews = from.reviews instanceof Map ? [...from.reviews] : Object.entries(from.reviews).map(([i, r]) => [Number(i), r]);
    body = {...base, kind:'recording-in-parts', whole:{manifest:from.manifest, parts:reviews.sort((a, b) => a[0] - b[0]).map(([index, review]) => ({index, review})),
      // Movement measured part by part, when there is any. Left out first if the file would be too large.
      ...(people?.record?.schema === WHOLE_MOVEMENT_SCHEMA ? {movement:people.record.parts.filter(p => p.state === 'measured' && p.record).map(p => ({index:p.index, record:p.record}))} : {})}, movement:null};
  } else body = {...base, kind:'recording', review:{schema:REVIEW, receipt:run.receipt, trace:run.trace}, movement:people?.record ?? null};
  let text = JSON.stringify(body), dropped = false;
  if (new Blob([text]).size > MAX_SAVED_BYTES && body.movement) { text = JSON.stringify({...body, movement:null}); dropped = true; }
  if (new Blob([text]).size > MAX_SAVED_BYTES && body.whole?.movement) {
    // Without its records a part reads as asked for and not checked, which is what a reader of the file can know.
    const {movement:_, ...rest} = body.whole; text = JSON.stringify({...body, whole:rest}); dropped = true;
  }
  if (new Blob([text]).size > MAX_SAVED_BYTES) fail('This timeline is larger than 64 MiB, so it cannot be saved as one file.');
  return {text, movementLeftOut:dropped, file:`dvr-${run.receipt.source_sha256.slice(0, 12)}-timeline.json`};
}

/**
 * Reads a saved timeline. Everything in it is checked again as if it were new:
 * a saved file is not trusted because this app wrote it.
 * Returns {run, patterns:{areas, settings, fixedCamera}, people, health, sound, printedClock, name, notes}.
 */
export function openSavedTimeline(value) {
  if (value?.schema !== SAVED_SCHEMA) fail('This is not a saved timeline from this app.');
  if (!hash(value.recording?.sha256)) fail('The saved timeline does not name its recording.');
  let run, wholeMoved = null;
  if (value.kind === 'recording') run = parseRecognition(value.review);
  else if (value.kind === 'recording-in-parts') {
    const manifest = parseManifest(value.whole?.manifest), parts = value.whole.parts;
    if (!Array.isArray(parts) || parts.length > manifest.parts.length || parts.some(p => !Number.isInteger(p?.index) || !manifest.parts[p.index]) ||
        new Set(parts.map(p => p.index)).size !== parts.length) fail('The saved timeline does not list its parts.');
    const reviews = new Map(parts.map(p => [p.index, p.review]));
    const moved = Array.isArray(value.whole.movement) ? new Map(value.whole.movement.filter(m => Number.isInteger(m?.index)).map(m => [m.index, m.record])) : new Map();
    run = keepParts(joinParts(manifest, reviews), manifest, reviews, moved);
    wholeMoved = joinMovement(run, manifest, reviews, moved);
  } else fail('This saved timeline is of a kind this version cannot open.');
  // The results inside must be for the recording the file names. Otherwise a file could be matched to the wrong video.
  if (run.receipt.source_sha256 !== value.recording.sha256) fail('The saved timeline names a different recording than its results. It was not opened.');

  const p = value.patterns ?? {}, notes = [];
  const areas = Array.isArray(p.areas) ? p.areas.slice(0, MAX_OWN_AREAS).filter(a => checkArea(a) === null).map(a => ({name:a.name.trim(), rect:a.rect.map(Number)})) : [];
  if (Array.isArray(p.areas) && areas.length !== p.areas.length) notes.push('Some saved areas were not valid and were left out.');
  const named = new Set(), unique = areas.filter(a => !named.has(a.name) && named.add(a.name));
  let settings = defaultSettings;
  // A file saved before a threshold existed does not have it: that one takes its usual value, and the saved ones are kept and checked.
  try { settings = checkSettings(Object.fromEntries(Object.keys(defaultSettings).map(k => [k, p.settings?.[k] === undefined ? defaultSettings[k] : p.settings[k]]))); }
  catch { notes.push('The saved thresholds were not valid, so the usual ones are used.'); }
  let people = wholeMoved ? {record:wholeMoved, fixedCamera:p.fixed_camera === true} : null;
  if (value.movement != null) {
    try { checkMovement(value.movement, run); people = {record:value.movement, fixedCamera:p.fixed_camera === true}; }
    catch { notes.push('The saved movement did not belong to these results and was left out.'); }
  }
  let health = null;
  if (value.picture_health != null) {
    try { checkHealth(value.picture_health.record, run); health = {record:value.picture_health.record, settings:checkHealthSettings({...defaultHealthSettings, ...value.picture_health.settings})}; }
    catch { notes.push('The saved picture health did not belong to this recording and was left out.'); }
  }
  let sound = null;
  if (value.sound != null) {
    try { sound = {record:checkSound(value.sound, run)}; }
    catch { notes.push('The saved sound results did not belong to this recording and were left out.'); }
  }
  let printedClock = null;
  if (value.printed_clock != null) {
    try { const c = value.printed_clock; printedClock = {record:checkClock(c.record, run), order:Object.hasOwn(orderNames, c.order ?? '') ? c.order : null, confirmed:c.confirmed === true}; }
    catch { notes.push('The saved clock reading did not belong to this recording and was left out.'); }
  }
  return {run, patterns:{areas:unique, settings, fixedCamera:p.fixed_camera === true}, people, health, sound, printedClock,
    name:typeof value.recording.name === 'string' ? value.recording.name.slice(0, 160) : null, notes};
}
