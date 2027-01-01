import {validateSetup} from './resources.mjs';

// Legacy plan IDs remain readable so existing rules and reviewed samples survive.
// These are not connected cameras and contain no generated imagery.
export const cameras = [
  {id:1, name:'Loading Dock'}, {id:2, name:'Front Entrance'},
  {id:3, name:'Warehouse Aisle'}, {id:4, name:'Sales Floor'}, {id:5, name:'Parking Lot'},
];
export const initialRules = cameras.map((c) => ({
  camera: c.id,
  name: c.id === 1 ? "Dock zone" : "Review zone",
  label: c.id === 1 ? "person" : "object",
  dwell: c.id === 1 ? 0 : 60,
  threshold: 0.7,
  rect: [0.12, 0.52, 0.78, 0.43],
  enabled: c.id === 1 || c.id === 3,
}));
export const initialEvents = [
  {
    id: "sample-person-1",
    camera: 1,
    title: "Person in restricted zone",
    time: "10:12:36 AM",
    score: 0.87,
    label: "person",
    status: "pending",
    mode: "sample",
    rule: "Person enters Dock zone",
    note: "",
  },
  {
    id: "sample-object-1",
    camera: 3,
    title: "Object left in zone",
    time: "09:48:21 AM",
    score: 0.76,
    label: "object",
    status: "pending",
    mode: "sample",
    rule: "Object observed in Review zone for 60 seconds",
    note: "",
  },
];
export function validateRule(r) {
  if (!r.name.trim() || r.name.length > 60)
    return "Use a zone name of 1–60 characters.";
  if (!Number.isFinite(r.dwell) || r.dwell < 0 || r.dwell > 3600)
    return "Duration must be 0–3,600 seconds.";
  if (!Number.isFinite(r.threshold) || r.threshold < 0.1 || r.threshold > 1)
    return "Model score must be 0.10–1.00.";
  if (r.maxGap !== undefined && (!Number.isFinite(r.maxGap) || r.maxGap <= 0 || r.maxGap > 60))
    return "Allowed gap must be more than 0 and at most 60 seconds.";
  if (r.planName !== undefined && (typeof r.planName !== "string" || r.planName.length > 40))
    return "Use a camera name of up to 40 characters.";
  const [x, y, w, h] = r.rect;
  if (
    ![x, y, w, h].every(Number.isFinite) ||
    x < 0 ||
    y < 0 ||
    w < 0.05 ||
    h < 0.05 ||
    x + w > 1.001 ||
    y + h > 1.001
  )
    return "Keep the entire zone inside the image.";
  return "";
}
const decisionClocks = ['source-pts-v1', 'nominal-unverified-v1'];
const frameNumber = n => Number.isSafeInteger(n) && n >= 0 && n < 100000;
// One job reads under 100,000 pictures. A recording analyzed in parts numbers its pictures from the start of the
// whole file, up to the bound its manifest allows, and its observations must survive a reload of the queue.
export const MAX_QUEUE_FRAME = 1e7;
const queueFrame = n => Number.isSafeInteger(n) && n >= 0 && n <= MAX_QUEUE_FRAME;
const digest = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const frameLabel = (clock, index, seconds) =>
  `${clock === 'source-pts-v1' ? 'Clip' : 'Estimated'} +${seconds.toFixed(6)}s · frame ${index}`;

// Old receipts have neither field. A direct receipt can bind its decision to
// a frame without carrying the review bundle's independent presentation data.
function validReviewTiming(e) {
  if (e.replayReviewSha !== undefined &&
      (!digest(e.replayReviewSha) || e.decisionClock !== 'source-pts-v1')) return false;
  if (e.decisionClock !== undefined || e.frameIndex !== undefined) {
    if (e.mode !== 'offline-model' || !decisionClocks.includes(e.decisionClock) ||
        !queueFrame(e.frameIndex) || !Number.isFinite(e.seconds) ||
        e.time !== frameLabel(e.decisionClock, e.frameIndex, e.seconds)) return false;
  }
  if (e.presentationFrame === undefined && e.presentationSeconds === undefined) return true;
  return e.mode === 'offline-model' && queueFrame(e.presentationFrame) &&
    Number.isFinite(e.seconds) && Number.isFinite(e.presentationSeconds) && e.presentationSeconds >= 0 &&
    (e.presentationFrame === 0) === (e.presentationSeconds === 0) &&
    (e.decisionClock === undefined || (e.decisionClock === 'source-pts-v1' &&
      e.presentationFrame === e.frameIndex && Math.abs(e.presentationSeconds - e.seconds) <= 1e-6));
}

export function parseReceipt(v) {
  if (
    v?.schema !== "intelligent-dvr.receipt.v1" ||
    v.mode !== "offline-model" ||
    (v.decision_replay !== undefined && (v.decision_clock !== 'source-pts-v1' ||
      v.decision_replay?.detector_rerun !== false || !digest(v.decision_replay.review_sha256) ||
      Object.keys(v.decision_replay).length !== 2)) ||
    (v.decision_clock !== undefined && (!decisionClocks.includes(v.decision_clock) ||
      !Number.isInteger(v.frames_read) || v.frames_read < 1 || v.frames_read > 100000 ||
      !Number.isInteger(v.stride) || v.stride < 1 || v.stride > 120)) ||
    !Array.isArray(v.events) ||
    v.events.length > 1000 ||
    !["partial", "completed"].includes(v.state) ||
    typeof v.model_sha256 !== "string" ||
    !/^[a-f0-9]{64}$/i.test(v.model_sha256) ||
    typeof v.source_sha256 !== "string" ||
    !/^[a-f0-9]{64}$/i.test(v.source_sha256)
  )
    throw Error(
      "Use an offline-model receipt from the edge tool (up to 1,000 events).",
    );
  const seen = new Set();
  return v.events.map((e) => {
    if (
      typeof e.id !== "string" ||
      !e.id ||
      e.id.length > 120 ||
      seen.has(e.id) ||
      typeof e.camera !== "string" ||
      !e.camera ||
      e.camera.length > 80 ||
      typeof e.label !== "string" ||
      !e.label ||
      e.label.length > 80 ||
      !Number.isFinite(e.score) ||
      e.score < 0 ||
      e.score > 1 ||
      !Number.isFinite(e.seconds) ||
      e.seconds < 0 ||
      (v.decision_clock !== undefined && (!frameNumber(e.frame_index) ||
        e.frame_index >= v.frames_read || e.frame_index % v.stride !== 0)) ||
      typeof e.rule !== "string" ||
      e.rule.length > 200
    )
      throw Error("Receipt contains invalid or duplicate event fields.");
    seen.add(e.id);
    return {
      id: `import-${e.id}`,
      sourceId: e.id,
      ...(v.decision_replay ? {replayReviewSha:v.decision_replay.review_sha256} : {}),
      camera: null,
      cameraName: e.camera,
      title: `${e.label} observed in zone`,
      label: e.label,
      ...(v.decision_clock === undefined ? {time:`Clip +${e.seconds.toFixed(1)}s`} : {
        time:frameLabel(v.decision_clock, e.frame_index, e.seconds),
        decisionClock:v.decision_clock, frameIndex:e.frame_index,
      }),
      seconds: e.seconds,
      score: e.score,
      rule: e.rule,
      status: "pending",
      mode: "offline-model",
      note: "",
      provenance: {
        source_sha256: v.source_sha256,
        model_sha256: v.model_sha256,
        state: v.state,
      },
    };
  });
}

export function restoreSnapshot(key, value, fallback) {
  try {
    if (key === 'dvr.setup.v1') return validateSetup(value);
    if (!Array.isArray(value) || value.length > 1000) return fallback;
    if (key === "dvr.rules.v1") {
      if (
        value.length !== cameras.length ||
        new Set(value.map((r) => r.camera)).size !== cameras.length ||
        value.some(
          (r) =>
            !cameras.some((c) => c.id === r.camera) ||
            typeof r.enabled !== "boolean" ||
            validateRule(r),
        )
      )
        return fallback;
    } else {
      if (new Set(value.map(e => e?.id)).size !== value.length) return fallback;
      if (
        value.some(
          (e) =>
            !e ||
            !["id", "title", "label", "time", "rule", "note"].every(
              (k) => typeof e[k] === "string",
            ) ||
            !e.id || e.id.length > 128 || e.title.length > 300 ||
            e.label.length > 80 || e.time.length > 100 || e.rule.length > 200 || e.note.length > 2000 ||
            (e.mode === "sample" && !cameras.some(c => c.id === e.camera)) ||
            (e.mode === "sample" && e.provenance != null) ||
            (e.cameraName !== undefined && typeof e.cameraName !== "string") ||
            (e.seconds !== undefined && (!Number.isFinite(e.seconds) || e.seconds < 0)) ||
            !validReviewTiming(e) ||
            !Number.isFinite(e.score) ||
            e.score < 0 ||
            e.score > 1 ||
            !["pending", "confirmed", "dismissed"].includes(e.status) ||
            !["sample", "offline-model", "live-model"].includes(e.mode),
        )
      )
        return fallback;
      if (
        value.some(
          (e) =>
            e.mode === "offline-model" &&
            (!e.provenance ||
              !["partial", "completed"].includes(e.provenance.state) ||
              typeof e.cameraName !== "string" ||
              e.cameraName.length > 80 || e.camera !== null ||
              !["source_sha256", "model_sha256"].every(
                (k) =>
                  typeof e.provenance[k] === "string" &&
                  /^[a-f0-9]{64}$/i.test(e.provenance[k]),
              )),
        )
      )
        return fallback;
      // Live AI observations have a still in this browser and a session, but no source recording.
      if (
        value.some(
          (e) =>
            e.mode === "live-model" &&
            (!e.provenance || e.provenance.state !== "live" || e.camera !== null ||
              typeof e.cameraName !== "string" || !e.cameraName || e.cameraName.length > 80 ||
              typeof e.provenance.model_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(e.provenance.model_sha256) ||
              typeof e.provenance.session !== "string" || !/^[a-f0-9]{32}$/.test(e.provenance.session) ||
              typeof e.provenance.captured_at !== "string" || e.provenance.captured_at.length > 40 ||
              !Number.isFinite(Date.parse(e.provenance.captured_at)) || "source_sha256" in e.provenance),
        )
      )
        return fallback;
    }
    return value;
  } catch {
    return fallback;
  }
}
// This human-edit token survives browser saves/exports and distinguishes actions
// made with identical notes and timestamps. It is not an authenticity signature.
export function createReviewRevision() {
  return [...globalThis.crypto.getRandomValues(new Uint8Array(16))].map(value => value.toString(16).padStart(2, '0')).join('');
}

// Bind note drafts to their evidence, never an observation ID alone.
export function reviewEvidenceIdentity(event) {
  if (!event) return null;
  return JSON.stringify(['id', 'sourceId', 'mode', 'camera', 'cameraName', 'title', 'label', 'time', 'seconds', 'score', 'rule',
    'decisionClock', 'frameIndex', 'presentationFrame', 'presentationSeconds', 'replayReviewSha']
    .map(key => event[key]).concat(['source_sha256', 'model_sha256', 'state', 'session', 'captured_at'].map(key => event.provenance?.[key])));
}

export function saveReviewNote(events, id, note, expected) {
  const current = events.find(event => event.id === id);
  if (!current || expected && reviewEvidenceIdentity(current) !== reviewEvidenceIdentity(expected))
    throw Error('This observation is no longer in the queue with the same evidence. Your note draft is kept; no saved review was changed.');
  if (expected && ['note', 'status', 'reviewedAt', 'reviewRevision'].some(key => current[key] !== expected[key]))
    throw Error('This observation changed while its note was open. Your draft is kept. Review the saved version before saving your note.');
  if (typeof note !== 'string') throw Error('Use a text review note.');
  const text = note.slice(0, 2000);
  return events.map(event => event.id !== id || event.note === text ? event : {
    ...event, note: text, reviewRevision: createReviewRevision(),
  });
}

export function reviewEvent(events, id, status, note) {
  if (!["confirmed", "dismissed"].includes(status))
    throw Error("Invalid review action");
  return events.map((e) =>
    e.id === id
      ? {
          ...e,
          status,
          note: note.slice(0, 2000),
          reviewedAt: new Date().toISOString(),
          reviewRevision: createReviewRevision(),
        }
      : e,
  );
}
