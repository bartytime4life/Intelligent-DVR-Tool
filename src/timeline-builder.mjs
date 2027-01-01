import { buildContext } from './context-timeline.mjs';
import { joinParts } from './recording-parts.mjs';

// Long recordings are joined and summarized in a worker. Without one (tests, old browsers)
// the same functions run here, after the page has had a chance to paint.
export const HEAVY_SAMPLES = 4000;
export const heavy = run => Boolean(run?.whole) || run?.trace.frames.length > HEAVY_SAMPLES;

let worker = null, next = 0, sent = null;
const waiting = new Map(), keys = new WeakMap();
const create = () => typeof Worker === 'function' ? new Worker(new URL('./timeline-worker.mjs', import.meta.url), {type:'module'}) : null;

function lost(message) {
  for (const {reject} of waiting.values()) reject(Error(message));
  waiting.clear(); worker?.terminate(); worker = null; sent = null;
}
function ask(message) {
  if (!worker) {
    try { worker = create(); } catch { worker = null; }
    if (!worker) return null;
    worker.onmessage = ({data}) => {
      const entry = waiting.get(data.id); waiting.delete(data.id);
      if (entry) data.error ? entry.reject(Error(data.error)) : entry.resolve(data.value);
    };
    worker.onerror = () => lost('The timeline could not be built in the background.');
  }
  return new Promise((resolve, reject) => {
    const id = ++next; waiting.set(id, {resolve, reject});
    try { worker.postMessage({...message, id}); } catch (error) { waiting.delete(id); reject(error); }
  });
}
const later = work => new Promise((resolve, reject) => setTimeout(() => { try { resolve(work()); } catch (error) { reject(error); } }, 0));

export function joinPartsAsync(manifest, reviews) {
  return ask({kind:'join', manifest, reviews}) ?? later(() => joinParts(manifest, reviews));
}

export async function buildContextAsync(run, options) {
  if (!keys.has(run)) keys.set(run, `run-${++next}`);
  const key = keys.get(run), first = sent !== key;
  try {
    const reply = ask({kind:'context', key, options, ...(first ? {run} : {})});
    if (reply) { sent = key; return await reply; }
  } catch (error) {
    // Something in the request could not be copied to the worker. Build it here instead.
    if (error?.name !== 'DataCloneError') throw error;
    sent = null;
  }
  return later(() => buildContext(run, options));
}
