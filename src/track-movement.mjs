import { readMotion } from './kinescope-motion.mjs';
import { windows } from './kinescope.mjs';
import { call, follow } from './playback-copy.mjs';

export const MOVEMENT_SCHEMA = 'intelligent-dvr.movement.v1';
const MAX_MOMENTS = 10000, MAX_PEOPLE = 12;
const BREAK = .25; // Seconds without a sample that end a run, as in the 12-per-second review.
const finite = Number.isFinite;
export const gapReasons = {
  lost:'the box was lost', overlap:'people overlapped', small:'the person is too small here',
  unclear:'no clear body', jump:'the pose jumped', limit:'the measurement stopped at its limit',
  damaged:'the recording is damaged here', 'ended-early':'the recording ended early',
};

// Accept only a record made from this exact analysis. Track numbers mean nothing in another run.
export function checkMovement(record, run) {
  const fail = () => { throw Error('These movement results do not belong to this analysis, so they were not used. Measure movement again.'); };
  const {receipt, trace, tracking} = run, size = trace.frames[0];
  if (record?.schema !== MOVEMENT_SCHEMA || record.source_sha256 !== receipt.source_sha256 || record.run_id !== trace.run_id ||
      !tracking || record.width !== size.width || record.height !== size.height) fail();
  const {seconds, tracks} = record, known = new Set(trace.frames.flatMap(f => f.detections.map(d => d.track)).filter(Number.isInteger));
  if (!Array.isArray(seconds) || !seconds.length || seconds.length > MAX_MOMENTS ||
      !seconds.every((t, i) => finite(t) && t >= 0 && (!i || t > seconds[i - 1])) ||
      !Array.isArray(tracks) || !tracks.length || tracks.length > MAX_PEOPLE || new Set(tracks.map(t => t?.track)).size !== tracks.length ||
      ![null, 'limit', 'damaged', 'ended-early'].includes(record.stopped) ||
      !Number.isInteger(record.tracks_omitted) || record.tracks_omitted < 0 || typeof record.model?.name !== 'string') fail();
  for (const t of tracks) {
    if (!known.has(t.track) || !Array.isArray(t.joints) || t.joints.length !== seconds.length || !Array.isArray(t.gaps)) fail();
    if (!t.joints.every(row => row === null || (Array.isArray(row) && row.length === 12 && row.every(p => p === null ||
      (Array.isArray(p) && p.length === 2 && p.every((v, i) => Number.isInteger(v) && v >= 0 && v < (i ? record.height : record.width))))))) fail();
    let at = -1;
    for (const g of t.gaps) {
      if (!Object.hasOwn(gapReasons, g?.reason) || !Number.isInteger(g.first) || !Number.isInteger(g.last) || g.first <= at || g.last < g.first || g.last >= seconds.length) fail();
      at = g.last;
    }
  }
  return record;
}

export const cancelMovement = (origin, options) => call(origin, 'movement/cancel', {...options, body:{}});
export async function measureMovement(origin, run, options = {}) {
  const state = await follow(origin, 'movement', {...options, failed:'Movement could not be measured.'});
  return checkMovement(state.record, run);
}

// Shoulder-relative wrist height, as in the single-person review. Null when a side cannot be judged.
function wrists(joints) {
  const out = {gap:null, left:null, right:null};
  const span = joints?.[0] && joints[1] ? Math.hypot(joints[0][0] - joints[1][0], joints[0][1] - joints[1][1]) : 0;
  if (span >= 30) for (const [side, name] of [[0, 'left'], [1, 'right']]) {
    const wrist = joints[side + 4] && (joints[side][1] - joints[side + 4][1]) / span;
    if (finite(wrist) && joints[side + 4] && Math.abs(wrist) <= 15) out[name] = wrist;
  }
  return out;
}

const empty = Array(12).fill(null);
const groups = [['left-wrist', 'Left wrist raised'], ['right-wrist', 'Right wrist raised'], ['standing', 'Standing-like posture'],
  ['seated', 'Seated-like posture'], ['reach', 'Arm extended'], ['rise', 'Possible rise to standing'], ['lower', 'Possible move to sitting'],
  ['right', 'Movement toward screen right'], ['left', 'Movement toward screen left']];
export const movementKinds = groups.map(([kind]) => kind);
const labels = Object.fromEntries(groups);

/**
 * Intervals for each person, in seconds. Runs end at every gap, so nothing is joined across
 * a lost, overlapping or jumping track. Uses the same interval rules as the 12-second review.
 */
export function movementLanes(record, {fixedCamera = false} = {}) {
  const {seconds} = record, steps = seconds.slice(1).map((t, i) => t - seconds[i]).filter(s => s <= BREAK).sort((a, b) => a - b);
  const step = steps.length ? steps[Math.floor(steps.length / 2)] : 1 / 12;
  // A missing stretch of samples becomes an empty row, which ends every run there.
  const rows = [];
  seconds.forEach((t, i) => { if (i && t - seconds[i - 1] > BREAK) rows.push(null); rows.push(i); });
  const start = k => seconds[rows[k]], end = k => {
    const next = rows[k + 1];
    return next === undefined || next === null ? start(k) + step : seconds[next];
  };
  return record.tracks.map(({track, joints, gaps}) => {
    // Three usable samples in a row, as elsewhere. A single good pose is not a measurement.
    const usable = rows.map(i => i !== null && joints[i] !== null);
    const kept = usable.map((ok, k) => ok && ((usable[k - 1] && (usable[k - 2] || usable[k + 1])) || (usable[k + 1] && usable[k + 2])));
    const body = rows.map((i, k) => kept[k] ? joints[i] : empty);
    const motion = readMotion({schema:'kinescope.pose.v1', fixedCamera, width:record.width, height:record.height, points:body}, rows.length);
    const {sides} = windows(body.map(wrists));
    const by = (list, label) => list.filter(r => r.label === label).map(r => r.range);
    const found = {
      'left-wrist':sides.left, 'right-wrist':sides.right, standing:by(motion.poses, 'standing'), seated:by(motion.poses, 'seated'),
      reach:motion.reach.map(r => r.range), rise:by(motion.changes, 'rise'), lower:by(motion.changes, 'lower'),
      right:by(motion.travel, 'screen right'), left:by(motion.travel, 'screen left'),
    };
    const measured = [];
    kept.forEach((ok, k) => {
      if (!ok) return;
      const last = measured.at(-1);
      if (last && last[1] === start(k)) last[1] = end(k); else measured.push([start(k), end(k)]);
    });
    return {track, measured, gaps:gaps.map(g => ({reason:g.reason, start:seconds[g.first], end:seconds[g.last] + step})),
      found:movementKinds.flatMap(kind => found[kind].map(([a, b]) => ({kind, label:labels[kind], start:start(a), end:seconds[rows[b]]})))};
  });
}

// Joints measured on exactly this frame, for drawing over the confirmed picture.
export function jointsAt(record, time) {
  const i = record ? record.seconds.findIndex(t => Math.abs(t - time) < .002) : -1;
  return i < 0 ? [] : record.tracks.filter(t => t.joints[i]).map(t => ({track:t.track, joints:t.joints[i]}));
}
