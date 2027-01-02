// Patterns over time, worked out from the track numbers and boxes an analysis already has.
// Every result is arithmetic on stated thresholds. Nothing here recognizes a person or a reason.
export const PATTERN_METHOD = 'track-geometry-v2';
export const MAX_PATTERNS = 2500, MAX_OWN_AREAS = 8;
const MAX_PEOPLE_COMPARED = 50; // People compared with each other at one moment.
const finite = Number.isFinite;

// One list drives the defaults, the accepted ranges, the form and the exported definitions.
export const patternSettings = [
  {id:'max_gap_seconds', label:'Longest break', unit:'seconds', value:2, min:.1, max:30, step:.1,
    help:'If a track is missing for longer than this, or no picture was checked for longer, nothing is joined across the break.'},
  {id:'settle_seconds', label:'Settle time', unit:'seconds', value:.5, min:0, max:10, step:.1,
    help:'Crossing an edge counts only after the track stays on the new side this long.'},
  {id:'away_seconds', label:'Time away before a return', unit:'seconds', value:3, min:0, max:3600, step:1,
    help:'Coming back counts as a return only after at least this long between the last sample inside and the next entry.'},
  {id:'travel_share', label:'Travel distance', unit:'of the picture', value:.15, min:.02, max:1, step:.01,
    help:'How far a track must move across or along the picture. 0.15 is 15% of its width or height.'},
  {id:'near_heights', label:'Near distance', unit:'body heights', value:1, min:.1, max:5, step:.1,
    help:'Two people are near when their box centers are within this many average box heights.'},
  {id:'near_seconds', label:'Time near', unit:'seconds', value:2, min:0, max:600, step:.5,
    help:'How long two people must stay near each other before it is listed.'},
  {id:'beside_heights', label:'Beside distance', unit:'body heights', value:1, min:.1, max:5, step:.1,
    help:'An object is beside a person when their boxes touch, or their centers are within this many of the person’s box heights.'},
  {id:'alone_seconds', label:'Time with nobody beside it', unit:'seconds', value:10, min:1, max:3600, step:1,
    help:'How long an object must stay in view with no person box beside it, or be missing from its place, before that is listed.'},
  {id:'still_share', label:'Standing still', unit:'of the picture', value:.03, min:.005, max:.5, step:.005,
    help:'Something counts as not moving while its center stays within this share of the picture. 0.03 is 3%.'},
  {id:'stop_seconds', label:'Vehicle stop', unit:'seconds', value:10, min:1, max:3600, step:1,
    help:'How long a vehicle must stand still before it counts as stopped.'},
];
// Detector classes treated as vehicles. Every other class that is not a person is an object.
export const VEHICLES = ['car', 'truck', 'bus', 'motorcycle', 'bicycle'];
const PLACE_IOU = .3; // A box of the same class overlapping the last place this much means the object is still there.
const SIZE_RATIO = 1.5; // Boxes of very different height are probably at different distances.
export const defaultSettings = Object.fromEntries(patternSettings.map(s => [s.id, s.value]));

export const patternDefinitions = {
  enter:'The center of the box was seen outside an area, then inside, and stayed inside for the settle time.',
  exit:'The center was seen inside, then outside, and stayed outside for the settle time.',
  visit:'The time from the first to the last sample inside. It starts or ends without an entry or exit when the track was first seen inside, was lost, or the recording stopped.',
  return:'The same track number was seen to leave an area and, after the time away, seen to enter it again. A new track number is never counted as a return.',
  travel:'The center moved at least the travel distance one way without moving back by as much. Times leave out the first and last tenth of that distance, because boxes drift while someone stands still.',
  near:`Two people’s boxes were within the near distance, and neither was more than ${SIZE_RATIO} times the height of the other, for the near time.`,
  'object-stays':'An object’s track began with a person box beside it, while pictures were being checked just before, and no earlier picture that showed its place, as far back as the time set, had a box of that kind there. Boxes at its place just before the tracker gave it a number count as its own first pictures. Later, with no break and no shift of the picture in between, it stayed in view, standing still, with no person box beside it for the time set. It says an object was seen beside a person and then on its own. It does not say whose it is or why it is there.',
  'object-leaves':'An object stood still with no person beside it for the time set. Later its track ended while a person box was beside it, and afterwards its place was in view, with no box of that kind there, for the time set in one go. Time while a person covers the place is not counted. If the place was never in view that long, nothing is listed. The time on its own and the person beside it must be in one stretch with no break and no shift of the picture between them. It does not say the object was taken, or by whom.',
  'vehicle-stop':`A ${VEHICLES.join(', ')} track stood still for the vehicle stop time and then moved more than twice the standing-still distance. It says whether the vehicle was seen arriving before it stopped.`,
};

const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
export function checkArea(area) {
  const r = area?.rect;
  if (!text(area?.name, 60)) return 'Name the area, in up to 60 characters.';
  if (!Array.isArray(r) || r.length !== 4 || !r.every(finite) || r[0] < 0 || r[1] < 0 || r[2] <= 0 || r[3] <= 0 || r[0] + r[2] > 1 + 1e-9 || r[1] + r[3] > 1 + 1e-9)
    return 'Keep the whole area inside the picture, with a width and height above zero.';
  return null;
}
export function checkSettings(value) {
  for (const s of patternSettings) if (!finite(value?.[s.id]) || value[s.id] < s.min || value[s.id] > s.max)
    throw Error(`${s.label} must be from ${s.min} to ${s.max} ${s.unit}.`);
  return value;
}

/** Areas the analysis already used in its rules, without duplicates or whole-picture rules. */
export function ruleAreas(trace) {
  const areas = new Map();
  for (const rule of Array.isArray(trace.rules) ? trace.rules : []) {
    if (!text(rule?.label, 80) || checkArea(rule)) continue;
    if (rule.rect[2] > .98 && rule.rect[3] > .98) continue; // Nothing can enter or leave it.
    const key = rule.rect.join(','), known = areas.get(key);
    if (known) known.labels.push(rule.label); else areas.set(key, {name:rule.name, rect:rule.rect, labels:[rule.label], from:'rule'});
  }
  return [...areas.values()];
}

// Decimal sample times carry rounding error. A wait of exactly the threshold must count.
const atLeast = (elapsed, limit) => elapsed >= limit - 1e-6;

/**
 * Stays on the true side of a yes/no observation.
 * seen: [{i, t, on}] in time order, only where it could be observed.
 * times: every analyzed sample time. A break is longer than `gap`, or holds time known to be unmeasured (`joined` says which).
 */
export function stays(seen, times, {gap, settle, joined = (a, b) => atLeast(gap, b - a)}) {
  const out = []; let side = null, next = null, since = 0, open = null;
  const close = (to, ended) => { if (open) { out.push({...open, last:to, ended}); open = null; } };
  for (let k = 0; k < seen.length; k++) {
    const s = seen[k], before = seen[k - 1];
    if (before && !joined(before.t, s.t)) {
      // Nothing is known about the break, so neither an entry nor an exit is claimed.
      if (open) close(lastOn(seen, k - 1), sampled(times, before.i, s.i, joined) ? 'lost' : 'not-checked');
      side = next = null;
    }
    if (s.on !== next) { next = s.on; since = k; }
    if (next === side || !atLeast(s.t - seen[since].t, settle)) continue;
    const observed = side !== null;
    side = next;
    if (side) open = {first:since, began:observed ? 'entered' : 'first-seen'};
    else close(since - 1, 'left');
  }
  if (open) {
    const end = seen.at(-1);
    close(lastOn(seen, seen.length - 1), end.i === times.length - 1 ? 'end' :
      sampled(times, end.i, Math.min(times.length - 1, end.i + 1), joined) ? 'lost' : 'not-checked');
  }
  return out.map(({first, last, began, ended}) => ({start:seen[first], end:seen[last], began, ended,
    // Samples inside this stay that did not show the track, or showed it briefly on the other side.
    missed:seen[last].i - seen[first].i + 1 - seen.slice(first, last + 1).filter(s => s.on).length}));
}
function lastOn(seen, k) { while (k > 0 && !seen[k].on) k--; return k; }
// True when pictures were checked throughout, so an absence means the box was lost.
function sampled(times, a, b, joined) {
  for (let i = a + 1; i <= b; i++) if (!joined(times[i - 1], times[i])) return false;
  return true;
}

// Legs of movement along one axis: from one turning point to the next, when far enough apart.
export function legs(points, distance) {
  const out = []; if (!points.length) return out;
  let low = points[0], high = points[0], from = null, far = null, way = 0;
  const far_enough = (a, b) => atLeast(Math.abs(a.v - b.v), distance);
  for (const p of points) {
    if (!way) {
      // Keep the latest extreme, so waiting still before setting off is not part of the leg.
      if (p.v <= low.v) low = p; if (p.v >= high.v) high = p;
      if (p.v > low.v && far_enough(p, low)) { way = 1; from = low; far = p; }
      else if (p.v < high.v && far_enough(p, high)) { way = -1; from = high; far = p; }
    } else if ((p.v - far.v) * way > 0) far = p;
    else if (far_enough(p, far)) { out.push({from, to:far, way}); way = -way; from = far; far = p; }
  }
  if (way) out.push({from, to:far, way});
  // Boxes drift slightly while someone stands still. Time the move itself, without its first and last tenth.
  const slack = distance * .1;
  return out.map(leg => {
    const within = points.slice(points.indexOf(leg.from), points.indexOf(leg.to) + 1);
    return {way:leg.way, share:Math.abs(leg.to.v - leg.from.v), from:within.findLast(p => Math.abs(p.v - leg.from.v) <= slack),
      to:within.find(p => Math.abs(p.v - leg.to.v) <= slack)};
  });
}

const way = {h:{1:['travel-right', 'toward screen right'], '-1':['travel-left', 'toward screen left']},
  v:{1:['travel-down', 'toward the bottom of the picture'], '-1':['travel-up', 'toward the top of the picture']}};

/**
 * frames: analyzed samples. seconds: their times. options: {settings, areas, fixedCamera, cuts}.
 * cuts: [[start, end]] of time known to be unmeasured even where samples are close together, such as a dropped live frame.
 * Nothing is joined across a cut: no stay, no crossing and no movement.
 * Returns entries for the context timeline, each naming the entries it was worked out from.
 */
export function findPatterns(frames, seconds, {settings = defaultSettings, areas = [], fixedCamera = false, trackName = String, cuts = [], shifts = []} = {}) {
  // shifts: [[start, end]] where the picture itself moved. Positions before and after one cannot be compared.
  const shifted = (a, b) => shifts.some(([x, y]) => x < b + 1e-6 && y > a - 1e-6);
  checkSettings(settings);
  for (const area of areas) { const problem = checkArea(area); if (problem) throw Error(problem); }
  const gap = settings.max_gap_seconds, settle = settings.settle_seconds, entries = [];
  const joined = (a, b) => atLeast(gap, b - a) && !cuts.some(([from, to]) => from < b - 1e-9 && to > a + 1e-9);
  const tracks = new Map(), pairs = new Map(), crowded = [];
  frames.forEach((frame, i) => {
    const people = [];
    for (const d of frame.detections) {
      if (!Number.isInteger(d.track)) continue;
      const [x, y, w, h] = d.box, at = {i, t:seconds[i], x:x + w / 2, y:y + h / 2, box:d.box};
      if (!tracks.has(d.track)) tracks.set(d.track, {label:d.label, seen:[]});
      tracks.get(d.track).seen.push(at);
      if (d.label === 'person') people.push({track:d.track, x:at.x * frame.width, y:at.y * frame.height, h:h * frame.height});
    }
    if (people.length > MAX_PEOPLE_COMPARED) { crowded.push(i); return; }
    people.sort((a, b) => a.track - b.track);
    people.forEach((a, n) => people.slice(n + 1).forEach(b => {
      const key = `${a.track}-${b.track}`;
      if (!pairs.has(key)) pairs.set(key, {tracks:[a.track, b.track], seen:[]});
      pairs.get(key).seen.push({i, t:seconds[i], on:Math.hypot(a.x - b.x, a.y - b.y) <= settings.near_heights * (a.h + b.h) / 2 &&
        Math.max(a.h, b.h) <= SIZE_RATIO * Math.min(a.h, b.h)});
    }));
  });
  const put = (entry, a, b = a) => { entries.push({...entry, start:a.t, end:b.t, sample:a.i}); return entry.id; };

  for (const [track, {label, seen}] of tracks) {
    const who = `${label} #${trackName(track)}`, basis = [`track-${track}`];
    areas.forEach((area, n) => {
      if (area.labels && !area.labels.includes(label)) return;
      const [x, y, w, h] = area.rect, common = {channel:'areas', track, class:label, area:area.name};
      const list = stays(seen.map(s => ({i:s.i, t:s.t, on:s.x >= x && s.x <= x + w && s.y >= y && s.y <= y + h})), seconds, {gap, settle, joined});
      let chain = []; // Visits joined by observed returns.
      const finish = () => {
        if (chain.length > 1) put({...common, id:`return-${track}-${n + 1}-${chain[0].number}`, kind:'return', label:`${who} came back to ${area.name}`,
          // The time outside is not part of it.
          visits:chain.length, segments:chain.map(v => [v.start.t, v.end.t]), refs:chain.map(v => v.id)}, chain[0].start, chain.at(-1).end);
        chain = [];
      };
      list.forEach((stay, k) => {
        const id = `visit-${track}-${n + 1}-${k + 1}`;
        put({...common, id, kind:'visit', label:`${who} in ${area.name}`, began:stay.began, ended:stay.ended, samples_missed:stay.missed, refs:basis}, stay.start, stay.end);
        if (stay.began === 'entered') put({...common, id:id.replace('visit', 'enter'), kind:'enter', label:`${who} entered ${area.name}`, refs:[id]}, stay.start);
        if (stay.ended === 'left') {
          const out = seen[seen.findIndex(s => s.i === stay.end.i) + 1];
          put({...common, id:id.replace('visit', 'exit'), kind:'exit', label:`${who} left ${area.name}`, refs:[id]}, out);
        }
        const last = chain.at(-1);
        if (!last || last.ended !== 'left' || stay.began !== 'entered' || !atLeast(stay.start.t - last.end.t, settings.away_seconds)) finish();
        chain.push({...stay, id, number:k + 1});
      });
      finish();
    });
    if (fixedCamera) {
      // Split at every break, then follow each axis on its own.
      const pieces = [];
      for (const s of seen) { if (shifted(s.t, s.t)) continue; const piece = pieces.at(-1); if (piece && joined(piece.at(-1).t, s.t) && !shifted(piece.at(-1).t, s.t)) piece.push(s); else pieces.push([s]); }
      let n = 0;
      for (const piece of pieces) for (const [axis, key] of [['h', 'x'], ['v', 'y']])
        for (const leg of legs(piece.map(s => ({...s, v:s[key]})), settings.travel_share)) {
          const [kind, words] = way[axis][leg.way];
          put({id:`travel-${track}-${++n}`, channel:'travel', kind, label:`${who} moved ${words}`, track, class:label,
            distance_share:Math.round(leg.share * 1e4) / 1e4, refs:basis}, leg.from, leg.to);
        }
    }
  }
  if (fixedCamera) objectEvents({frames, seconds, tracks, settings, joined, put, trackName, shifted});
  for (const {tracks:[a, b], seen} of pairs.values())
    stays(seen, seconds, {gap, settle, joined}).filter(s => atLeast(s.end.t - s.start.t, settings.near_seconds)).forEach((s, k) =>
      put({id:`near-${a}-${b}-${k + 1}`, channel:'near', kind:'near', label:`person #${trackName(a)} and person #${trackName(b)} near each other`, class:'person', tracks:[a, b],
        began:s.began === 'entered' ? 'came-near' : 'first-seen', ended:s.ended === 'left' ? 'moved-apart' : s.ended, samples_missed:s.missed,
        refs:[`track-${a}`, `track-${b}`]}, s.start, s.end));

  entries.sort((a, b) => a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : 1));
  // A list this long is noise. Keep the earliest and say where it stops.
  const full = entries.length > MAX_PATTERNS ? entries[MAX_PATTERNS].start : null;
  let kept = full === null ? entries : entries.filter(e => e.start < full);
  const ids = new Set(kept.map(e => e.id));
  kept = kept.filter(e => e.refs.every(id => id.startsWith('track-') || ids.has(id)));
  // Time without a picture often enough is not measured for patterns.
  const breaks = []; for (let i = 1; i < seconds.length; i++) if (!joined(seconds[i - 1], seconds[i])) breaks.push([seconds[i - 1], seconds[i]]);
  const busy = crowded.map(i => [seconds[i], seconds[i + 1] ?? seconds[i] + 1e-3]);
  return {entries:kept, omitted:entries.length - kept.length, full, breaks, crowded:busy};
}

const overlap = ([ax, ay, aw, ah], [bx, by, bw, bh]) => Math.max(0, Math.min(ax + aw, bx + bw) - Math.max(ax, bx)) * Math.max(0, Math.min(ay + ah, by + bh) - Math.max(ay, by));
const iou = (a, b) => { const both = overlap(a, b); return both / (a[2] * a[3] + b[2] * b[3] - both); };
const length = t => `${Math.round(t)} seconds`;

// Objects with people, and vehicles that stop. Needs a camera that does not move: "standing still"
// and "its place" are positions in the picture. Describes what was seen and nothing more.
function objectEvents({frames, seconds, tracks, settings, joined, put, trackName, shifted}) {
  const still = settings.still_share, alone = settings.alone_seconds;
  const people = frames.map(f => f.detections.filter(d => d.label === 'person' && Number.isInteger(d.track)));
  // Person tracks beside a box in one picture: boxes touching, or centers within the beside distance in pixels.
  const beside = (i, box) => people[i].filter(p => {
    if (overlap(p.box, box) > 0) return true;
    const f = frames[i], dx = (p.box[0] + p.box[2] / 2 - box[0] - box[2] / 2) * f.width, dy = (p.box[1] + p.box[3] / 2 - box[1] - box[3] / 2) * f.height;
    return Math.hypot(dx, dy) <= settings.beside_heights * p.box[3] * f.height;
  }).map(p => p.track);
  const unbroken = (a, b) => joined(a.t, b.t) && !shifted(a.t, b.t);
  const moved = (a, b, share) => Math.abs(a.x - b.x) > share || Math.abs(a.y - b.y) > share;

  for (const [track, {label, seen}] of tracks) {
    if (label === 'person') continue;
    const who = `${label} #${trackName(track)}`, basis = `track-${track}`;
    if (VEHICLES.includes(label)) {
      // Runs where the center stays within the standing-still distance of where the run began.
      let n = 0;
      for (let a = 0; a < seen.length;) {
        let b = a;
        while (b + 1 < seen.length && unbroken(seen[b], seen[b + 1]) && !moved(seen[a], seen[b + 1], still)) b++;
        if (atLeast(seen[b].t - seen[a].t, settings.stop_seconds)) {
          // Seen arriving: an earlier sample, with no break since, farther away than twice the standing-still distance.
          let arrived = false;
          for (let k = a - 1; k >= 0 && unbroken(seen[k], seen[k + 1]); k--) if (moved(seen[k], seen[a], still * 2)) { arrived = true; break; }
          let left = null;
          for (let k = b + 1; k < seen.length && unbroken(seen[k - 1], seen[k]); k++) if (moved(seen[k], seen[a], still * 2)) { left = seen[k]; break; }
          if (left) put({id:`vehicle-stop-${track}-${++n}`, channel:'vehicles', kind:'vehicle-stop', track, class:label, began:arrived ? 'stopped' : 'first-seen', moved_seconds:left.t,
            label:arrived ? `${who} stopped for ${length(seen[b].t - seen[a].t)}, then moved` : `${who} was standing still when first seen, for ${length(seen[b].t - seen[a].t)}, then moved`,
            refs:[basis]}, seen[a], seen[b]);
        }
        a = b + 1;
      }
      continue;
    }

    const near = seen.map(s => beside(s.i, s.box));
    // Stretches in view, standing still, with no person box beside it, for at least the time set.
    const runs = [];
    for (let a = 0; a < seen.length;) {
      if (near[a].length) { a++; continue; }
      let b = a;
      while (b + 1 < seen.length && !near[b + 1].length && unbroken(seen[b], seen[b + 1]) && !moved(seen[a], seen[b + 1], still)) b++;
      if (atLeast(seen[b].t - seen[a].t, alone)) runs.push([a, b]);
      a = b + 1;
    }
    // A tracker numbers a box only after it has seen it a few times. Boxes of its kind at its place in the pictures just
    // before, not yet numbered, are this object's own first pictures, so its arrival is the first of them.
    let arrival = seen[0].i, place = seen[0].box;
    while (arrival > 0 && joined(seconds[arrival - 1], seconds[arrival]) && !shifted(seconds[arrival - 1], seconds[arrival])) {
      const own = frames[arrival - 1].detections.find(d => d.label === label && !Number.isInteger(d.track) && iou(d.box, place) >= PLACE_IOU);
      if (!own) break;
      arrival--; place = own.box;
    }
    // Arrived with a person: its first picture has a person beside it, and the picture just before was checked and did not show it.
    const company0 = beside(arrival, place), at = seconds[arrival];
    const checkedBefore = arrival > 0 && joined(seconds[arrival - 1], at) && !shifted(seconds[arrival - 1], at);
    // No earlier picture that showed its place, as far back as the time set, may already show a box of its kind there:
    // that would be the same object, with a new number after being hidden or after its box flickered.
    let wasThere = false;
    for (let i = arrival - 1; i >= 0 && joined(seconds[i], seconds[i + 1]) && !shifted(seconds[i], seconds[i + 1]); i--) {
      if (frames[i].detections.some(d => d.label === label && iou(d.box, place) >= PLACE_IOU)) { wasThere = true; break; }
      if (people[i].some(p => overlap(p.box, place) > 0)) continue; // The place is hidden; nothing is known about it.
      if (atLeast(at - seconds[i], alone)) break;
    }
    // Arrival and the time on its own must be one unbroken stretch: a run after a cut or a shift of the picture is not evidence about this arrival.
    let firstEnd = 0; while (firstEnd + 1 < seen.length && unbroken(seen[firstEnd], seen[firstEnd + 1])) firstEnd++;
    let lastStart = seen.length - 1; while (lastStart > 0 && unbroken(seen[lastStart - 1], seen[lastStart])) lastStart--;
    const stayed = runs.find(([a]) => a <= firstEnd);
    if (company0.length && checkedBefore && !wasThere && stayed) {
      const [a, b] = stayed, withTracks = company0;
      put({id:`object-stays-${track}`, channel:'together', kind:'object-stays', track, tracks:withTracks, class:label, arrived_seconds:at,
        label:`${who} came into view beside ${withTracks.map(t => `person #${trackName(t)}`).join(' and ')} at ${clockText(at)} and stayed in view for ${length(seen[b].t - seen[a].t)} with no person beside it`,
        refs:[basis, ...withTracks.map(t => `track-${t}`)]}, seen[a], seen[b]);
    }
    // Left with a person: it had been on its own, its track ended beside a person, and its place was then in view without it.
    const last = seen.at(-1), company = near.at(-1);
    if (company.length && runs.some(([a, b]) => b < seen.length - 1 && a >= lastStart)) {
      // The place must be in view without it for the time set in one go. Time while a person covers the place is not counted,
      // and two glimpses either side of it are not added together.
      let from = null, to = null, there = false, open = null;
      for (let i = last.i + 1; i < frames.length && joined(seconds[i - 1], seconds[i]) && !shifted(seconds[i - 1], seconds[i]); i++) {
        if (frames[i].detections.some(d => d.label === label && iou(d.box, last.box) >= PLACE_IOU)) { there = true; break; }
        if (people[i].some(p => overlap(p.box, last.box) > 0)) { open = null; continue; } // The place is hidden; nothing is known about it.
        open ??= i;
        if (from === null ? atLeast(seconds[i] - seconds[open], alone) : open === from) { from = open; to = i; }
      }
      if (!there && from !== null)
        put({id:`object-leaves-${track}`, channel:'together', kind:'object-leaves', track, tracks:company, class:label, place:last.box, checked_until_seconds:seconds[to],
          label:`${who} was last seen beside ${company.map(t => `person #${trackName(t)}`).join(' and ')}. Its place was then in view for ${length(seconds[to] - seconds[from])} without it`,
          refs:[basis, ...company.map(t => `track-${t}`)]}, last);
    }
  }
}
const clockText = t => { const tenths = Math.round(t * 10); return `${Math.floor(tenths / 600)}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`; };
