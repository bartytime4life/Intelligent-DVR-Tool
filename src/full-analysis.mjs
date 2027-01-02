import { checkHealth } from './picture-health.mjs';

/**
 * A full analysis is three steps for one recording: its parts (objects, tracks and rules), movement of the
 * tracked people in each part, and picture health. The first two run in the local service and are kept there.
 * Picture health runs in this page; its finished result is kept in this browser so a later visit does not
 * repeat it. This module holds the one state the page shows for all three, and the one way to cancel.
 */
const listeners = new Set();
let state = null; // {key, sha, health:{state, done, total, message}, cancel}
export const fullState = () => state;
export const watchFull = listener => { listeners.add(listener); return () => listeners.delete(listener); };
export function setFull(next) { state = typeof next === 'function' ? next(state) : next; for (const l of listeners) l(); }

const healthKey = sha => `dvr.full-health.${sha}`;
/** A finished picture health record for this recording, or null. Anything that does not check out is ignored. */
export function storedHealth(run, storage = globalThis.localStorage) {
  try {
    const record = JSON.parse(storage.getItem(healthKey(run.receipt.source_sha256)));
    return record && record.stopped === null ? checkHealth(record, run) : null;
  } catch { return null; }
}
/** Keep a finished record. A stopped one is not kept, so the step is done again. Returns whether it was kept. */
export function storeHealth(record, storage = globalThis.localStorage) {
  if (record?.stopped !== null) return false;
  try { storage.setItem(healthKey(record.source_sha256), JSON.stringify(record)); return true; } catch { return false; }
}
/**
 * Keeps a finished check for a later visit and says so when that fails. Returns null when it was kept, or when there
 * was nothing to keep (a stopped check is done again anyway); otherwise the words to show the person.
 */
export function keepHealth(record, storage = globalThis.localStorage) {
  if (record?.stopped !== null || storeHealth(record, storage)) return null;
  return 'This browser could not keep the picture health result, so it is held only while this page stays open and a later visit will check the picture again. Use Save timeline file to keep it.';
}
export function forgetHealth(sha, storage = globalThis.localStorage) { try { storage.removeItem(healthKey(sha)); } catch { /* Nothing was kept. */ } }

/**
 * The three steps in plain words. run: the service's run or saved row (or null), health: the page's state for step 3.
 * Each step is 'waiting', 'running', 'done', 'partial' or 'failed'.
 */
export function fullSteps(run, health = null) {
  const parts = run?.parts ?? 0, done = run?.parts_completed ?? 0, missing = (run?.parts_failed ?? 0) + (run?.parts_skipped ?? 0);
  const active = run?.state === 'running', over = run && !active;
  const measured = run?.movement_measured ?? 0, left = run?.movement_left_out ?? 0;
  const first = {id:'parts', label:'Objects, tracks and rules',
    state:!run ? 'waiting' : parts && done === parts ? 'done' : active ? 'running' : done ? 'partial' : 'failed',
    detail:parts ? `${done} of ${parts} parts have a result${missing ? `, ${missing} could not be analyzed and read as not measured` : ''}` : active ? 'reading the recording' : ''};
  const second = {id:'movement', label:'Movement of each person',
    state:!run ? 'waiting' : active ? (run.phase === 'measuring' || measured ? 'running' : 'waiting') : left ? (measured ? 'partial' : 'failed') : over && done ? 'done' : 'failed',
    // While the run is going, a part whose movement is still being measured is not "left out" yet.
    detail:active ? (measured ? `measured in ${measured} ${measured === 1 ? 'part' : 'parts'} so far` : '') : left ? `measured in ${measured} ${measured === 1 ? 'part' : 'parts'}, not measured in ${left}` : measured ? `measured in ${measured} ${measured === 1 ? 'part' : 'parts'}` : over && done ? 'no person tracks to measure' : ''};
  const third = {id:'health', label:'Picture health', state:health?.state ?? 'waiting',
    detail:health?.message ?? (health?.state === 'running' ? `${health.done} of ${health.total} moments` : '')};
  return [first, second, third];
}
