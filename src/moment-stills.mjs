// Small pictures of key moments, drawn from the recording already open in this page.
// They are held in memory only: never saved, never put in a download, never sent anywhere.
export const STILL_WIDTH = 320;
const SEEK_TIMEOUT = 8000;

const once = (el, name, signal) => new Promise((resolve, reject) => {
  const done = () => { clearTimeout(timer); el.removeEventListener(name, ok); el.removeEventListener('error', bad); signal?.removeEventListener('abort', stop); };
  const ok = () => { done(); resolve(); }, bad = () => { done(); reject(Error('The recording could not be read for stills.')); };
  const stop = () => { done(); reject(new DOMException('Stopped', 'AbortError')); };
  const timer = setTimeout(bad, SEEK_TIMEOUT);
  el.addEventListener(name, ok); el.addEventListener('error', bad); signal?.addEventListener('abort', stop);
});

/** A still is a picture of the recording at one time, so it is kept by that time and never by a place in a list. */
export const stillKey = moment => String(moment.seconds);

/**
 * url: the object URL of the local recording the player shows. Anything else is refused,
 * so a still can only come from a file this browser already holds.
 * onStill(stillKey(moment), dataUrl | null) is called for each moment in turn; null means no picture could be drawn.
 * A picture is only ever drawn at the moment's own time: if that time cannot be shown, there is no picture.
 */
export async function captureStills(url, moments, {signal, onStill, width = STILL_WIDTH, doc = document} = {}) {
  if (typeof url !== 'string' || !url.startsWith('blob:')) throw Error('Stills need the original recording open in this page.');
  const video = doc.createElement('video'), canvas = doc.createElement('canvas');
  video.muted = true; video.preload = 'auto'; video.playsInline = true;
  try {
    const ready = once(video, 'loadeddata', signal);
    video.src = url;
    await ready;
    if (!video.videoWidth) throw Error('The recording has no picture this browser can draw.');
    canvas.width = Math.min(width, video.videoWidth);
    canvas.height = Math.round(canvas.width * video.videoHeight / video.videoWidth);
    const pen = canvas.getContext('2d');
    for (const moment of moments) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      // A time past the end of the recording has no picture. An earlier picture is never put in its place.
      const at = moment.seconds, past = Number.isFinite(video.duration) && at > video.duration + 1e-3;
      let picture = null;
      if (!past) try {
        if (Math.abs(video.currentTime - at) > 1e-3) { const moved = once(video, 'seeked', signal); video.currentTime = at; await moved; }
        pen.drawImage(video, 0, 0, canvas.width, canvas.height);
        picture = canvas.toDataURL('image/jpeg', .72);
      } catch (error) { if (error.name === 'AbortError') throw error; }
      onStill?.(stillKey(moment), picture);
    }
  } finally { video.removeAttribute('src'); video.load(); }
}
