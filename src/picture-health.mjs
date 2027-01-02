// Picture health: whether the picture itself went dark, lost its detail, stopped changing,
// or shifted as a whole. Measured on small grey copies of pictures taken from the local
// recording at regular moments. Arithmetic on pixels with stated thresholds; it recognizes
// nothing and nobody. The small copies are measured and thrown away, never stored or sent.
export const HEALTH_SCHEMA = 'intelligent-dvr.picture-health.v1';
export const HEALTH_METHOD = 'sampled-picture-v1';
export const WIDTH = 96, HEIGHT = 54, MAX_MOMENTS = 900, MIN_INTERVAL = 1;
const MAX_SHIFT = 12, BLOCKS = [4, 3], SEEK_TIMEOUT = 8000;
const finite = Number.isFinite, round = (n, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

// One list drives the defaults, the accepted ranges, the form and the exported definitions.
export const healthSettings = [
  {id:'dark_level', label:'Dark', unit:'brightness, 0 to 255', value:25, min:1, max:120, step:1,
    help:'The picture counts as dark while its average brightness is below this.'},
  {id:'flat_level', label:'No detail', unit:'average step between neighbouring points', value:1.5, min:.1, max:20, step:.1,
    help:'The picture counts as covered or blank while it is not dark and neighbouring points differ by less than this on average.'},
  {id:'change_level', label:'Changed', unit:'brightness steps', value:6, min:1, max:60, step:1,
    help:'A part of the picture counts as changed when it differs from the moment before by more than this on average.'},
  {id:'changed_share', label:'Changed everywhere', unit:'of the picture', value:.6, min:.3, max:1, step:.05,
    help:'A shift or a change of the whole picture is looked for only when at least this share of its parts changed at once.'},
  {id:'frozen_seconds', label:'No change at all', unit:'seconds', value:10, min:2, max:3600, step:1,
    help:'How long the picture must show no change at all before that is listed.'},
];
export const defaultHealthSettings = Object.fromEntries(healthSettings.map(s => [s.id, s.value]));
export const healthDefinitions = {
  dark:'Average brightness below the dark level. A night scene and a failed camera both look like this.',
  covered:'Not dark, but with almost no detail: neighbouring points barely differ. A covered lens, thick fog, glare and a blank wall all look like this.',
  frozen:'No point of the small grey copy changed between checked moments for the time set. A stuck picture and a perfectly still scene both look like this.',
  moved:'Most parts of the picture changed at once, and sliding the earlier picture sideways or up and down explains at least half of the change. A camera that turned or was bumped looks like this.',
  changed:'Most parts of the picture changed at once, and no slide explains it. A zoom, a switch to another view and a sudden change of light all look like this.',
};
export const healthLabels = {dark:'Picture dark', covered:'Picture without detail (covered or blank)', frozen:'Picture did not change at all', moved:'Picture shifted (camera moved)', changed:'Picture changed everywhere at once (zoom, cut or light)'};

export function checkHealthSettings(value) {
  for (const s of healthSettings) if (!finite(value?.[s.id]) || value[s.id] < s.min || value[s.id] > s.max) throw Error(`${s.label} must be from ${s.min} to ${s.max}.`);
  return value;
}

/** Numbers for one grey picture (Uint8 values, WIDTH × HEIGHT), and how it differs from the one before. */
export function measurePicture(now, before = null, width = WIDTH, height = HEIGHT) {
  let sum = 0, steps = 0, pairs = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const v = now[y * width + x]; sum += v;
    if (x + 1 < width) { steps += Math.abs(v - now[y * width + x + 1]); pairs++; }
    if (y + 1 < height) { steps += Math.abs(v - now[(y + 1) * width + x]); pairs++; }
  }
  const out = {mean:round(sum / (width * height), 2), detail:round(steps / pairs, 3), change:null, blocks:null, shift:null, explained:null};
  if (!before) return out;
  // Change per block, so something moving in one place is told apart from the whole picture changing.
  const [bx, by] = BLOCKS, bw = width / bx, bh = height / by, blocks = [];
  let total = 0;
  for (let j = 0; j < by; j++) for (let i = 0; i < bx; i++) {
    let d = 0, n = 0;
    for (let y = Math.floor(j * bh); y < Math.floor((j + 1) * bh); y++) for (let x = Math.floor(i * bw); x < Math.floor((i + 1) * bw); x++) { d += Math.abs(now[y * width + x] - before[y * width + x]); n++; }
    blocks.push(round(d / n, 2)); total += d;
  }
  out.change = round(total / (width * height), 3); out.blocks = blocks;
  if (out.change < 1) return out; // Nothing worth explaining.
  // The slide of the earlier picture that leaves the least difference.
  const error = (dx, dy) => {
    let d = 0, n = 0;
    for (let y = Math.max(0, dy); y < Math.min(height, height + dy); y += 2) for (let x = Math.max(0, dx); x < Math.min(width, width + dx); x += 2) { d += Math.abs(now[y * width + x] - before[(y - dy) * width + x - dx]); n++; }
    return d / n;
  };
  const zero = error(0, 0); let best = zero, at = [0, 0];
  for (let dy = -MAX_SHIFT; dy <= MAX_SHIFT; dy++) for (let dx = -MAX_SHIFT; dx <= MAX_SHIFT; dx++) { const e = error(dx, dy); if (e < best - 1e-9) { best = e; at = [dx, dy]; } }
  out.shift = at; out.explained = zero > 0 ? round(1 - best / zero, 3) : 0;
  return out;
}

/** Stretches of each kind, from the stored numbers and the thresholds. Nothing is measured again. */
export function healthIntervals(record, settings = defaultHealthSettings) {
  checkHealthSettings(settings);
  const rows = record.samples, out = [], step = record.interval_seconds;
  const state = rows.map((r, i) => {
    const dark = r.mean < settings.dark_level, flat = !dark && r.detail < settings.flat_level, before = rows[i - 1];
    // A picture is compared with the one before only when both can be seen and are next to each other in time.
    const comparable = before && r.change !== null && !dark && !flat && before.mean >= settings.dark_level && before.detail >= settings.flat_level;
    const share = comparable ? r.blocks.filter(b => b > settings.change_level).length / r.blocks.length : 0;
    const everywhere = comparable && share >= settings.changed_share;
    const moved = everywhere && r.shift && (r.shift[0] || r.shift[1]) && r.explained >= .5;
    return {dark, flat, moved:Boolean(moved), changed:everywhere && !moved, still:Boolean(before) && r.change !== null && r.change <= .05 && !dark && !flat};
  });
  const runs = (test, make) => { for (let i = 0; i < rows.length; i++) { if (!test(i)) continue; let j = i; while (j + 1 < rows.length && test(j + 1)) j++; make(i, j); i = j; } };
  const end = j => rows[j + 1]?.t ?? Math.min(record.extent_seconds, rows[j].t + step);
  const put = (kind, start, stop, more = {}) => out.push({kind, start:round(start), end:round(Math.max(stop, start)), samples:more.samples, ...(more.detail ? {detail:more.detail} : {})});
  runs(i => state[i].dark, (i, j) => put('dark', rows[i].t, end(j), {samples:[i, j]}));
  runs(i => state[i].flat, (i, j) => put('covered', rows[i].t, end(j), {samples:[i, j]}));
  // A shift happened somewhere between the picture before and this one.
  for (const kind of ['moved', 'changed']) runs(i => state[i][kind], (i, j) => {
    const far = rows.slice(i, j + 1).reduce((a, r) => Math.hypot(...(r.shift ?? [0, 0])) > Math.hypot(...a) ? r.shift : a, [0, 0]);
    put(kind, rows[i - 1].t, rows[j].t, {samples:[i - 1, j], ...(kind === 'moved' ? {detail:{shift_share:[round(far[0] / record.width), round(far[1] / record.height)]}} : {})});
  });
  runs(i => state[i].still, (i, j) => { if (rows[j].t - rows[i - 1].t >= settings.frozen_seconds - 1e-6) put('frozen', rows[i - 1].t, rows[j].t, {samples:[i - 1, j]}); });
  return out.sort((a, b) => a.start - b.start || a.kind.localeCompare(b.kind));
}

/** Checks a stored record before it is used: it must belong to this analysis and be well formed. */
export function checkHealth(record, run) {
  const fail = () => { throw Error('These picture health results do not belong to this recording, so they were not used. Check picture health again.'); };
  if (record?.schema !== HEALTH_SCHEMA || record.method !== HEALTH_METHOD || record.source_sha256 !== run.receipt.source_sha256 || record.width !== WIDTH || record.height !== HEIGHT ||
      !finite(record.interval_seconds) || record.interval_seconds < MIN_INTERVAL - 1e-9 || !finite(record.extent_seconds) || record.extent_seconds <= 0 ||
      ![null, 'stopped', 'unreadable'].includes(record.stopped) || !Array.isArray(record.samples) || !record.samples.length || record.samples.length > MAX_MOMENTS) fail();
  let at = -1;
  for (const [i, r] of record.samples.entries()) {
    if (!finite(r?.t) || r.t <= at || r.t > record.extent_seconds + 1e-6 || !finite(r.mean) || r.mean < 0 || r.mean > 255 || !finite(r.detail) || r.detail < 0) fail();
    if (r.change !== null && (i === 0 || !finite(r.change) || r.change < 0 || !Array.isArray(r.blocks) || r.blocks.length !== BLOCKS[0] * BLOCKS[1] || !r.blocks.every(b => finite(b) && b >= 0))) fail();
    if (r.shift != null && !(Array.isArray(r.shift) && r.shift.length === 2 && r.shift.every(v => Number.isInteger(v) && Math.abs(v) <= MAX_SHIFT) && finite(r.explained))) fail();
    at = r.t;
  }
  return record;
}

/** A small grey copy of what a video or image element shows now, or null when it has no picture. Measured and replaced; never stored. */
export function greyCopy(element, doc = globalThis.document) {
  if (!(element?.videoWidth || element?.naturalWidth)) return null;
  try {
    const canvas = doc.createElement('canvas'); canvas.width = WIDTH; canvas.height = HEIGHT;
    const pen = canvas.getContext('2d', {willReadFrequently:true});
    pen.drawImage(element, 0, 0, WIDTH, HEIGHT);
    const rgba = pen.getImageData(0, 0, WIDTH, HEIGHT).data, grey = new Uint8Array(WIDTH * HEIGHT);
    for (let i = 0; i < grey.length; i++) grey[i] = Math.round(.299 * rgba[i * 4] + .587 * rgba[i * 4 + 1] + .114 * rgba[i * 4 + 2]);
    return grey;
  } catch { return null; } // A picture from another site cannot be read. Health is then simply not measured.
}

/** Moments to look at: evenly spaced, at least a second apart, at most MAX_MOMENTS. */
export function healthMoments(extent) {
  const interval = Math.max(MIN_INTERVAL, Math.ceil(extent / MAX_MOMENTS * 10) / 10), times = [];
  for (let t = 0; t < extent - .05 && times.length < MAX_MOMENTS; t += interval) times.push(round(t));
  return {interval, times};
}

const once = (el, name, signal) => new Promise((resolve, reject) => {
  const done = () => { clearTimeout(timer); el.removeEventListener(name, ok); el.removeEventListener('error', bad); signal?.removeEventListener('abort', stop); };
  const ok = () => { done(); resolve(); }, bad = () => { done(); reject(Error('The recording could not be read to check the picture.')); };
  const stop = () => { done(); reject(new DOMException('Stopped', 'AbortError')); };
  const timer = setTimeout(bad, SEEK_TIMEOUT);
  el.addEventListener(name, ok); el.addEventListener('error', bad); signal?.addEventListener('abort', stop);
});

/**
 * Looks at the local recording at regular moments and returns a health record.
 * url must be the object URL of the recording open in this page; anything else is refused.
 * Stopping keeps what was measured so far and says so.
 */
export async function measureHealth(url, sourceSha, extent, {signal, onProgress, doc = document} = {}) {
  if (typeof url !== 'string' || !url.startsWith('blob:')) throw Error('Picture health needs the original recording open in this page.');
  const video = doc.createElement('video'), canvas = doc.createElement('canvas'), {interval, times} = healthMoments(extent), samples = [];
  canvas.width = WIDTH; canvas.height = HEIGHT; video.muted = true; video.preload = 'auto'; video.playsInline = true;
  const pen = canvas.getContext('2d', {willReadFrequently:true});
  let before = null, stopped = null;
  try {
    const ready = once(video, 'loadeddata', signal);
    video.src = url;
    await ready;
    if (!video.videoWidth) throw Error('The recording has no picture this browser can draw.');
    for (const [n, t] of times.entries()) {
      if (signal?.aborted) { stopped = 'stopped'; break; }
      try {
        if (Math.abs(video.currentTime - t) > 1e-3) { const moved = once(video, 'seeked', signal); video.currentTime = t; await moved; }
      } catch (error) { stopped = error.name === 'AbortError' ? 'stopped' : 'unreadable'; break; }
      pen.drawImage(video, 0, 0, WIDTH, HEIGHT);
      const rgba = pen.getImageData(0, 0, WIDTH, HEIGHT).data, grey = new Uint8Array(WIDTH * HEIGHT);
      for (let i = 0; i < grey.length; i++) grey[i] = Math.round(.299 * rgba[i * 4] + .587 * rgba[i * 4 + 1] + .114 * rgba[i * 4 + 2]);
      samples.push({t, ...measurePicture(grey, before)});
      before = grey;
      onProgress?.(n + 1, times.length);
    }
  } finally { video.removeAttribute('src'); video.load(); }
  if (!samples.length) throw Error(stopped === 'stopped' ? 'Stopped before any picture was checked.' : 'The recording could not be read to check the picture.');
  return {schema:HEALTH_SCHEMA, method:HEALTH_METHOD, source_sha256:sourceSha, width:WIDTH, height:HEIGHT, interval_seconds:interval, extent_seconds:round(extent), stopped, samples};
}

/**
 * One picture health check at a time for one review. A check that is stopped still gives what it had measured,
 * so the two ways of ending one are kept apart: stop() keeps that partial result, discard() drops it.
 * discard() is for when the review it belonged to has been replaced, so a late result cannot land on another one.
 */
export function healthJobs() {
  let current = null;
  return {
    /** measure: signal => Promise of a record. Resolves to the record, or to null when it was discarded or replaced. Throws what measure throws, unless discarded. */
    async run(measure) {
      current?.control.abort();
      const job = current = {control:new AbortController(), dropped:false};
      try {
        const record = await measure(job.control.signal);
        return job.dropped || current !== job ? null : record;
      } catch (error) { if (job.dropped || current !== job) return null; throw error; }
      finally { if (current === job) current = null; }
    },
    stop() { current?.control.abort(); },
    discard() { if (current) { current.dropped = true; current.control.abort(); } },
    get busy() { return current !== null; },
  };
}
