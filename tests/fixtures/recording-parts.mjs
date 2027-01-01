// Generated metadata for a recording analyzed in parts. No video; a software check only.
// `scene(frame)` lists what a detector would see at a picture of the whole recording: [{key, box, label?}].
// Each part numbers its tracks from 1 in order of first sight, as a fresh tracker does.
const sha = n => n.toString(16).padStart(2, '0').repeat(32);
export const parentSha = 'f'.repeat(64), modelSha = 'b'.repeat(64), rulesSha = 'e'.repeat(64);

export function partReview({index, lead, end, scene, stride = 5, fps = 10, events = []}) {
  const count = end - lead, source = sha(index + 1), extent = count / fps, ids = new Map(), seen = new Map();
  const frames = [];
  for (let i = 0; i < count; i += stride) {
    const seconds = i / fps;
    const detections = scene(lead + i).map(({key, box, label = 'person', score = .9}) => {
      if (key === undefined) return {label, score, box};
      if (!ids.has(key)) ids.set(key, ids.size + 1);
      const id = ids.get(key), row = seen.get(id) || {id, label, first_seconds:seconds, hits:0, path:[], zones:{}};
      row.last_seconds = seconds; row.hits++; seen.set(id, row);
      return {label, score, box, track:id};
    });
    frames.push({frame_index:i, seconds, width:320, height:240, detections, source_pts:i * 100, source_seconds:seconds, source_end_seconds:(i + 1) / fps});
  }
  const tracks = [...seen.values()].map(t => ({...t, duration_seconds:t.last_seconds - t.first_seconds}));
  const classes = {};
  for (const t of tracks) (classes[t.label] ||= []).push(t.duration_seconds);
  for (const [label, d] of Object.entries(classes)) { d.sort((a, b) => a - b); const m = d.length >> 1;
    classes[label] = {tracks:d.length, longest_duration_seconds:d.at(-1), median_duration_seconds:d.length % 2 ? d[m] : (d[m - 1] + d[m]) / 2}; }
  const listed = events.map(e => ({id:e.id, camera:'local-recording', label:'person', score:.9, seconds:e.frame / fps, started_seconds:e.frame / fps,
    rule:e.rule ?? 'person present in yard for 1s', review_required:true, frame_index:e.frame}));
  const common = {source_sha256:source, model_sha256:modelSha, labels_sha256:'c'.repeat(64), rules_sha256:'d'.repeat(64), rules_file_sha256:rulesSha,
    camera:'local-recording', inference_profile:'yolov8-raw-640', state:'completed', frames_read:count, fps_metadata:fps, stride, events:listed, decision_clock:'source-pts-v1',
    media_coverage:{schema:'intelligent-dvr.media-coverage.v1', source_sha256:source, status:'inventory-matched', termination:'source-end', analysis_frames:count,
      validated_frames:count, declared_frames:count, declared_duration_seconds:null, decoded_duration_seconds:extent, duration_tolerance_seconds:null, anchor:'frames', validator_version:'test'}};
  return {schema:'intelligent-dvr.recognition-review.v1',
    receipt:{...common, schema:'intelligent-dvr.receipt.v1', mode:'offline-model', frames_analyzed:frames.length, runtime:{backend_id:'opencv-cpu'}},
    trace:{...common, schema:'intelligent-dvr.detection-trace.v1', origin:'offline-analyzer', run_id:`part-${index}`, source_timing:'pyav-relative-pts-v1', source_time_base:[1, fps * 100], source_start_pts:0,
      rules:[{name:'yard', label:'person', rect:[0, 0, 1, 1], dwell:1}], frames,
      tracking:{schema:'intelligent-dvr.tracks.v1', method:'bytetrack-style-iou-kalman-v3', tracks_dropped:0, tracks, classes}}};
}

/** parts: [{first, end, lead?, state?, reason?, events?}] in pictures of the whole recording. */
export function wholeFixture({parts, scene, stride = 5, fps = 10, complete = true}) {
  const reviews = new Map(), last = parts.at(-1).end;
  const rows = parts.map((p, index) => {
    const lead = p.lead ?? p.first, state = p.state ?? 'completed';
    const row = {index, state, first_frame:p.first, end_frame:p.end, lead_frame:lead, start_seconds:p.first / fps, end_seconds:p.end / fps,
      offset_seconds:lead / fps, lead_seconds:(p.first - lead) / fps, ...(p.reason ? {reason:p.reason} : {})};
    if (state !== 'completed') return row;
    reviews.set(index, partReview({index, lead, end:p.end, scene, stride, fps, events:p.events}));
    return {...row, part_sha256:sha(index + 1), part_frames:p.end - lead, result_state:'completed'};
  });
  const manifest = {schema:'intelligent-dvr.whole-recording.v1', method:'keyframe-parts-v1', key:'0123456789abcdef0123456789abcdef',
    parent:{name:'yard.mp4', sha256:parentSha, bytes:123456, frames_read:last, duration_seconds:complete ? last / fps : null, planned_until_seconds:last / fps, complete},
    analysis:{model:{id:'m', name:'Test model', sha256:modelSha, labels_sha256:'c'.repeat(64)}, rules:{id:'r', name:'Yard', sha256:rulesSha}, camera:'local-recording'},
    parts:rows};
  return {manifest, reviews};
}
