// currentTime is a requested position. Require a compositor timestamp as
// well. Allow a few microseconds of decoder rounding, never half a frame.
export function matchesPresentation(target, mediaTime) {
  if (!target || !Number.isFinite(target.seconds) || target.seconds < 0 ||
      !Number.isFinite(mediaTime) || mediaTime < 0) return false;
  const span = target.endSeconds == null ? Infinity : target.endSeconds - target.seconds;
  return span > 0 && Math.abs(mediaTime - target.seconds) <= Math.min(.000005, span / 4);
}

export function seekPresentedFrame(video, target, {signal, timeout = 10000} = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    if (!matchesPresentation(target, target?.seconds) || typeof video.requestVideoFrameCallback !== 'function')
      return reject(Error('Frame confirmation is unavailable. Use a compatible browser and a timed analysis.'));
    // Aim inside the frame to avoid rounding onto its predecessor. Legacy
    // traces may only know the start. Never shift the evidence timestamp.
    const span = target.endSeconds == null ? Infinity : target.endSeconds - target.seconds;
    // Some WebM players clamp the final seek to the last frame start.
    // Never let that substitute a different presentation.
    const inside = target.seconds + Math.min(.0005, span / 2);
    const position = Number.isFinite(video.duration) ? Math.min(video.duration, inside) : inside;
    let callback, settled = false, landed = false, mediaTime;
    const abort = () => finish(signal.reason);
    const fail = () => finish(Error('The player changed before the picture could be confirmed.'));
    const seeked = () => { landed = true; check(); };
    const timer = setTimeout(() => finish(Error('The displayed frame could not be confirmed.')), timeout);
    function finish(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (callback !== undefined) video.cancelVideoFrameCallback(callback);
      signal?.removeEventListener('abort', abort);
      video.removeEventListener('seeked', seeked);
      for (const event of ['play','error','emptied']) video.removeEventListener(event, fail);
      if (error) reject(error);
      else resolve({...target, mediaTime, position:video.currentTime});
    }
    function check() {
      if (!landed || video.seeking || !matchesPresentation(target, mediaTime)) return;
      if (!video.paused || video.readyState < 2 || video.videoWidth !== target.width ||
          video.videoHeight !== target.height || Math.abs(video.currentTime - position) > .00001)
        return fail();
      finish();
    }
    function shown(_, meta) {
      if (settled) return;
      mediaTime = meta.mediaTime;
      check();
      // A previous presentation can arrive before the new seek settles.
      if (!settled) callback = video.requestVideoFrameCallback(shown);
    }
    try {
      video.pause();
      signal?.addEventListener('abort', abort, {once:true});
      video.addEventListener('seeked', seeked);
      for (const event of ['play','error','emptied']) video.addEventListener(event, fail);
      callback = video.requestVideoFrameCallback(shown);
      video.currentTime = position;
    } catch (error) { finish(error); }
  });
}
