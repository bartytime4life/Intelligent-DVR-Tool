import {seekPresentedFrame} from './presented-frame.mjs';
// Small stills kept in this browser only (IndexedDB). Every call fails soft: no storage means no image.
import {createImageDatabase} from './image-database.mjs';
export {STORES} from './image-database.mjs';
// An unsigned observation ID alone cannot bind an image to its evidence.
// Human decisions/notes are deliberately excluded so reviewing keeps the still.
export function observationImageKey(event) {
  // Never display an old nominal-time thumbnail as a verified source still.
  const binding = event.mode === 'offline-model'
    ? ['observation-v3',event.decisionClock,event.frameIndex,event.presentationFrame,event.presentationSeconds,event.replayReviewSha]
    : ['observation-v2'];
  return boundImageKey(event, binding);
}
function boundImageKey(event, binding) {
  return JSON.stringify([...binding, ...['id', 'mode', 'camera', 'cameraName', 'title', 'label', 'time', 'seconds', 'score', 'rule'].map(k => event[k] ?? null),
    ...['source_sha256', 'model_sha256', 'session', 'captured_at'].map(k => event.provenance?.[k] ?? null)]);
}
// Keep stills referenced by earlier releases, even after enriching an event
// with presentation metadata. Only observationImageKey authorizes display.
export function retainedImageKeys(event) {
  const keys = [event.id, observationImageKey(event)];
  if (event.mode === 'offline-model') keys.push(boundImageKey(event, ['observation-v2']));
  return keys;
}
// A still written moments ago may belong to observations that are still being added to the queue.
const GRACE_MS = 60_000;
const transact = createImageDatabase();

export async function putImage(store, key, blob) {
  try { await transact(store, 'readwrite', s => s.put({blob, at: Date.now()}, key)); return true; } catch { return false; }
}

export async function getImage(store, key) {
  try {
    return await transact(store, 'readonly', (s, done) => { const r = s.get(key); r.onsuccess = () => done(r.result?.blob || null); });
  } catch { return null; }
}

export async function deleteImage(store, key) {
  try { await transact(store, 'readwrite', s => s.delete(key)); return true; } catch { return false; }
}

// Remove stills whose key is no longer kept, except very recent ones.
export async function pruneImages(store, keep, now = Date.now()) {
  try {
    return await transact(store, 'readwrite', (s, done) => {
      let removed = 0;
      const cursor = s.openCursor();
      cursor.onsuccess = () => {
        const c = cursor.result;
        if (!c) return done(removed);
        if (!keep.has(c.key) && !(now - (c.value?.at || 0) < GRACE_MS)) { c.delete(); removed++; }
        c.continue();
      };
    });
  } catch { return 0; }
}

function once(target, ok, timeout, signal, start) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {reject(signal.reason); return;}
    const done = error => { clearTimeout(timer); target.removeEventListener(ok, pass); target.removeEventListener('error', fail); signal?.removeEventListener('abort',abort); error ? reject(error) : resolve(); };
    const pass = () => done(), fail = () => done(Error('The recording could not be read for stills.'));
    const abort = () => done(signal.reason);
    const timer = setTimeout(() => done(Error('Reading stills timed out.')), timeout);
    target.addEventListener(ok, pass); target.addEventListener('error', fail);
    signal?.addEventListener('abort',abort,{once:true});
    try {start();} catch (error) {done(error);}
  });
}

// Canvas encoding cannot be cancelled, but its late result must not hold up
// cleanup or continue an abandoned capture batch.
function encodeStill(canvas, quality, signal) {
  return new Promise((resolve,reject) => {
    if (signal?.aborted) {reject(signal.reason); return;}
    let settled = false;
    const done = (error,blob) => {
      if (settled) return;
      settled = true; signal?.removeEventListener('abort',abort); error ? reject(error) : resolve(blob);
    };
    const abort = () => done(signal.reason);
    signal?.addEventListener('abort',abort,{once:true});
    try {canvas.toBlob(blob => done(null,blob),'image/jpeg',quality);} catch (error) {done(error);}
  });
}

// Draw small JPEG stills at the given recording times from a verified local Blob or blob: URL.
export async function captureStills(source, times, {width = 160, quality = .7, limit = 200, targets, signal, documentRef = globalThis.document, urls = URL} = {}) {
  signal?.throwIfAborted();
  const url = typeof source === 'string' ? source : urls.createObjectURL(source), video = documentRef.createElement('video');
  const stills = new Map();
  video.muted = true; video.preload = 'auto'; video.playsInline = true;
  try {
    await once(video,'loadeddata',15000,signal,() => {video.src = url;});
    if (!video.videoWidth || !video.videoHeight) return stills;
    const canvas = documentRef.createElement('canvas');
    canvas.width = width; canvas.height = Math.max(1, Math.round(width * video.videoHeight / video.videoWidth));
    const context = canvas.getContext('2d');
    for (const seconds of [...new Set(times)].filter(Number.isFinite).slice(0, limit)) {
      if (signal?.aborted) break;
      if (targets) {
        const target = targets.get(seconds);
        if (!target) continue;
        await seekPresentedFrame(video, target, {signal});
      } else await once(video,'seeked',5000,signal,() => {video.currentTime = Math.max(0, Math.min(seconds, (video.duration || seconds) - 0.001));});
      if (signal?.aborted) break;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await encodeStill(canvas, quality, signal);
      if (blob) stills.set(seconds, blob);
    }
  } finally {
    video.removeAttribute('src'); video.load();
    if (url !== source) urls.revokeObjectURL(url);
  }
  return stills;
}

// Capture and store one still per observation; returns how many were saved.
export async function saveObservationStills(source, run, options) {
  if (!run.timeline) return 0;
  const targets = new Map();
  const times = run.events.map((event, i) => {
    const target = run.timeline[run.eventFrames[i]];
    if (!target || event.presentationFrame !== target.frameIndex || event.presentationSeconds !== target.seconds) return null;
    targets.set(target.seconds, target);
    return target.seconds;
  });
  let stills;
  try { stills = await captureStills(source, times, {...options, targets}); } catch { return 0; }
  let saved = 0;
  for (const [i, event] of run.events.entries()) {
    if (options?.signal?.aborted) break;
    const blob = stills.get(times[i]);
    if (blob && await putImage('thumbnails', observationImageKey(event), blob)) saved++;
  }
  return saved;
}

// Copy the frame currently shown by an <img> or <video> into a JPEG; re-encoding drops file metadata.
export async function grabFrame(element, {maxWidth = 1920, quality = .85} = {}) {
  const width = element.videoWidth || element.naturalWidth, height = element.videoHeight || element.naturalHeight;
  if (!width || !height) throw Error('No image is available from this source yet.');
  const scale = Math.min(1, maxWidth / width), canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
  canvas.getContext('2d').drawImage(element, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob) throw Error('This image could not be captured.');
  return {blob, width: canvas.width, height: canvas.height};
}

export async function imageFileFrame(file) {
  if (!file?.type?.startsWith('image/') || file.size > 20 * 1024 ** 2) throw Error('Choose a JPEG, PNG or WebP image up to 20 MiB.');
  const url = URL.createObjectURL(file), image = new Image();
  try {
    await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = () => reject(Error('This image could not be opened.')); image.src = url; });
    return await grabFrame(image);
  } finally { URL.revokeObjectURL(url); }
}
