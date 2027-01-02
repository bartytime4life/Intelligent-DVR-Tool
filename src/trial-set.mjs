// Several checked recordings read together. It takes the worksheets a person marked (trial.mjs), one
// for each recording, and counts their marks by kind of entry and by a label the person gives each
// recording, such as day, night or rain. Counts and sample sizes only: a range appears only from
// 30 clear marks for a kind, and nothing here is a measure of how the system performs in general.
import { checkWorksheet, groupLabel, trialGroups } from './trial.mjs';

export const TRIAL_SET_SCHEMA = 'intelligent-dvr.trial-set-report.v1';
export const TRIAL_SET_METHOD = 'combined-marks-v1';
export const MAX_RECORDINGS = 12, MAX_LABEL = 40, RANGE_FROM = 30;
const ORDER = [...trialGroups.map(g => g.id), 'quiet', 'unmeasured'];
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Settings whose value is a shortest time, for the kind of entry they decide. The time an entry lasted is in the worksheet.
export const trialThresholds = [
  {id:'near_seconds', group:'near', label:'Time near', unit:'seconds'},
  {id:'stop_seconds', group:'vehicle-stop', label:'Vehicle stop', unit:'seconds'},
];

// Wilson score interval for a share, as whole percentages.
function interval(right, n) {
  const z = 1.96, p = right / n, d = 1 + z * z / n, mid = (p + z * z / (2 * n)) / d, half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return [Math.max(0, Math.round((mid - half) * 100)), Math.min(100, Math.round((mid + half) * 100))];
}
const tally = items => {
  const count = mark => items.filter(i => i.mark === mark).length, right = count('right'), wrong = count('wrong'), unclear = count('unclear');
  return {sampled:items.length, marked:right + wrong + unclear, right, wrong, unclear};
};

/** Checks the worksheets and their labels. sheets: [{worksheet, label}]. A recording may appear once. */
export function checkTrialSet(sheets) {
  if (!Array.isArray(sheets) || sheets.length < 2 || sheets.length > MAX_RECORDINGS) throw Error(`Choose 2 to ${MAX_RECORDINGS} worksheets, one for each recording.`);
  const seen = new Set();
  return sheets.map((s, n) => {
    const worksheet = checkWorksheet(s.worksheet), sha = worksheet.recording.sha256;
    if (seen.has(sha)) throw Error('Two of these worksheets are for the same recording. Use one worksheet for each recording.');
    seen.add(sha);
    const label = typeof s.label === 'string' ? s.label.trim().replace(/\s+/g, ' ') : '';
    if (label.length > MAX_LABEL) throw Error(`A label can have up to ${MAX_LABEL} characters.`);
    return {worksheet, label:label || 'no label', number:n + 1};
  });
}

/** One combined report. Kinds with the most wrong and unclear marks come first. */
export function combineTrials(sheets) {
  const set = checkTrialSet(sheets), labels = [...new Set(set.map(s => s.label))];
  const items = set.flatMap(s => s.worksheet.items.map(i => ({...i, label_of_recording:s.label, recording:s.number})));
  const rows = [];
  for (const id of ORDER) {
    const own = items.filter(i => i.group === id); if (!own.length) continue;
    const t = tally(own), clear = t.right + t.wrong, from = new Set(own.map(i => i.recording)).size;
    const of = `${t.marked} of ${t.sampled} sampled marked, from ${plural(from, 'recording')}`;
    let text;
    if (!t.marked) text = `${groupLabel(id)}: none of the ${t.sampled} sampled marked yet.`;
    else if (id === 'quiet') text = `${groupLabel(id)}: ${t.right} of ${t.marked} watched were free of people and objects, ${t.wrong} had something the timeline did not list, ${t.unclear} unclear (${of}).`;
    else if (id === 'unmeasured') text = `${groupLabel(id)}: ${t.wrong} of ${t.marked} watched had a person or object in them, ${t.right} did not, ${t.unclear} unclear (${of}). These are not errors; they show what the unmeasured time may hold.`;
    else text = `${groupLabel(id)}: ${t.right} right, ${t.wrong} wrong, ${t.unclear} unclear (${of}).`;
    const range = clear >= RANGE_FROM && id !== 'unmeasured' ? interval(t.right, clear) : null;
    if (range) text += ` With ${clear} clear marks, entries like these in these recordings are right somewhere between ${range[0]}% and ${range[1]}% of the time.`;
    else if (t.marked && id !== 'unmeasured') text += ` ${clear} clear ${clear === 1 ? 'mark is' : 'marks are'} too few to say more than the counts.`;
    rows.push({group:id, label:groupLabel(id), ...t, recordings:from, range_percent:range, text,
      // The same counts for each label. A label never gets a range of its own unless it has 30 clear marks too.
      by_label:labels.flatMap(label => {
        const part = own.filter(i => i.label_of_recording === label); if (!part.length) return [];
        const p = tally(part), c = p.right + p.wrong;
        return [{label, ...p, range_percent:c >= RANGE_FROM && id !== 'unmeasured' ? interval(p.right, c) : null}];
      })});
  }
  // Unmeasured stretches are not errors, so they never lead the list.
  const trouble = r => r.group === 'unmeasured' ? -1 : r.wrong + r.unclear;
  rows.sort((a, b) => trouble(b) - trouble(a) || b.wrong - a.wrong || ORDER.indexOf(a.group) - ORDER.indexOf(b.group));
  const total = tally(items);
  return {
    schema:TRIAL_SET_SCHEMA, method:TRIAL_SET_METHOD, qualification:'HOLD', review_required:true,
    recordings:set.map(s => ({number:s.number, label:s.label, sha256:s.worksheet.recording.sha256, extent_seconds:s.worksheet.recording.extent_seconds, seed:s.worksheet.seed, ...tally(s.worksheet.items)})),
    labels, sampled:total.sampled, marked:total.marked, complete:total.marked === total.sampled, rows,
    notes:[
      `${total.marked} of ${total.sampled} sampled items are marked, from ${plural(set.length, 'recording')}.`,
      'Kinds with the most wrong and unclear marks come first. That is where to look next; it is not a ranking of what matters most.',
      'These are counts from small samples of a few recordings, marked by one person. They describe these recordings. They are not a measure of how well the system works in general, and field acceptance stays on HOLD.',
      'A label such as day or night is what you called the recording. A difference between labels from a handful of marks can be chance.',
      'Unclear marks are left out of any range. Many unclear marks mean the video itself does not settle the question.',
    ],
  };
}

/**
 * How the marks for one kind would have come out had one shortest-time setting been higher.
 * Only entries that were sampled and marked right or wrong are counted, by the time each lasted.
 * A guide, not a result: a lower setting would list entries nobody sampled, so nothing is said about it.
 */
export function whatIf(sheets, thresholdId, values) {
  const threshold = trialThresholds.find(t => t.id === thresholdId);
  if (!threshold) throw Error('Choose one of the listed settings.');
  if (!Array.isArray(values) || !values.length || values.length > 12 || !values.every(v => Number.isFinite(v) && v >= 0 && v <= 3600)) throw Error('Give up to 12 settings, each from 0 to 3600 seconds.');
  const items = checkTrialSet(sheets).flatMap(s => s.worksheet.items).filter(i => i.group === threshold.group && (i.mark === 'right' || i.mark === 'wrong'));
  const shortest = items.length ? Math.min(...items.map(i => i.end - i.start)) : null;
  const rows = [...new Set(values)].sort((a, b) => a - b).map(value => {
    // Below the shortest sampled entry the sample cannot speak: entries that short were never listed, so never sampled.
    if (shortest === null) return {value, known:false, text:`At ${value} ${threshold.unit}: not known. No entry of this kind was sampled and marked right or wrong.`};
    if (value < shortest - 1e-6) return {value, known:false, text:`At ${value} ${threshold.unit}: not known. No sampled entry is that short, so the sample cannot say what a lower setting would list.`};
    const kept = items.filter(i => i.end - i.start >= value - 1e-6), gone = items.filter(i => i.end - i.start < value - 1e-6);
    const count = (list, mark) => list.filter(i => i.mark === mark).length;
    const row = {value, known:true, listed:{right:count(kept, 'right'), wrong:count(kept, 'wrong')}, not_listed:{right:count(gone, 'right'), wrong:count(gone, 'wrong')}};
    return {...row, text:`At ${value} ${threshold.unit}: ${kept.length} of the ${plural(items.length, 'sampled entry').replace('entrys', 'entries')} would still be listed (${row.listed.right} right, ${row.listed.wrong} wrong). ` +
      `${gone.length} would not be listed (${row.not_listed.right} right, ${row.not_listed.wrong} wrong).`};
  });
  return {threshold:threshold.id, label:threshold.label, group:threshold.group, clear_marks:items.length, shortest_sampled_seconds:shortest === null ? null : Math.round(shortest * 10) / 10, rows,
    notes:[
      'A guide, not a result. It only re-counts entries that were sampled and marked, by how long each lasted.',
      'Changing a setting can also change other entries, and a lower setting lists entries that were never sampled. To know, change the setting, analyze again and check a new sample.',
      ...(items.length < RANGE_FROM ? [`${plural(items.length, 'clear mark')} for this kind: too few to choose a setting by.`] : []),
    ]};
}

export function trialSetExport(report, generatedAt = new Date().toISOString()) {
  return JSON.stringify({...report, generated_at:generatedAt}, null, 2);
}
