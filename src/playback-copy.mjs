import { MAX_VIDEO_BYTES, matchRecording } from './recognition.mjs';
import { boundedBody, serviceFailure } from './local-analysis.mjs';

export const COPY_SCHEMA = 'intelligent-dvr.playback-copy.v1';
const sha = value => /^[a-f0-9]{64}$/.test(value);

// A copy is shown only when it names this exact original and matches its frame size.
export function checkCopyRecord(record, {parent, width, height}) {
  if (record?.schema !== COPY_SCHEMA || record.parent_sha256 !== parent || !sha(record.copy_sha256) ||
      record.copy_sha256 === parent || record.timing !== 'same-relative-pts' || record.width !== width || record.height !== height)
    throw Error('The playable copy does not belong to this recording, so it was not opened. The original is unchanged.');
  return record;
}

// The player's length describes the original, unless it is playing a copy that stopped at the frame limit.
export const originalLength = (seconds, copy) => Number.isFinite(seconds) && copy?.complete !== false ? seconds : null;

// `path` is playback or movement, with its action.
export async function call(origin, path, {body, signal, timeout = 15000, keepalive = false, fetcher = fetch} = {}) {
  let response;
  try {
    response = await fetcher(`/api/${origin.path}/${path}`, {
      method:body ? 'POST' : 'GET', cache:'no-store', credentials:'omit', redirect:'error', keepalive,
      signal:AbortSignal.any([signal, AbortSignal.timeout(timeout)].filter(Boolean)),
      headers:{'X-DVR-Token':origin.token, ...(body ? {'Content-Type':'application/json'} : {})},
      ...(body ? {body:JSON.stringify(body)} : {}),
    });
  } catch (error) { throw signal?.aborted ? signal.reason : serviceFailure(error, 'analysis service'); }
  if (!response.ok) {
    let message = 'The local analysis service is unavailable. Reconnect, open the results again, then retry.';
    try { message = (await response.json()).error?.message || message; } catch { /* Not the local service. */ }
    throw Error(message);
  }
  return response;
}

export const pause = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason);
  const abort = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
  signal?.addEventListener('abort', abort, {once:true});
});

export const cancelCopy = (origin, options) => call(origin, 'playback/cancel', {...options, body:{}});

// Start one local task and wait for its final state. Starting again joins a task that is still running.
export async function follow(origin, task, {signal, progress = () => {}, fetcher = fetch, interval = 400, failed, body = {}}) {
  const options = {signal, fetcher};
  let state = await (await call(origin, task, {...options, body})).json();
  while (state.state === 'running') {
    progress(state.frames);
    await pause(interval, signal);
    state = await (await call(origin, task, options)).json();
  }
  if (state.state !== 'completed') throw Error(state.error?.message || failed);
  return state;
}

// Starts the copy, follows it, then verifies the received file against its own record.
export async function makeCopy(origin, expected, {signal, progress = () => {}, fetcher = fetch, interval = 400} = {}) {
  const options = {signal, fetcher};
  const state = await follow(origin, 'playback', {...options, progress, interval, failed:'The playable copy could not be made.'});
  const record = checkCopyRecord(state.record, expected);
  const file = await boundedBody(await call(origin, 'playback/video', {...options, timeout:120000}), MAX_VIDEO_BYTES, {signal});
  await matchRecording(file, record.copy_sha256, {signal});
  return {record, file};
}
