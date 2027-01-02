import { clock, contextAt } from './context-timeline.mjs';
import { soundKinds } from './sound.mjs';

// Find and ask over one context timeline. Fixed rules only: a question is read by a
// small fixed grammar, turned into a filter, and answered by counting the entries the
// timeline already lists. No language model reads the question or writes the answer.
// Anything the grammar cannot read is refused rather than guessed.
export const SEARCH_METHOD = 'fixed-grammar-v1';
export const MAX_QUESTION = 200;

const finite = Number.isFinite;
const plural = (n, [one, many]) => `${n} ${n === 1 ? one : many}`;
const list = words => words.length < 3 ? words.join(' and ') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
const found = e => e.kind !== 'measured' && e.kind !== 'not-measured';
const span = e => e.end - e.start;
export function seconds(value) {
  const s = Math.round(value * 10) / 10;
  return s < 60 ? `${s % 1 ? s.toFixed(1) : s} ${s === 1 ? 'second' : 'seconds'}` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
}

// What a search can ask for. `channels` says where to look for "was this measured?".
export const groups = [
  {id:'objects', label:'People and objects', noun:['track', 'tracks'], test:e => e.channel === 'objects' && (e.kind === 'track' || e.kind === 'sighting'), channels:() => ['objects']},
  {id:'rule', label:'Rule observations', noun:['rule observation', 'rule observations'], test:e => e.kind === 'rule', channels:() => ['objects']},
  {id:'enter', label:'Entries into an area', noun:['entry', 'entries'], test:e => e.kind === 'enter', channels:() => ['areas']},
  {id:'exit', label:'Exits from an area', noun:['exit', 'exits'], test:e => e.kind === 'exit', channels:() => ['areas']},
  {id:'visit', label:'Time in an area', noun:['stay in an area', 'stays in an area'], test:e => e.kind === 'visit', channels:() => ['areas']},
  {id:'return', label:'Returns to an area', noun:['return', 'returns'], test:e => e.kind === 'return', channels:() => ['areas']},
  {id:'stay', label:'Stays (in view or in an area)', noun:['stay', 'stays'], test:e => e.kind === 'visit' || (e.channel === 'objects' && (e.kind === 'track' || e.kind === 'sighting')), channels:r => r.patterns?.areas.length ? ['objects', 'areas'] : ['objects']},
  {id:'travel', label:'Direction of travel', noun:['movement across the picture', 'movements across the picture'], test:e => e.channel === 'travel' && found(e), channels:() => ['travel']},
  {id:'near', label:'People near each other', noun:['time near each other', 'times near each other'], test:e => e.kind === 'near', channels:() => ['near']},
  {id:'together', label:'Objects with people', noun:['object entry', 'object entries'], test:e => e.channel === 'together' && found(e), channels:() => ['together']},
  {id:'vehicles', label:'Vehicles stopping', noun:['vehicle stop', 'vehicle stops'], test:e => e.kind === 'vehicle-stop', channels:() => ['vehicles']},
  {id:'picture', label:'Picture health', noun:['picture health entry', 'picture health entries'], test:e => e.channel === 'picture' && found(e), channels:() => ['picture']},
  {id:'clock', label:'Printed clock', noun:['change of the printed clock', 'changes of the printed clock'], test:e => ['clock-jump', 'clock-stop'].includes(e.kind), channels:() => ['clock']},
  {id:'speech', label:'Speech', noun:['stretch of speech', 'stretches of speech'], test:e => e.kind === 'speech', channels:() => ['speech']},
  {id:'sounds', label:'Sounds', noun:['listed sound', 'listed sounds'], test:e => e.channel === 'sounds' && found(e), channels:() => ['sounds']},
  {id:'heard', label:'Anything heard', noun:['thing heard', 'things heard'], test:e => ['speech', 'sounds', 'loud'].includes(e.channel) && found(e), channels:() => ['speech', 'sounds', 'loud']},
  {id:'loud', label:'Sudden loud moments', noun:['sudden loud moment', 'sudden loud moments'], test:e => e.kind === 'loud', channels:() => ['loud']},
  {id:'movement', label:'Body movement', noun:['movement entry', 'movement entries'], test:e => found(e) && (['mouth', 'arms', 'posture'].includes(e.channel) || e.channel.startsWith('person-')),
    channels:r => r.channels.map(c => c.id).filter(id => ['mouth', 'arms', 'posture'].includes(id) || id.startsWith('person-'))},
  {id:'gap', label:'Not measured', noun:['stretch that was not measured', 'stretches that were not measured'], test:e => e.kind === 'not-measured', channels:() => []},
];
const groupOf = id => groups.find(g => g.id === id);
export const emptyQuery = {group:null, label:null, area:null, track:null, way:null, picture:null, sound:null, words:null, from:null, to:null, longer:null, shorter:null};

// Spoken words match whole words in order, whatever the capitals and punctuation.
const spoken = text => ` ${String(text ?? '').toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

/** Entries that match a filter, and what is known about the time the filter covers. */
export function searchTimeline(record, query = {}) {
  const q = {...emptyQuery, ...query}, group = groupOf(q.group ?? (q.words ? 'speech' : null)) ?? null, extent = record.time.extent_seconds;
  if (q.group && !group) throw Error('Unknown kind of entry.');
  const entries = record.entries.filter(e => (group ? group.test(e) : found(e)) &&
    (!q.label || e.class === q.label) && (!q.area || e.area === q.area) && (!q.way || e.kind === `travel-${q.way}` || e.kind === q.way) && (!q.picture || e.kind === `picture-${q.picture}` || (q.picture === 'moved' && e.kind === 'picture-changed')) &&
    (!q.sound || e.kind === `sound-${q.sound}`) && (!q.words || (e.kind === 'speech' && spoken(e.words).includes(spoken(q.words)))) &&
    (q.track === null || e.track === q.track || e.tracks?.includes(q.track) || e.channel === `person-${q.track}`) &&
    (q.from === null || e.start >= q.from - 1e-6) && (q.to === null || e.start <= q.to + 1e-6) &&
    (q.longer === null || span(e) > q.longer) && (q.shorter === null || span(e) < q.shorter))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  // Was the time asked about measured at all, for the kind asked about?
  const from = q.from ?? 0, to = Math.min(q.to ?? extent, extent), channels = group ? group.channels(record) : ['objects'];
  const known = new Set(record.channels.map(c => c.id)), missing = channels.filter(c => !known.has(c));
  const inRange = e => e.end > from - 1e-6 && e.start < to + 1e-6 && (e.end > e.start ? e.end > from && e.start < to : true);
  const looked = record.entries.filter(e => e.kind === 'measured' && channels.includes(e.channel) && inRange(e));
  const blind = record.entries.filter(e => e.kind === 'not-measured' && channels.includes(e.channel) && inRange(e));
  const unmeasured = channels.length ? Math.max(...channels.map(c => blind.filter(e => e.channel === c).reduce((n, e) => n + Math.max(0, Math.min(e.end, to) - Math.max(e.start, from)), 0)), 0) : 0;
  const reason = blind.map(e => e.label.match(/\(([^)]*)\)\s*$/)?.[1]).find(Boolean) ?? null;
  return {query:q, entries, coverage:{channels, missing, measured:looked.map(e => e.id), gaps:blind.map(e => e.id), unmeasured_seconds:Math.round(unmeasured * 10) / 10,
    // A kind with no row in this timeline, such as body movement on a live camera, was not measured. It is never an empty answer.
    none:group?.id !== 'gap' && (channels.length === 0 || missing.length === channels.length || !looked.length), reason}};
}

/** The filter in plain words, so the person can see how a question was read. */
export function describeQuery(record, query) {
  const q = {...emptyQuery, ...query}, group = q.group ? groupOf(q.group) : null, parts = [group ? group.label.toLowerCase() : 'every kind of entry'];
  if (q.label) parts.push(`of “${q.label}”`);
  if (q.way) parts.push(`toward screen ${q.way}`);
  if (q.picture) parts.push({dark:'dark', covered:'covered or blank', frozen:'not changing', moved:'shifted or changed everywhere'}[q.picture]);
  if (q.sound) parts.push(`of “${soundKinds[q.sound].toLowerCase()}”`);
  if (q.words) parts.push(`with the words “${q.words}”`);
  if (q.area) parts.push(`at ${q.area}`);
  if (q.track !== null) parts.push(`for track #${q.track}`);
  if (q.from !== null && q.to !== null) parts.push(`starting from ${clock(q.from)} to ${clock(q.to)}`);
  else if (q.from !== null) parts.push(`starting at or after ${clock(q.from)}`);
  else if (q.to !== null) parts.push(`starting at or before ${clock(q.to)}`);
  if (q.longer !== null) parts.push(`lasting longer than ${seconds(q.longer)}`);
  if (q.shorter !== null) parts.push(`lasting less than ${seconds(q.shorter)}`);
  return parts.join(', ');
}

// ---- Reading a typed question -------------------------------------------------

// Things the record cannot know. Checked first, so such a question is never half-answered.
const outside = [
  [/\b(why|reason|because|intend\w*|intent\w*|purpose|motive|trying|plan(ning|ned)?|want(s|ed)?|mean(s|t)? to)\b/, 'why anyone did something. It lists what was in view, not reasons or intent'],
  [/\b(emotion\w*|feel\w*|mood|angry|anger|upset|happy|sad|afraid|scared|nervous|anxious|calm|aggressive|hostile|threat\w*)\b/, 'how anyone felt. Movements do not show emotion'],
  [/\b(who (is|was|are|were) (this|that|he|she|they|it|the|person|track|#)|name[ds]?|identit\w*|identif\w*|recogni[sz]e\w*|face|faces|same person|age|gender|race|ethnic\w*|man|woman|men|women|boy|girl|child\w*|employee|staff|customer|stranger|intruder|visitor)\b/, 'who anyone is or what kind of person they are. A track number is not an identity'],
  [/\b(say|says|said|saying|speak\w*|spoke\w*|talk\w*|word|words|hear\w*|heard|sound\w*|audio|voice\w*|shout\w*|lip\w*|conversation)\b/, 'what anyone said or what was heard. Nobody has listened to this recording here, and mouth movement does not show speech. Use Listen to this recording under Sound first'],
  [/\b(ill|sick|drunk|injur\w*|hurt|health\w*|medical|tired|limp\w*|disab\w*)\b/, 'anyone’s health or condition'],
  [/\b(suspicious\w*|steal\w*|stole\w*|theft|thie\w+|abandon\w*|misplac\w*|loiter\w*|lying|lie[ds]?|decei\w*|decepti\w*|dangerous|crim\w*|trespass\w*|break.?in|burglar\w*|guilty|innocent|normal|unusual|strange|wrong)\b/, 'whether anything was wrong, suspicious or against a rule of yours. It describes what was seen and leaves that judgement to you'],
];

// Questions about sound, read only when the timeline has sound rows.
const voices = /\b(who|whose|which (person|track)|what (person|track))\b[^“”"]*\b(sa(y|ys|id|ying)|sp(eak|eaks|eaking|oke|oken)|talk(s|ed|ing)?|shout(s|ed|ing)?|heard|voices?)\b/;
const soundWords = [
  ['alarm', /\b(smoke |fire |car )?(alarms?|buzzers?|beep\w*)\b/], ['siren', /\bsirens?\b/], ['dog', /\b(dogs? bark\w*|bark(s|ed|ing)?|dogs?)\b/],
  ['glass', /\b(glass( break\w*| shatter\w*)?|break\w* glass|shatter\w*)\b/], ['shouting', /\b(shout\w*|yell\w*|scream\w*)\b/], ['horn', /\b((car |vehicle )?horns?|honk\w*)\b/],
  ['bang', /\b(bangs?|banging|thuds?|slams?|slammed|explosions?|gun ?shots?|shots?|fireworks?)\b/], ['knock', /\b(knock\w*|door ?bells?)\b/], ['baby', /\b(bab(y|ies)( cry\w*| cries)?|crying)\b/],
];
const aboutSound = /\b(hear\w*|heard|sounds?|audio|noises?|listen\w*)\b/;

const unit = {s:1, sec:1, secs:1, second:1, seconds:1, m:60, min:60, mins:60, minute:60, minutes:60, h:3600, hr:3600, hrs:3600, hour:3600, hours:3600};
const CLOCK = String.raw`(\d{1,3}:\d{2}(?::\d{2})?(?:\.\d+)?)`, LENGTH = String.raw`(\d+(?:\.\d+)?)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)\b`;
/** "2:05", "1:02:03" or plain seconds, as seconds. Null when it is not a time. */
export function readTime(text) {
  const t = String(text ?? '').trim();
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  return /^\d{1,3}:\d{2}(:\d{2})?(\.\d+)?$/.test(t) ? clockSeconds(t) : null;
}
function clockSeconds(text) {
  const parts = text.split(':').map(Number);
  if (parts.slice(1).some(p => p >= 60)) return null;
  return parts.reduce((total, p) => total * 60 + p, 0);
}
// A point in time: "2:00", or a length counted from the start such as "90 seconds".
const MOMENT = `(?:${CLOCK}|${LENGTH})`;
const moment = (m, i) => m[i] !== undefined ? clockSeconds(m[i]) : Number(m[i + 1]) * unit[m[i + 2]];

const kindWords = [
  ['clock', /\b(the )?(printed )?clock( (jump\w*|stop\w*|stood|stands?|chang\w*))?( still)?\b/],
  ['travel', /\b(mov(ed|es|ing)|walk(s|ed|ing)?|going|went|head(ed|ing)?)\s+(to(ward)?s?\s+)?(the\s+)?(screen\s+)?(left|right|up|down)\b/],
  ['gap', /\b(not measured|unmeasured|gaps?|missing|not checked|blind)\b/],
  ['picture', /\b(picture health|camera (moved|shifted|move|shift)|picture (moved|shifted|dark|frozen|covered|blank)|dark|frozen|covered|zoom(ed)?)\b/],
  ['vehicles', /\b(vehicles? (stop\w*|park\w*)|stopp?(ed|ing|s)?|parked|parking)\b/],
  ['together', /\b(objects? with (people|a person)|left behind|on its own|unattended|objects? (stay\w*|left|gone|missing))\b/],
  ['return', /\b(returns?|returned|returning|came back|come back|comes back|coming back)\b/],
  ['enter', /\b(entr(y|ies)|enters?|entered|entering|went into|go(es)? into|came into|arriv(e|es|ed|als?))\b/],
  ['exit', /\b(exits?|exited|exiting|leaves?|left|leaving|went out|departures?)\b/],
  ['near', /\b(near|close to|together|next to|beside)\b/],
  ['rule', /\b(rules?|alerts?|observations?|alarms?)\b/],
  ['travel', /\b(direction|travel\w*|moved|moving|heading|headed|walk(s|ed|ing)? (left|right|up|down)|toward\w*)\b/],
  ['movement', /\b(wrists?|arms?|reach\w*|stand\w*|stood|seated|sit|sits|sitting|sat|posture|mouth|body movement)\b(\s+raised)?/],
  ['stay', /\b(stay(s|ed|ing)?|wait(s|ed|ing)?|remain(s|ed|ing)?|dwell\w*|linger\w*)\b/],
  ['visit', /\b(time in|times? inside|visits?|visited|inside)\b/],
  ['objects', /\b(tracks?|people|persons?|anyone|anybody|someone|somebody|objects?|things?|boxes|box|in view|seen|appear\w*|sighting\w*|present)\b/],
];
const filler = new Set(('a an the of in into to from at on for and or any all every each there here is are was were be been did do does has have had it that this these those then than with by as ' +
  'show list find give me tell which what when where how many much long often count number times time total first last earliest latest longest shortest ever happen happened happens ' +
  'please recording video timeline entries entry after before between until since starting started start during while more less over under longer shorter least most only just also anything something each other screen picture camera raised').split(' '));

// Words a question about one moment may use besides the moment itself.
const momentWords = new Set('who whats going seen view around visible shown showing see occurred occur'.split(' '));

/**
 * Reads one typed line. Returns {ask, query, at?} when the grammar covers all of it,
 * {outside:text} when it asks for something no measurement here can show, or
 * {unread:[words]} when part of it could not be read. Nothing is guessed.
 */
export function readQuestion(record, text) {
  if (typeof text !== 'string' || !text.trim()) return {unread:[]};
  let rest = ` ${text.slice(0, MAX_QUESTION).toLowerCase().replace(/[“”"’']/g, '').replace(/[?!,;]/g, ' ').replace(/\s+/g, ' ')} `;
  const query = {...emptyQuery}, take = (pattern, use) => { const m = rest.match(pattern); if (m) { rest = rest.replace(m[0], ' '); use?.(m); } return Boolean(m); };
  // An area by its own name, longest name first so "Back door" wins over "Door". Taken out first, so a name is never read as anything else.
  const areas = (record.patterns?.areas ?? []).map(a => a.name).sort((a, b) => b.length - a.length);
  for (const name of areas) {
    const escaped = name.toLowerCase().replace(/[“”"’']/g, '').replace(/[?!,;]/g, ' ').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, ' ');
    if (escaped && take(new RegExp(String.raw`(?:\b(?:in|into|to|from|at|inside|of|through)\s+(?:the\s+)?)?(?<![\w])${escaped}(?![\w])`))) { query.area = name; break; }
  }
  const listened = record.channels.some(c => c.id === 'speech');
  if (listened) {
    if (voices.test(rest)) return {outside:'The timeline cannot tell you who was speaking or making a sound. A voice is not tied to anyone.'};
    // Words in quotation marks are looked for as written. Without them, a phrase next to “said”, “mentioned” or “the word” is.
    const quoted = text.match(/[“"”]([^“”"]{1,80})[“"”]/)?.[1], phrase = spoken(quoted).trim();
    if (phrase) {
      const at = rest.indexOf(text.match(/[“"”]([^“”"]{1,80})[“"”]/)[1].toLowerCase().replace(/[’']/g, '').replace(/[?!,;]/g, ' ').replace(/\s+/g, ' ').trim());
      if (at >= 0) rest = `${rest.slice(0, at)} ${rest.slice(at).replace(quoted.toLowerCase().replace(/[’']/g, '').replace(/[?!,;]/g, ' ').replace(/\s+/g, ' ').trim(), ' ')}`.replace(/\s+/g, ' ');
      query.words = phrase; query.group = 'speech';
    } else {
      const time = String.raw`(?=\s+(?:after|before|between|since|until|from|in the first|longer|shorter)\b|\s*$)`;
      const name = m => { const words = spoken(m[1]).trim(); if (words) { query.words = words; query.group = 'speech'; } };
      take(new RegExp(String.raw`\b(?:the )?(?:words?|phrase) (?!(?:is|was|were|are|did|do|said|spoken|heard)\b)(.+?)(?: (?:was|were|is|are|been|get|got))?(?: (?:said|spoken|used|heard|mentioned))?${time}`), name) ||
        take(new RegExp(String.raw`\b(?:when|how (?:many times|often)|where)? ?(?:was|were|is|did anyone say|did someone say|did anybody say|did somebody say|did they say|has anyone said|anyone say|someone say) (?!anything|something|what)(.+?)(?: (?:said|spoken|mentioned))${time}`), name) ||
        take(new RegExp(String.raw`\b(?:did (?:anyone|someone|anybody|somebody|they) (?:say|mention)|has (?:anyone|someone) (?:said|mentioned)|mentions? of|mentioned|said) (?!(?:anything|something|after|before|between|since|until|from|in the first|at)\b)(.+?)${time}`), name);
    }
    if (!query.words) {
      for (const [id, pattern] of soundWords) {
        const clear = !['dog'].includes(id) || aboutSound.test(rest) || /\bbark/.test(rest);
        if (clear && take(pattern)) { query.sound = id; query.group = 'sounds'; break; }
      }
      if (!query.sound) {
        if (take(/\b(sudden )?(loud\w*)( (moments?|sounds?|noises?))?\b/)) query.group = 'loud';
        else if (take(/\b(speech|speak\w*|spoke\w*|talk\w*|conversations?|voices?|say|says|said|saying|transcript)\b/)) query.group = 'speech';
        else if (take(/\b(sounds?|noises?)\b/) || (/\b(hear|heard|listen\w*|audio)\b/.test(rest) && !/\b(at|around) \d/.test(rest))) query.group = /\b(sounds?|noises?)\b/.test(text.toLowerCase()) ? 'sounds' : 'heard';
      }
    }
    if (query.group) { const heard = /\b(hear\w*|heard|audio|listen\w*|sounds?|noises?|said|say|says|spoken|speak\w*|talk\w*|speech|words?|anyone|anybody|someone|somebody|people|they|mention\w*|going off|went off|go off|using|used|like|moments?)\b/; while (take(heard)); }
  }
  for (const [pattern, what] of outside) if (!(listened && what.startsWith('what anyone said')) && pattern.test(rest)) return {outside:`The timeline cannot tell you ${what}.`};

  take(/\bin the first\s+(\d+(?:\.\d+)?)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)\b/, m => { query.to = Number(m[1]) * unit[m[2]]; });
  // What kind of answer is wanted.
  const ask = /\bhow (many|often)\b|\bnumber of\b|\bcount\b/.test(rest) ? 'count' : /\bhow long\b|\btotal time\b/.test(rest) ? 'duration' :
    /\b(first|earliest)\b/.test(rest) ? 'first' : /\b(last|latest)\b/.test(rest) ? 'last' : /\b(longest)\b/.test(rest) ? 'longest' :
    /^ (was|were|is|are|did|does|do|has|have|had) /.test(rest) ? 'yes-no' : /^ who /.test(rest) ? 'who' : 'list';
  take(/^ who /);

  // "What happened at 2:15" asks about one moment, not a range.
  const at = rest.match(new RegExp(String.raw`\b(?:what|anything|who|which)\b.*\b(?:at|around)\s+${MOMENT}`)) ?? rest.match(new RegExp(String.raw`^ (?:at|around)\s+${MOMENT} $`));
  if (at) {
    const t = moment(at, 1);
    if (t === null) return {unread:[at[1]]};
    // A moment question takes no other condition. Anything else in it is reported back, not dropped.
    take(new RegExp(String.raw`\b(?:at|around)\s+${MOMENT}`));
    const extra = rest.split(' ').filter(w => w && !filler.has(w) && !momentWords.has(w) && !(listened && /^hear(d)?$/.test(w)) && !/^[-–.:]+$/.test(w));
    return extra.length ? {unread:extra} : {ask:'at', at:t, query};
  }

  // Durations first, so "longer than 30 seconds" is not read as a time of day.
  const length = (pattern, key) => take(new RegExp(String.raw`\b(?:${pattern})\s+(?:than\s+)?${LENGTH}`), m => { query[key] = Number(m[1]) * unit[m[2]]; });
  length('longer|more|over|at least|exceeding|above', 'longer'); length('shorter|less|under|below|at most|within', 'shorter');
  let bad = null;
  const point = (m, i) => { const t = moment(m, i); if (t === null) bad = m[i]; return t; };
  take(new RegExp(String.raw`\b(?:between|from)\s+${MOMENT}\s+(?:and|to|until|-)\s+${MOMENT}`), m => { query.from = point(m, 1); query.to = point(m, 4); });
  take(new RegExp(String.raw`\b(?:after|since|from|past)\s+${MOMENT}`), m => { query.from = point(m, 1); });
  take(new RegExp(String.raw`\b(?:before|until|up to|by)\s+${MOMENT}`), m => { query.to = point(m, 1); });
  if (bad !== null) return {unread:[bad]};
  if (query.from !== null && query.to !== null && query.to < query.from) return {unread:[`${clock(query.from)} to ${clock(query.to)}`]};

  // A track number, with or without its class in front.
  take(/(?:\b(?:track|person|number|no\.?)\s*#?\s*|#\s*)(\d{1,6})\b/, m => { query.track = Number(m[1]); });
  take(/\b(?:to(?:ward)?s?\s+)?(?:the\s+)?(?:screen\s+)?(left|right)\b(?=.*$)/, m => { if (/\b(mov\w+|walk\w*|going|went|head\w*|direction|travel\w*|toward\w*)\b/.test(rest + m[0])) { query.way = m[1]; query.group = 'travel'; } else rest += ` ${m[1]} `; });
  for (const [kind, pattern] of [['moved', /\b(camera|picture) (moved|shifted|move|shift|turned|zoom(ed)?)\b|\bzoom(ed)?\b/], ['dark', /\b(picture )?(went )?dark\b/], ['frozen', /\b(picture )?(frozen|froze|stuck)\b/], ['covered', /\b(picture |camera |lens )?(covered|blank|blocked)\b/]])
    if (take(pattern)) { query.picture = kind; query.group = 'picture'; break; }
  if (!['speech', 'sounds', 'heard', 'loud'].includes(query.group)) for (const [id, pattern] of kindWords) while (take(pattern)) query.group ??= id;
  // A detector class by its own name, such as "car".
  const labels = [...new Set(record.entries.filter(e => e.class && e.channel === 'objects').map(e => e.class))].sort((a, b) => b.length - a.length);
  for (const label of labels) {
    if (take(new RegExp(String.raw`(?<![\w])${label.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?(?![\w])`))) { query.label = label; query.group ??= 'objects'; break; }
  }
  // A question about people is about the class "person", whether or not any person was detected and whatever kind of entry
  // is asked for. Body movement and unmeasured time have no class of their own, so they are left as they are.
  if (query.label === null && /\b(people|persons?|anyone|anybody|someone|somebody)\b/.test(text.toLowerCase()) && !['movement', 'gap', 'together', 'speech', 'sounds', 'heard', 'loud'].includes(query.group)) query.label = 'person';
  // An area was asked for but nothing more specific: time in that area.
  if (query.area && (!query.group || query.group === 'objects')) query.group = 'visit';
  if (query.area && query.group === 'stay') query.group = 'visit';
  if (ask === 'duration' && query.group === null) query.group = 'objects';

  const unread = rest.split(' ').filter(w => w && !filler.has(w) && !/^[-–.:]+$/.test(w));
  if (unread.length) return {unread};
  if (Object.values(query).every(v => v === null)) return {unread:[]};
  return {ask, query};
}

const examples = 'Try “entries into Door after 2:00”, “stays longer than 30 seconds”, “how many people”, “when was track #3 first seen” or “what happened at 1:30”.';
// What can be named in a question about this record.
function known(record) {
  const labels = [...new Set(record.entries.filter(e => e.class && e.channel === 'objects').map(e => `“${e.class}”`))], areas = (record.patterns?.areas ?? []).map(a => a.name);
  return (labels.length ? `This timeline has ${list(labels.slice(0, 8))}` + (areas.length ? `, and the areas ${list(areas.slice(0, 8))}. ` : '. ') : '');
}
const caveat = 'Not finding something does not show it was absent.';

/**
 * Answers one typed line from the record. kind is 'answer', 'not-measured', 'outside' or 'unread'.
 * An answer or a not-measured reply always names the entries it rests on in `refs`.
 */
export function answerQuestion(record, text) {
  const read = readQuestion(record, text), extent = record.time.extent_seconds;
  if (read.outside) return {kind:'outside', text:`${read.outside} Ask about what was in view, where and for how long.`, refs:[]};
  if (read.unread) return {kind:'unread', refs:[], text:read.unread.length ? `This could not be read: “${read.unread.slice(0, 6).join(' ')}”. Nothing was guessed. ${known(record)}${examples}` : `Type what to find. ${examples}`};

  if (read.ask === 'at') {
    if (read.at > extent + 1e-6) return {kind:'unread', refs:[], text:`The timeline ends at ${clock(extent)}, so there is nothing at ${clock(read.at)}.`};
    const rows = contextAt(record, read.at), hit = rows.filter(r => r.status === 'found'), blind = rows.filter(r => r.status === 'not-measured');
    const cover = kind => record.entries.filter(e => e.kind === kind && read.at >= e.start - 1e-6 && read.at <= e.end + 1e-6);
    const told = hit.map(r => `${r.label}: ${list(r.entries.slice(0, 4).map(e => e.label))}${r.entries.length > 4 ? ` and ${r.entries.length - 4} more` : ''}`);
    const quiet = rows.filter(r => r.status === 'nothing-found').map(r => r.label.toLowerCase());
    const refs = [...hit.flatMap(r => r.entries.map(e => e.id)), ...cover('not-measured').map(e => e.id)];
    return {kind:hit.length || quiet.length ? 'answer' : 'not-measured', at:read.at, refs:refs.length ? refs : cover('measured').map(e => e.id),
      text:`At ${clock(read.at)}: ${told.length ? told.join('. ') + '.' : 'nothing was found.'}` + (quiet.length && told.length ? ` Nothing found for ${list(quiet)}.` : '') +
        (blind.length ? ` Not measured at that moment: ${list(blind.map(r => r.label.toLowerCase()))}.` : '')};
  }

  return answerQuery(record, read.query, read.ask);
}

/** Answers a filter directly, as the filter form does. ask: list, count, duration, first, last, longest, yes-no or who. */
export function answerQuery(record, filter, ask = 'list') {
  const query = {...emptyQuery, ...filter};
  if (query.words && !query.group) query.group = 'speech';
  const extent = record.time.extent_seconds, group = query.group ? groupOf(query.group) : null, readAs = describeQuery(record, query);
  const reply = (kind, text, refs, more = {}) => ({kind, text, refs, query, read:readAs, ...more});
  const asksArea = query.area !== null || ['enter', 'exit', 'visit', 'return'].includes(query.group);
  if (asksArea && !record.patterns) return reply('not-measured', 'Areas are not part of this timeline, so entries, exits and time in an area were not measured.', record.entries.filter(e => e.kind === 'measured' && e.channel === 'objects').map(e => e.id));
  if (query.from !== null && query.from > extent) return reply('unread', `The timeline ends at ${clock(extent)}, so nothing starts after ${clock(query.from)}.`, []);
  const result = searchTimeline(record, query), {entries, coverage} = result;
  if (query.track !== null && !record.entries.some(e => e.kind === 'track' && e.track === query.track))
    return reply('unread', `There is no track #${query.track} in this timeline.`, []);
  if (coverage.none) {
    const name = group?.label ?? 'People and objects', what = name.toLowerCase(), refs = coverage.gaps.length ? coverage.gaps : record.entries.filter(e => e.kind === 'not-measured' && coverage.channels.includes(e.channel)).map(e => e.id);
    if (!group) return reply('not-measured', `Nothing was measured in that time${coverage.reason ? ` (${coverage.reason})` : ''}. That says nothing about what happened then.`, refs);
    return reply('not-measured', coverage.missing.length === coverage.channels.length && !refs.length ? `${name} is not part of this timeline, so it was not measured.` :
      `${name} was not measured${query.from !== null || query.to !== null ? ' in that time' : ''}${coverage.reason ? ` (${coverage.reason})` : ''}. That says nothing about whether there were any ${what}.`,
      refs.length ? refs : record.entries.filter(e => e.kind === 'measured' && e.channel === 'objects').map(e => e.id));
  }
  const transcript = query.group === 'speech' ? query.words ? ' The words come from a machine transcript, which can miss or mishear them.' : ' Who was speaking is not known.' : '';
  const ids = entries.map(e => e.id), noun = group ? group.noun : ['entry', 'entries'], partly = coverage.unmeasured_seconds > 0 && query.group !== 'gap'
    ? ` ${seconds(coverage.unmeasured_seconds)} of that time ${coverage.unmeasured_seconds === 1 ? 'was' : 'were'} not measured.` : '';
  const basis = [...coverage.measured, ...coverage.gaps];
  if (!entries.length) return reply('answer', `None found: no ${group ? group.label.toLowerCase() : 'entries'} match (${readAs}).${partly} ${caveat}${transcript}`, basis.length ? basis : record.entries.filter(e => e.kind === 'measured').slice(0, 1).map(e => e.id), {gaps:coverage.gaps});
  const first = entries[0], longest = entries.reduce((a, b) => span(b) > span(a) ? b : a), total = entries.reduce((n, e) => n + span(e), 0);
  const when = e => e.end > e.start ? `from ${clock(e.start)} to ${clock(e.end)}` : `at ${clock(e.start)}`;
  let said;
  if (ask === 'first') said = `First: ${first.label}, ${when(first)}. ${entries.length > 1 ? `${entries.length} match in all.` : ''}`;
  else if (ask === 'last') { const last = entries.reduce((a, b) => b.start >= a.start ? b : a); said = `Last to start: ${last.label}, ${when(last)}. ${entries.length > 1 ? `${entries.length} match in all.` : ''}`; }
  else if (ask === 'longest') said = `Longest: ${longest.label}, ${seconds(span(longest))}, ${when(longest)}.`;
  else if (ask === 'duration') said = `${plural(entries.length, noun)}, ${seconds(total)} added together. The longest is ${longest.label}, ${seconds(span(longest))}, ${when(longest)}.` +
    (entries.length > 1 ? ' Entries can overlap, so the sum can be longer than the time on the clock.' : '');
  else if (ask === 'who') said = `${list([...new Set(entries.map(e => e.track !== null && e.track !== undefined ? `${e.class ?? 'track'} #${e.track}` : e.label))].slice(0, 8))}${entries.length > 8 ? ' and more' : ''}. These are track numbers, not people: one person can have several, and a number says nothing about who it is.`;
  else said = `${ask === 'yes-no' ? 'Yes: ' : ''}${plural(entries.length, noun)} ${entries.length === 1 ? 'matches' : 'match'} (${readAs}). The first is ${first.label}, ${when(first)}.`;
  if (query.group === 'objects' || query.group === 'stay') said += ' A track is one box followed over time, not a count of different people.';
  return reply('answer', (said.trim() + partly + transcript).replace(/\s+/g, ' '), ids, {gaps:coverage.gaps});
}
