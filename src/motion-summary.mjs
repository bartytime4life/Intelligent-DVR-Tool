import {joints} from './limb-track.mjs';

// Inputs are validated Kinescope data. Reports describe image measurements only.
export function summarizeMotion(data, range = [0, data.samples.length - 1]) {
  const [start, end] = range;
  if (!data.motion || !Number.isInteger(start) || !Number.isInteger(end) ||
      start < 0 || end < start || end >= data.samples.length)
    throw new Error('Choose a valid motion sample range.');
  const count = end - start + 1;
  const frames = data.generated?.frames;
  const clock = Array.isArray(frames) && frames.length === data.samples.length &&
    frames.every((f,i) => Number.isFinite(f?.pts) && f.pts >= 0 &&
      Math.abs(f.pts-data.samples[i].t) <= 1/12 && (!i || f.pts > frames[i-1].pts));
  const time = i => clock ? frames[i].pts : data.samples[i].t;
  const rows = Array.from({length:12}, (_, joint) => {
    let visible = 0, segments = 0, longest = 0, run = 0, steps = 0;
    let distance = 0, measuredSeconds = 0, peak = null;
    for (let i = start; i <= end; i++) {
      const point = data.motion.rows[i].joints[joint];
      const prior = i > start ? data.motion.rows[i-1].joints[joint] : null;
      if (!point) { run = 0; continue; }
      visible++;
      if (!run) segments++;
      longest = Math.max(longest, ++run);
      if (!prior) continue;
      const step = Math.hypot(point[0]-prior[0],point[1]-prior[1]);
      steps++;
      distance += step;
      if (clock) {
        const dt = time(i)-time(i-1);
        measuredSeconds += dt;
        peak = Math.max(peak ?? 0, step/dt);
      }
    }
    return {joint, name:(joint%2 ? 'Right ' : 'Left ')+joints[joint>>1],
      visible, missing:count-visible, coverage:visible/count, segments, longestRun:longest,
      steps, pathPixels:steps ? distance : null, measuredSeconds:clock ? measuredSeconds : null,
      meanSpeed:measuredSeconds > 0 ? distance/measuredSeconds : null, peakSpeed:peak};
  });
  return {range:[start,end], sampleCount:count, startSeconds:time(start), endSeconds:time(end),
    spanSeconds:time(end)-time(start), clock:clock?'browser-presentation':'nominal-grid', rows};
}

export function compareMotion(current, baseline) {
  if (!baseline) return null;
  const delta = (a,b) => a === null || b === null ? null : a-b;
  return current.rows.map((row,i) => ({joint:i,
    coverageDelta:row.coverage-baseline.rows[i].coverage,
    meanSpeedDelta:delta(row.meanSpeed,baseline.rows[i].meanSpeed)}));
}

export function motionReport(data, range, baselineRange = null) {
  return {schema:'kinescope.motion-report.v1', acceptance:'HOLD', reviewRequired:true,
    // sha256 names the original. A measurement made on a converted viewing copy also names that copy.
    source:{sha256:data.sourceHash ?? null, ...(data.measuredOnCopy ? {measuredOnCopySha256:data.measuredOnCopy} : {}), model:data.model ?? null,
      width:data.motion.width, height:data.motion.height, durationSeconds:data.duration,
      origin:data.generated?'local-measurement':'imported-unsigned-metadata'},
    limits:'Image coordinates only; camera motion, perspective and pose errors affect results. Coverage is not accuracy. Null means unknown. No speech or identity claims.',
    current:summarizeMotion(data,range),
    baseline:baselineRange ? summarizeMotion(data,baselineRange) : null};
}

// Only fixed labels and numeric values enter CSV. Missing values remain blank.
export function motionCsv(report) {
  const header = ['schema','acceptance','source_sha256','origin','model','width_px','height_px',
    'range','clock','start_s','end_s','sample_count','joint','visible','missing','coverage',
    'segments','longest_run','adjacent_steps','path_px','measured_s','mean_px_s','peak_px_s'];
  const copy = report.source.measuredOnCopySha256;
  if (copy) header.push('measured_on_copy_sha256');
  const lines = [header];
  for (const key of ['current','baseline']) {
    const span = report[key];
    if (!span) continue;
    for (const row of span.rows) lines.push([report.schema,report.acceptance,report.source.sha256,
      report.source.origin,report.source.model,report.source.width,report.source.height,
      key,span.clock,span.startSeconds,span.endSeconds,span.sampleCount,row.name,row.visible,
      row.missing,row.coverage,row.segments,row.longestRun,row.steps,row.pathPixels,
      row.measuredSeconds,row.meanSpeed,row.peakSpeed,...(copy ? [copy] : [])]);
  }
  return lines.map(row => row.map(v => v === null ? '' : '"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n';
}
