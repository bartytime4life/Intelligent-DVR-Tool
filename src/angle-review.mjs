// All times are media seconds. No device or calendar timestamps are inferred.
export function coverage(master, duration, offset) {
  if (![master, duration, offset].every(Number.isFinite)) return null;
  const start = Math.max(0, -offset);
  const end = Math.min(master, duration - offset);
  return end > start ? { start, end } : null;
}

export function target(time, duration, offset, ranges) {
  if (![time, duration, offset].every(Number.isFinite) || time < 0) return null;
  const local = time + offset;
  if (local < 0 || local >= duration) return null;
  for (let i = 0; i < ranges.length; i++) {
    if (local >= ranges.start(i) && local < ranges.end(i)) return local;
  }
  return null;
}

export function addMark(marks, time, duration) {
  if (!Number.isFinite(time) || !(time >= 0 && time < duration) || marks.length >= 24 ||
      marks.some(t => Math.abs(t - time) < .01)) return marks;
  return [...marks, time].sort((a,b) => a-b);
}
