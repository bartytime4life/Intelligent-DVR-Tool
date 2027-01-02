import { seekPresentedFrame } from './presented-frame.mjs';
import AngleReview from './AngleReview.jsx';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { parseRecognition, frameSummary, canShowBoxes, matchRecording, trackRows, boxLabel, MAX_REVIEW_BYTES, mergeRecognitionEvents } from './recognition.mjs';
import './recognition.css';
import KinescopePanel from './KinescopePanel.jsx';
import LocalAnalysis from './LocalAnalysis.jsx';
import LanRecorder from './LanRecorder.jsx';
import BackupLibrary from './BackupLibrary.jsx';
import AcceptanceReceipts from './AcceptanceReceipts.jsx';
import RecognitionReport from './RecognitionReport.jsx';
import ContextTimeline from './ContextTimeline.jsx';
import { downloadBlob } from './clip-capture.mjs';
import { MAX_SAVED_BYTES, SAVED_SCHEMA, openSavedTimeline, saveTimeline } from './saved-timeline.mjs';
import Period from './Period.jsx';
import TrialSet from './TrialSet.jsx';
import { originalLength } from './playback-copy.mjs';
import PatternSettings from './PatternSettings.jsx';
import PictureHealth from './PictureHealth.jsx';
import Sound from './Sound.jsx';
import PrintedClock from './PrintedClock.jsx';
import { defaultSettings, ruleAreas } from './patterns.mjs';
import PersonMovement, { WholeMovement } from './PersonMovement.jsx';
import { jointsAt } from './track-movement.mjs';
import { wholeJointsAt, WHOLE_MOVEMENT_SCHEMA } from './whole-movement.mjs';
import { keepHealth, setFull, storedHealth } from './full-analysis.mjs';
import { defaultHealthSettings, healthMoments, measureHealth } from './picture-health.mjs';
import { bones } from './kinescope-motion.mjs';
import PlaybackCopy, { CopyNotice } from './PlaybackCopy.jsx';
import { coverageLabel } from './media-coverage.mjs';
import { saveObservationStills } from './local-images.mjs';
import { analysisRequest } from './local-analysis.mjs';
import { MAX_WHOLE_BYTES, wholeLabel } from './recording-parts.mjs';
import {createReviewOpening, createReviewTransfer} from './review-transfer.mjs';
import { FileVideo, HardDrives, VideoCamera, FolderOpen } from '@phosphor-icons/react';

const sameBox = (a, b) => a.length === 4 && a.every((v, i) => v === b[i]);
const matchKey = m => `${m.frame_index}:${m.box_index}`;
const tasks = [
  {id: 'recording', title: 'Analyze a recording', detail: 'Choose a saved video on this computer', Icon: FileVideo},
  {id: 'backup', title: 'Use my existing DVR', detail: 'Keep a verified copy of finished videos', Icon: HardDrives},
  {id: 'recorder', title: 'Record a LAN camera', detail: 'One authorized RTSP source', Icon: VideoCamera},
  {id: 'import', title: 'Open saved results', detail: 'Match an export to its original video', Icon: FolderOpen},
];

export default function RecognitionReview({ onImport, onValidateImport, active = true, clip, onClip, reviews = [], evidence = null, onClearEvidence, onRecorderStatus, onZoneStill, taskRequest }) {
  const [measurements, setMeasurements] = useState(null);
  const [savedOpened, setSavedOpened] = useState(0);
  // The player forgets its state on every seek; the matched file's length does not change.
  const [recordingLength, setRecordingLength] = useState(null);
  const [run, setRun] = useState(null), [index, setIndex] = useState(0);
  const [source, setSource] = useState(null), [media, setMedia] = useState({});
  // The original stays the matched source. A copy is only what the player shows when it cannot play the original.
  const [unplayable, setUnplayable] = useState(null), [madeCopy, setMadeCopy] = useState(null);
  const copy = source && madeCopy?.source === source ? madeCopy : null, playUrl = copy?.url ?? source?.url;
  // Areas and the fixed-camera statement belong to one analysis. Thresholds carry over.
  const [patternState, setPatternState] = useState({run:null, settings:defaultSettings}), [draftArea, setDraftArea] = useState(null);
  const patterns = useMemo(() => patternState.run === run ? patternState : {areas:[], fixedCamera:false, settings:patternState.settings}, [patternState, run]);
  const analysisAreas = useMemo(() => run ? ruleAreas(run.trace) : [], [run]);
  function setPatterns(value) {
    setPatternState({...value, run});
    setPersonMovement(old => old?.value ? {...old, value:{...old.value, fixedCamera:value.fixedCamera}} : old);
  }
  // Movement of each tracked person, kept only for the run it was measured from.
  const [personMovement, setPersonMovement] = useState(null);
  const people = personMovement?.run === run ? personMovement?.value ?? null : null;
  // Picture health, kept only for the run whose recording it was measured on.
  const [pictureHealth, setPictureHealth] = useState(null);
  const health = pictureHealth?.run === run ? pictureHealth.value : null;
  // What was heard, kept only for the run whose recording was listened to. Nothing listens until someone asks.
  const [heardSound, setHeardSound] = useState(null);
  // A long recording is listened to, and its clock read, from the folder it was analyzed in, even when its file is not open here.
  const [fileOrigin, setFileOrigin] = useState(null);
  const sound = heardSound?.run === run ? heardSound.value : null;
  // The clock printed on the picture, kept only for its run. The timeline uses it once a person confirmed it.
  const [clockState, setClockState] = useState(null);
  const printedClock = clockState?.run === run ? clockState.value : null;
  // The last step of a full analysis: picture health, started by that one action once the recording is matched.
  const fullHealth = useRef(null);
  useEffect(() => {
    if (!run || fullHealth.current !== run || !source?.url) return;
    let gone = false;
    const control = new AbortController(), extent = run.whole?.extent_seconds ?? ((run.timeline ?? run.trace.frames).at(-1).seconds + 1);
    const say = health => setFull(old => old && {...old, health, cancel:health.state === 'running' ? () => control.abort() : null});
    say({state:'running', done:0, total:healthMoments(extent).times.length});
    measureHealth(source.url, run.receipt.source_sha256, extent, {signal:control.signal, onProgress:(done, total) => gone || say({state:'running', done, total})}).then(record => {
      if (gone) return;
      fullHealth.current = null;
      setPictureHealth({run, value:{record, settings:defaultHealthSettings}});
      const unkept = keepHealth(record);
      say(record.stopped === 'stopped' ? {state:'partial', message:'stopped. What was checked is kept; the rest reads as not measured'}
        : record.stopped ? {state:'partial', message:'the recording could not be read to the end. The rest reads as not measured'} : unkept ? {state:'done', message:unkept} : {state:'done'});
    }, error => {
      if (gone) return;
      fullHealth.current = null;
      // The other steps stand. The picture health row says it was not measured.
      setPictureHealth({run, value:{record:null, failed:true, settings:defaultHealthSettings}});
      say({state:'failed', message:error.name === 'AbortError' ? 'stopped before any picture was checked' : error.message});
    });
    // Opening another recording ends the check; its result would belong to the old one.
    return () => { gone = true; control.abort(); };
  }, [run, source]);
  const [threshold, setThreshold] = useState(0.5), [status, setStatus] = useState(''), [error, setError] = useState('');
  const [analysisBusy, setAnalysisBusy] = useState(false);
  const [recorderBusy, setRecorderBusy] = useState(false);
  const [libraryBusy, setLibraryBusy] = useState(false);
  const [libraryStatus, setLibraryStatus] = useState(null);
  const [task, setTask] = useState('recording');
  const [cameraSetupRequest, setCameraSetupRequest] = useState(null);
  const [taskNotice, setTaskNotice] = useState('');
  const recorderPanel = useRef(), focusRecorder = useRef(false);
  const importPanel = useRef(), recordingInput = useRef(), sourceReview = useRef();
  const evidenceProgress = useRef({request:null, phase:null});
  const [detectionInput, setDetectionInput] = useState('original');
  const [sending, setSending] = useState(false);
  // Suggestions exist only for results from this computer's own analysis jobs with enrollment on.
  const [local, setLocal] = useState(null), [matches, setMatches] = useState(null);
  const confirmation = useRef();
  const [retry, setRetry] = useState(0);
  const video = useRef(), generation = useRef(0), sourceGeneration = useRef(0);
  const activeRef = useRef(active); activeRef.current = active;
  const reviewOpening = useRef(null);
  if (!reviewOpening.current) reviewOpening.current = createReviewOpening({available:() => activeRef.current});
  const lifetime = useRef(null), transfer = useRef(null);
  if (!transfer.current) transfer.current = createReviewTransfer();
  useEffect(() => { if (clip) setTask('recording'); }, [clip]);
  useEffect(() => {
    if (taskRequest?.id === 'camera-setup') {
      setTask('backup'); setCameraSetupRequest(taskRequest); setTaskNotice(''); return;
    }
    if (!tasks.some(candidate => candidate.id === taskRequest?.id)) return;
    setTask(taskRequest.id);
    setTaskNotice('');
  },[taskRequest]);
  useEffect(() => {
    const configured = () => { focusRecorder.current = true; setTask('recorder'); setTaskNotice('LAN recorder source saved. Check its settings below; recording starts only when you explicitly choose Start recording & analysis.'); };
    window.addEventListener('dvr-recorder-configured', configured);
    return () => window.removeEventListener('dvr-recorder-configured', configured);
  }, []);
  useEffect(() => {
    if (task === 'recorder' && focusRecorder.current) { recorderPanel.current?.focus(); focusRecorder.current = false; }
  }, [task]);
  useEffect(() => {
    lifetime.current = new AbortController();
    return () => {lifetime.current.abort(); transfer.current.cancel(); reviewOpening.current.invalidate(); generation.current++; sourceGeneration.current++;};
  }, []);
  useEffect(() => () => { if (source) URL.revokeObjectURL(source.url); }, [source]);
  useEffect(() => () => { if (madeCopy) URL.revokeObjectURL(madeCopy.url); }, [madeCopy]);
  useEffect(() => { setMadeCopy(previous => previous && previous.source !== source ? null : previous); }, [source]);
  useEffect(() => {
    if (!active) {
      reviewOpening.current.invalidate(); transfer.current.cancel(); video.current?.pause(); setMedia({});
      setStatus(previous => ['Reading recognition results…', 'Verifying recording fingerprint…'].includes(previous)
        ? 'Opening cancelled while Recognition was hidden. Your loaded review is preserved. Choose the file again when ready.' : previous);
    }
    else readMedia();
  }, [active]);
  const frame = run?.trace.frames[index];
  const target = run?.timeline?.[index];
  const sourceClock = run?.receipt.decision_clock === 'source-pts-v1';
  const displayFrames = useMemo(() => run?.timeline
    ? run.trace.frames.map((f,i) => ({...f, seconds:run.timeline[i].seconds}))
    : run?.trace.frames, [run]);
  const summary = frame ? frameSummary(detectionInput === 'sharpened' && frame.comparison ? {...frame, detections:frame.comparison.detections} : frame, threshold) : null;
  const displayed = summary?.detections.slice(0, 200) || [];
  const boxesVisible = active && target && media.source === source && canShowBoxes(frame, run.receipt.fps_metadata, { ...media, matched: Boolean(source) });

  async function loadRun(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    const intent = reviewOpening.current.begin();
    if (!intent) return;
    transfer.current.cancel();
    const ticket = ++generation.current; sourceGeneration.current++;
    setError(''); setStatus('Reading recognition results…');
    try {
      if (file.size > MAX_SAVED_BYTES) throw Error('This file is larger than 64 MiB, so it was not opened.');
      const value = JSON.parse(await file.text());
      if (value?.schema === 'intelligent-dvr.saved-live-timeline.v1') throw Error('This is a saved live timeline. It has no recording, so it opens on the Monitor page under Saved live timeline.');
      const saved = value?.schema === SAVED_SCHEMA ? openSavedTimeline(value) : null;
      if (!saved && file.size > MAX_REVIEW_BYTES) throw Error('Recognition results exceed 32 MiB. Split the recording before analysis.');
      const parsed = saved ? saved.run : parseRecognition(value);
      if (ticket !== generation.current || !reviewOpening.current.isCurrent(intent)) return;
      transfer.current.cancel(); // Also invalidate a Send begun while file.text() was pending.
      setRun(parsed); setDetectionInput('original'); setSource(null); setMedia({}); setIndex(0); setLocal(null); setMatches(null);
      if (saved) {
        setPatternState({...saved.patterns, run:parsed}); setSavedOpened(n => n + 1); setPersonMovement(saved.people ? {run:parsed, value:saved.people} : null); setPictureHealth(saved.health ? {run:parsed, value:saved.health} : null); setHeardSound(saved.sound ? {run:parsed, value:saved.sound} : null); setClockState(saved.printedClock ? {run:parsed, value:saved.printedClock} : null);
        setStatus(`Saved timeline opened. Choose its original recording${saved.name ? ` (${saved.name})` : ''} to verify it and view its moments. ${saved.notes.join(' ')}`.trim());
      } else setStatus('Results loaded. Choose the original recording to verify and view the detections.');
    } catch (err) { if (ticket === generation.current && reviewOpening.current.isCurrent(intent)) { setError(err.message); setStatus(''); } }
  }
  async function loadVideo(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file || !run) return;
    const intent = reviewOpening.current.begin();
    if (!intent) return;
    transfer.current.cancel();
    const ticket = generation.current, sourceTicket = ++sourceGeneration.current;
    video.current?.pause();
    // A rejected replacement must not discard the previously matched Blob.
    // Clear its overlays now and require fresh confirmation before reuse.
    confirmation.current?.abort(); setMedia({});
    setError(''); setStatus('Verifying recording fingerprint…');
    try {
      await matchRecording(file, run.receipt.source_sha256, run.whole ? {maxBytes:MAX_WHOLE_BYTES} : {});
      if (ticket !== generation.current || sourceTicket !== sourceGeneration.current || !reviewOpening.current.isCurrent(intent)) return;
      transfer.current.cancel();
      setMedia({}); setSource({ url: URL.createObjectURL(file), name: file.name });
      setStatus('Recording fingerprint matched. Review sampled frames and observations below.');
    } catch (err) {
      if (ticket === generation.current && sourceTicket === sourceGeneration.current && reviewOpening.current.isCurrent(intent)) { setError(err.message); setStatus(''); }
    }
  }
  function saveTimelineFile() {
    try {
      const made = saveTimeline(run, {patterns, people, health:health?.record ? health : null, sound, printedClock, name:source?.name ?? null});
      downloadBlob(new Blob([made.text], {type:'application/json'}), made.file);
      setError(''); setStatus(`Timeline file saved as ${made.file}. It holds the results, areas and thresholds, not the video.${sound?.record.speech.found.length ? ' It also holds the words that were heard.' : ''} Keep the original recording to open it again.${made.movementLeftOut ? ' Movement of each person was too large to include.' : ''}`);
    } catch (err) { setError(err.message); }
  }
  function openLocalResult({ bundle, file, name, local: origin = null, playback = null, people: moved = null, full = false, listen = null }, intent) {
    if (!reviewOpening.current.isCurrent(intent)) return false;
    transfer.current.cancel();
    generation.current++; sourceGeneration.current++;
    // A long recording can be too large to hand over with its results. Its file is then chosen below.
    // Movement measured part by part comes with the run. Picture health is the step a full analysis still owes.
    setPersonMovement(moved ? {run:bundle, value:{record:moved, fixedCamera:false}} : null);
    setFileOrigin(listen ? {run:bundle, origin:listen} : null);
    const kept = bundle.whole ? storedHealth(bundle) : null;
    setPictureHealth(kept ? {run:bundle, value:{record:kept, settings:defaultHealthSettings}} : null);
    fullHealth.current = full && !kept ? bundle : null;
    if (full) setFull(old => ({...old, key:bundle.whole?.key, health:kept ? {state:'done', message:'kept from before, not checked again'} : {state:'waiting', message:file ? '' : 'choose the original recording below to finish'}}));
    setRun(bundle); setDetectionInput('original'); setIndex(0); setSource(file ? { url: URL.createObjectURL(file), name, playback } : null);
    setMedia({}); setError(''); setLocal(origin?.people?.enabled ? origin : null); setMatches(null);
    setStatus(file ? 'Recording fingerprint matched. Analysis is ready for human review.' : 'Timeline loaded. Choose the original recording to verify it and view its moments.');
    return true;
  }
  async function checkPeople() {
    const ticket = generation.current;
    setMatches({ busy: true, items: [], decided: {} });
    try {
      const r = await (await analysisRequest('/people/identify', { token: local.token, method: 'POST', body: { job: local.job } })).json();
      if (ticket === generation.current) setMatches({ items: r.suggestions, frames: r.frames, faces: r.faces, decided: {} });
    } catch (err) { if (ticket === generation.current) setMatches({ error: err.message, items: [], decided: {} }); }
  }
  async function decide(item, verdict) {
    const key = matchKey(item), ticket = generation.current;
    if (verdict === 'dismissed') { setMatches(m => m && ({ ...m, decided: { ...m.decided, [key]: 'dismissed' }, note: '' })); return; }
    try {
      const r = await (await analysisRequest(`/people/${item.person}/confirm`, { token: local.token, method: 'POST',
        body: { job: local.job, frame_index: item.frame_index, box_index: item.box_index } })).json();
      // Another review opened meanwhile: its suggestions may reuse this frame/box key.
      if (ticket !== generation.current) return;
      setMatches(m => m && ({ ...m, decided: { ...m.decided, [key]: 'confirmed' },
        note: r.added ? `Added this view to ${item.name}’s template.` : `${item.name}’s template already has a view like this one.` }));
    } catch (err) { if (ticket === generation.current) setMatches(m => m && ({ ...m, note: err.message })); }
  }
  const visibleMatches = (matches?.items || []).filter(m => matches.decided[matchKey(m)] !== 'dismissed');
  const frameMatches = frame ? visibleMatches.filter(m => m.frame_index === frame.frame_index) : [];
  const boxMatch = d => frameMatches.find(m => sameBox(m.box, d.box));
  const requestedEvent = evidence && run && run.receipt.source_sha256 === evidence.sha && run.receipt.model_sha256 === evidence.model
    ? run.events.findIndex(event => event.sourceId === evidence.sourceId &&
      ['seconds','frameIndex','decisionClock','presentationFrame','presentationSeconds','replayReviewSha'].every(key =>
        evidence[key] === undefined || evidence[key] === event[key])) : -1;
  const evidencePhase = requestedEvent < 0 ? 'results' : source ? 'review' : 'recording';
  useEffect(() => {
    if (!evidence) return;
    const i = requestedEvent;
    if (i < 0) {
      setStatus(`That observation (${evidence.time}) belongs to recording ${evidence.sha.slice(0, 12)}…. Open its results and original recording here to inspect the frame.`);
      return;
    }
    // A user may follow an Event before loading its matching run. Revisit the
    // pending deep link when the receipt or exact-source recording arrives.
    setDetectionInput('original');
    seek(run.eventFrames[i]);
    setStatus(source
      ? `Checking the source-matched sampled frame for the observation at ${evidence.time}.`
      : `The matching results contain the observation at ${evidence.time}. Match its original recording to verify the sampled frame.`);
  }, [evidence, run, source]);
  useEffect(() => {
    if (!evidence) { evidenceProgress.current = {request:null, phase:null}; return; }
    if (!active) {
      // Background completion must not compete with the main landmark focus
      // when the operator later returns through ordinary workspace navigation.
      if (evidenceProgress.current.request === evidence) evidenceProgress.current.phase = evidencePhase;
      return;
    }
    if (evidenceProgress.current.request === evidence && evidenceProgress.current.phase === evidencePhase) return;
    if (task !== 'import') { setTask('import'); setTaskNotice(''); return; }
    // Run after the selected panel has committed. A scheduled animation frame
    // can arrive before that commit, and must not consume the pending handoff.
    if (document.querySelector('dialog[open]')) { evidenceProgress.current = {request:evidence, phase:evidencePhase}; return; }
    const target = evidencePhase === 'review' ? sourceReview.current : evidencePhase === 'recording' && !recordingInput.current?.disabled ? recordingInput.current : importPanel.current;
    target?.focus({preventScroll:true});
    (evidencePhase === 'recording' ? importPanel.current : target)?.scrollIntoView({block:'start'});
    if (document.activeElement === target) evidenceProgress.current = {request:evidence, phase:evidencePhase};
  }, [evidence, evidencePhase, active, task]);
  function clearSourceRequest() {
    onClearEvidence?.();
    setStatus(run ? source ? 'Recording fingerprint matched. Review sampled frames and observations below.'
      : 'Results loaded. Choose the original recording to verify and view the detections.' : '');
    importPanel.current?.focus({preventScroll:true});
  }
  // Keep a small still per observation from the verified recording, then hand the observations to Events.
  async function sendToEvents() {
    if (!active || !run) return;
    const sent = run, from = source;
    const ticket = generation.current, sourceTicket = sourceGeneration.current;
    const operation = transfer.current.begin(lifetime.current.signal, reason => {
      if (lifetime.current.signal.aborted) return;
      setSending(false);
      setStatus(reason?.name === 'TimeoutError'
        ? 'Sending timed out; nothing was sent to Events. Your loaded review is preserved. Try again when ready.'
        : 'Sending cancelled; nothing was sent to Events. Your loaded review is preserved.');
    });
    if (!operation) return;
    setSending(true); setStatus('Preparing observations and local stills for Events…');
    try {
      if (onValidateImport?.(sent.events) === false) {setStatus('Nothing was sent. Check the Events queue warning, then try again.'); return;}
      mergeRecognitionEvents(reviews, sent.events);
      if (from) await saveObservationStills(copy?.url ?? from.url, sent, {signal:operation.signal});
      if (!transfer.current.isCurrent(operation) || ticket !== generation.current || sourceTicket !== sourceGeneration.current) return;
      // Navigation can render before its cancellation effect runs.
      if (!activeRef.current) {transfer.current.cancel(); return;}
      if (onImport(sent.events) === false) setStatus('Nothing was sent. Check the Events queue warning, then try again.');
    } catch (err) { if (transfer.current.isCurrent(operation)) setStatus(err.message); }
    finally { if (transfer.current.finish(operation) && !lifetime.current.signal.aborted) setSending(false); }
  }
  function readMedia(event) {
    const el = video.current;
    if (!el || (event && event.currentTarget !== el)) return;
    const moved = event?.type === 'seeking' || !el.paused || el.seeking;
    const state = { source, duration:el.duration, ready:el.readyState >= 2, paused:el.paused,
      seeking:el.seeking, seconds:el.currentTime, width:el.videoWidth, height:el.videoHeight };
    if (source && originalLength(el.duration, copy?.record) !== null) setRecordingLength(previous =>
      previous?.source === source && previous.seconds === el.duration ? previous : {source, seconds:el.duration});
    setMedia(previous => ({...previous, ...state,
      presentation:moved ? null : previous.presentation}));
  }
  function cannotPlay() {
    confirmation.current?.abort(); setMedia({}); setUnplayable(source);
    if (copy) { setMadeCopy(null); setError('The playable copy could not be opened. Try making it again.'); }
  }
  // A file with sound and an unknown picture format loads without an error and shows nothing.
  function checkPicture(event) { if (event.currentTarget.videoWidth === 0) cannotPlay(); }
  function seek(i) {
    confirmation.current?.abort();
    setIndex(i); setMedia({}); setRetry(n => n + 1);
  }
  // Timeline entries without a nearby analyzed sample still open at their own time, without boxes.
  function openMoment(sample, seconds) {
    if (sample !== null) { setDetectionInput('original'); seek(sample); }
    else if (video.current) {
      confirmation.current?.abort(); setMedia({});
      video.current.pause(); video.current.currentTime = seconds;
    }
    sourceReview.current?.querySelector('.recognition-stage')?.scrollIntoView({block:'nearest'});
  }
  // Cancel late callbacks across workspace, source and sample changes.
  useEffect(() => {
    const el = video.current;
    if (!active || !source || !frame || !el) return;
    const controller = new AbortController();
    confirmation.current = controller;
    const {signal} = controller;
    async function select() {
      if (signal.aborted) return;
      if (!target) {
        el.pause();
        el.currentTime = frame.seconds; // Approximate navigation only.
        readMedia();
        return;
      }
      setMedia({checking:true});
      try {
        const presentation = await seekPresentedFrame(el, target, {signal});
        if (signal.aborted || el !== video.current || !el.paused || el.seeking ||
            el.currentTime !== presentation.position) return;
        setMedia({source, presentation, duration:el.duration, seconds:el.currentTime,
          ready:el.readyState >= 2, paused:true, seeking:false, width:el.videoWidth, height:el.videoHeight});
      } catch (err) {
        if (!signal.aborted) setMedia({failure:err.message, duration:el.duration});
      }
    }
    // A paused browser may optimize a seek to the same picture away and
    // never issue a fresh frame callback. Reopen the verified local Blob
    // on reselection instead of trusting a previous presentation.
    if (target && el.readyState >= 2 && el.currentTime >= target.seconds &&
        el.currentTime < (target.endSeconds ?? target.seconds + .001)) {
      el.addEventListener('loadedmetadata', select, {once:true});
      el.load();
    } else if (el.readyState >= 1) select();
    else el.addEventListener('loadedmetadata', select, {once:true});
    return () => { controller.abort(); el.removeEventListener('loadedmetadata', select); };
  }, [active, source, playUrl, frame, target, retry]);
  return <section className="content-page recognition-page" aria-label="Recording recognition review">
    <p className="eyebrow">LOCAL RECORDING · MODEL OBSERVATIONS</p>
    <h1>Recognition</h1>
    <p className="recognition-intro">See detected people and objects on the recording they came from. Inspect each sampled scene, then send observations for human review.</p>
    <div className="recognition-task-heading"><h2>What would you like to do?</h2><p>Choose one path. Your current review stays available below.</p></div>
    <div className="recognition-tasks" role="group" aria-label="Recognition tasks">
      {tasks.map(({id, title, detail, Icon}) => <button key={id} className="recognition-task" aria-pressed={task === id} aria-controls={`recognition-task-${id}`} onClick={() => setTask(id)}>
        <Icon size={23} aria-hidden="true" /><strong>{title}</strong><span>{detail}</span>
        {id === 'backup' && (libraryStatus?.unknown ? <small>Status unknown · reconnect</small> : libraryStatus?.error ? <small>Needs attention · open for details</small> : libraryStatus?.active ? <small>Backup running</small> : null)}
        {(id === 'recording' && analysisBusy || id === 'backup' && libraryBusy || id === 'recorder' && recorderBusy) && <small>In use · open for status</small>}
      </button>)}
    </div>
    {/* Keep each controller mounted: choosing another task must not forget a job,
        a pending folder edit, or the status of recording that continues locally. */}
    <div id="recognition-task-backup" className="recognition-task-panel" hidden={task !== 'backup'}>
      <BackupLibrary onResult={openLocalResult} onBusy={setLibraryBusy} onStatus={setLibraryStatus} blocked={analysisBusy || recorderBusy} reviewOpening={reviewOpening.current} active={active} cameraSetupRequest={task === 'backup' ? cameraSetupRequest : null} />
      <AcceptanceReceipts />
    </div>
    <div id="recognition-task-recorder" className="recognition-task-panel" ref={recorderPanel} tabIndex={-1} role="region" aria-label="LAN recording task" hidden={task !== 'recorder'}>
      {taskNotice && <p className="recognition-status" role="status">{taskNotice}</p>}
      <LanRecorder onResult={openLocalResult} onBusy={setRecorderBusy} blocked={analysisBusy || libraryBusy} onImport={onImport} onValidateImport={onValidateImport} onStatus={onRecorderStatus} reviewOpening={reviewOpening.current} active={active} />
    </div>
    <div id="recognition-task-recording" className="recognition-task-panel" hidden={task !== 'recording'}>
      <LocalAnalysis onResult={openLocalResult} onBusy={setAnalysisBusy} clip={clip} onClip={onClip} recorderBusy={recorderBusy || libraryBusy} currentRun={run} reviewOpening={reviewOpening.current} active={active} />
    </div>
    <div id="recognition-task-import" className="recognition-task-panel recognition-evidence-target" ref={importPanel} role="region" aria-label="Open saved recognition results" aria-describedby="recognition-review-status" tabIndex={-1} hidden={task !== 'import'}>
    <h2 className="recognition-import-heading">Open previously exported results</h2>
    {evidence && <div className="recognition-evidence-request"><div><strong>Review the source observation</strong><p>{evidence.camera ? `${evidence.camera} · ` : ''}{evidence.time}. {evidencePhase === 'results' ? 'Open its results file, then match its original recording. Any other loaded review stays available below.' : evidencePhase === 'recording' ? 'The matching results are loaded. Choose the original recording to verify and view this observation.' : boxesVisible && index === run.eventFrames[requestedEvent] ? 'The original recording is matched. The requested sampled frame is ready below.' : 'Recording matched. Check the frame status below before using this observation.'}</p><details><summary>Recording and model fingerprints</summary><p>Recording: <code>{evidence.sha}</code></p><p>Model: <code>{evidence.model}</code></p></details></div><button className="text-button" onClick={clearSourceRequest}>Close source request</button></div>}
    <div className="recognition-loaders">
      <label className="button">1. Open recognition results<input type="file" accept=".json,application/json" onChange={loadRun} disabled={analysisBusy || libraryBusy} aria-label="Open recognition results" /></label>
      <label className={`button ${!run ? 'disabled' : ''}`}>2. Match original recording<input ref={recordingInput} type="file" accept="video/*,.avi,.mkv,.ts,.m2ts,.mts" disabled={!run || analysisBusy || libraryBusy} onChange={loadVideo} aria-label="Match original recording" /></label>
    </div>
    </div>
    {(run || task === 'import') && <ol className="recognition-progress" aria-label="Recording review progress">
      <li className={run ? 'complete' : 'current'}><span>1</span><div>Open results<small>{run ? `${run.trace.frames.length} samples loaded` : 'Analyzer review JSON'}</small></div></li>
      <li className={source ? 'complete' : run ? 'current' : ''}><span>2</span><div>Match recording<small>{source ? source.name : 'Verify original file'}</small></div></li>
      <li><span>3</span><div>Review observations<small>Inspect, then send to Events</small></div></li>
    </ol>}
    <p id="recognition-review-status" className="recognition-status" role="status">{status || 'Video stays on this computer. Start a local analysis above or open an exported result.'}</p>
    {error && <p className="recognition-error" role="alert">{error}</p>}
    {task === 'import' && <Period />}
    {task === 'import' && <TrialSet />}
    {!run && <div className="recognition-empty">
      <h2>Start with one approved recording</h2>
      <p>{task === 'backup' ? 'Connect to this computer, choose your source and backup folders, then save settings. Start backup when ready; automatic analysis is optional.' : task === 'recorder' ? 'Connect the configured LAN recorder to check its settings. Recording and analysis start only when you explicitly choose Start recording & analysis.' : task === 'import' ? 'Open the analyzer’s results file, then select the original video. Its fingerprint must match before sampled detections can be shown on it.' : 'Connect to local analysis above, choose your recording, model and rules, then press Analyze recording. Completed results open here with their matching source.'}</p>
      <p>The result file contains sampled detections and rule observations. It contains no video. <a href="https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/recording-recognition.md" target="_blank" rel="noreferrer">Open the recording recognition guide</a> for the optional command-line workflow.</p>
    </div>}
    {run && <>
      <p className="recognition-session-note">Your loaded recording, sample position and display filter stay available while switching workspaces. Reloading or closing this page releases the recording.</p>
      <div className="recognition-facts">
        <span><strong>{run.receipt.camera}</strong> · {run.receipt.runtime?.backend_id === 'onnxruntime-cuda' ? 'CUDA analysis' : run.receipt.runtime?.backend_id === 'opencv-cpu' ? 'CPU analysis' : 'Backend unspecified'}</span>
        <span>{run.trace.frames.length.toLocaleString()} sampled frames · every {run.receipt.stride} source frames</span>
        <span className={run.receipt.state === 'partial' ? 'recognition-error' : ''}>{run.whole ? wholeLabel(run) : coverageLabel(run.receipt)}</span>
        <span>{source ? 'Result loaded · recording fingerprint matched' : 'Recording not matched'}</span>
      </div>
      {run.receipt.decision_replay && <p className="hint">Replayed saved detections. Rules and tracks were recalculated without running the detector again.</p>}
      {!sourceClock && <p className="hint">{run.timeline
        ? 'Legacy analysis. The player uses source times. Original rules and track durations used estimated times. Reanalyze to correct dwell decisions.'
        : 'Estimated timing. Decisions remain available for review. Unverified frames cannot supply detection boxes or stills.'}</p>}
      {local && <section className="recognition-people" aria-label="Enrolled people">
        <div><strong>Enrolled people</strong>
          <p>Look for people enrolled in Train inside this analysis’s person boxes. Suggestions are not identification: confirm only someone you recognize yourself.</p></div>
        <button className="button" disabled={matches?.busy} onClick={checkPeople}>{matches?.busy ? 'Checking faces…' : matches ? 'Check again' : 'Check for enrolled people'}</button>
        {matches?.error && <p className="recognition-error" role="alert">{matches.error}</p>}
        {matches && !matches.busy && !matches.error && <p role="status">{visibleMatches.length
          ? `${visibleMatches.length} possible match${visibleMatches.length === 1 ? '' : 'es'} in ${new Set(visibleMatches.map(m => m.frame_index)).size} sampled frames · ${matches.faces} clear faces checked.`
          : `No possible matches among ${matches.faces} clear faces in ${matches.frames} sampled frames with people.`}</p>}
        {visibleMatches.length > 0 && <div className="recognition-people-frames">{[...new Map(visibleMatches.map(m => [m.frame_index, m])).values()].slice(0, 40).map(m => {
          const i = run.trace.frames.findIndex(f => f.frame_index === m.frame_index);
          return <button key={m.frame_index} className="text-button" aria-current={i === index || undefined} onClick={() => seek(i)}>+{displayFrames[i].seconds.toFixed(1)}s · {m.name}</button>;
        })}</div>}
        {matches?.note && <p role="status">{matches.note}</p>}
      </section>}
      {run.enhancement && <div className="recording-import" aria-label="Sharpening comparison">
        <label>Detection input <select aria-label="Detection input" value={detectionInput} onChange={e => setDetectionInput(e.target.value)}>
          <option value="original">Original</option><option value="sharpened">Mild sharpening (experimental)</option>
        </select></label>
        <p>The player shows original footage. Boxes and scene counts use the selected detector input. Rule observations and Events use original detections only. Sharpening is unqualified; additional detections may be false.</p>
        <p>Current sample at score ≥ {threshold.toFixed(2)}: original {frameSummary(frame,threshold).detections.length} · sharpened {frameSummary({...frame,detections:frame.comparison.detections},threshold).detections.length} detections.</p>
        <p>Sample processing: original {frame.comparison.original_processing_ms.toFixed(1)} ms · sharpened {frame.comparison.enhanced_processing_ms.toFixed(1)} ms. Includes preprocessing and inference; excludes media reads and pixel hashing.</p>
      </div>}
      <div ref={sourceReview} className="recognition-layout recognition-evidence-target" role="region" aria-label="Source observation review" aria-describedby="recognition-review-status" tabIndex={-1}>
        <div>
          <div className="ar-wall">
          <div className="recognition-stage" style={{ aspectRatio: `${frame.width}/${frame.height}` }}>
            {source && unplayable === source && !copy ? <PlaybackCopy key={source.url} origin={source.playback} frames={run.receipt.frames_read}
              expected={{parent:run.receipt.source_sha256, width:frame.width, height:frame.height}}
              onReady={({record, file}) => { setError(''); setMedia({}); setMadeCopy({source, record, file, url:URL.createObjectURL(file)}); }} /> : source ? <>
              <video key={playUrl} ref={video} src={playUrl} controls onLoadedMetadata={checkPicture} preload="metadata" playsInline
                onLoadedData={readMedia} onSeeked={readMedia} onSeeking={readMedia}
                onTimeUpdate={readMedia} onPlay={readMedia} onPause={readMedia} onEnded={readMedia}
                onError={cannotPlay} />
              {(boxesVisible || draftArea) && <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="recognition-areas" aria-hidden="true">
                {[...analysisAreas, ...patterns.areas, ...(draftArea ? [{...draftArea, draft:true}] : [])].map((a, i) =>
                  <rect key={i} className={a.draft ? 'draft' : undefined} x={a.rect[0]*1000} y={a.rect[1]*1000} width={a.rect[2]*1000} height={a.rect[3]*1000} />)}
              </svg>}
              {boxesVisible && <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="recognition-boxes" aria-label="Detections on verified sampled frame">
                {displayed.map((d, i) => <rect key={i} x={d.box[0]*1000} y={d.box[1]*1000} width={d.box[2]*1000} height={d.box[3]*1000}><title>{d.label} · score {d.score.toFixed(2)}</title></rect>)}
                {people && (people.record.schema === WHOLE_MOVEMENT_SCHEMA ? wholeJointsAt(people.record, run, target.seconds) : jointsAt(people.record, target.seconds)).map(({track, joints}) => <g key={track} className="recognition-joints">{bones.filter(([a, b]) => joints[a] && joints[b]).map(([a, b]) =>
                  <line key={`${a}-${b}`} x1={joints[a][0] / frame.width * 1000} y1={joints[a][1] / frame.height * 1000} x2={joints[b][0] / frame.width * 1000} y2={joints[b][1] / frame.height * 1000} />)}</g>)}
              </svg>}
              {boxesVisible && <div className="recognition-box-labels" aria-hidden="true">{displayed.map((d, i) => {
                const m = boxMatch(d), state = m && matches.decided[matchKey(m)];
                return <span key={i} className={m ? `possible ${state || ''}` : undefined} style={{left:`${d.box[0]*100}%`, top:`${d.box[1]*100}%`}}>
                  {m ? `${state === 'confirmed' ? 'Confirmed' : 'Possible'}: ${m.name} ${m.similarity.toFixed(2)}` : boxLabel(d)}</span>;
              })}</div>}
            </> : run.whole ? <div className="recognition-choose-original"><p>Choose <strong>{run.whole.recording.name}</strong> from this computer to view these moments. Its fingerprint is checked first, which can take a minute for a large file.</p>
              <label className="button">Choose the original recording<input type="file" accept="video/*,.avi,.mkv,.ts,.m2ts,.mts" onChange={loadVideo} aria-label="Choose the original recording" /></label></div>
              : <p>Match the original recording to view this scene.</p>}
          </div>
          {active && source && (copy || unplayable !== source) && <AngleReview reference={measurements?.hash === run.receipt.source_sha256 ? measurements.data : null} key={playUrl} player={video} hash={run.receipt.source_sha256}
            events={run.receipt.events.map((e,i) => ({...e, seconds:displayFrames[run.eventFrames[i]].seconds}))} onEvent={i => { setDetectionInput('original'); seek(run.eventFrames[i]); }} />}
          </div>
          <p className="recognition-caption">{run.enhancement && `Original footage · ${detectionInput === 'sharpened' ? 'sharpened-input' : 'original-input'} detections. `}{!source ? 'No recording attached. Results alone are unverified metadata.' :
            unplayable === source && !copy ? 'No picture to check yet. The samples and results below are still available.' :
            !target ? 'Frame timing unavailable. Positions are approximate. Reanalyze this recording before using boxes or stills.' :
            boxesVisible ? 'Displayed frame confirmed against the sample time.' :
            media.checking ? 'Checking the displayed frame…' : (media.failure || 'Boxes hidden during playback or manual seeking.')} {source && (copy || unplayable !== source) && target && !boxesVisible && !media.checking && <button type="button" className="text-button" onClick={() => seek(index)}>Retry selected frame</button>}</p>
          {copy && <CopyNotice copy={copy} name={source.name} />}
          <div className="recognition-timeline">
            <button className="button" disabled={index === 0} onClick={() => seek(index-1)}>Previous sample</button>
            <label>Sample {index+1} of {run.trace.frames.length}<input aria-label="Analyzed sample" type="range" min="0" max={run.trace.frames.length-1} value={index} onChange={e => seek(Number(e.target.value))} /></label>
            <button className="button" disabled={index === run.trace.frames.length-1} onClick={() => seek(index+1)}>Next sample</button>
          </div>
          <ContextTimeline key={run.receipt.source_sha256 + run.receipt.rules_sha256} run={run} reviews={reviews} matched={Boolean(source)}
            movement={measurements?.hash === run.receipt.source_sha256 ? measurements : null}
            duration={recordingLength?.source === source ? recordingLength?.seconds ?? null : null}
            player={video} sourceKey={playUrl} onSave={saveTimelineFile} people={people} patterns={patterns} health={health} sound={sound} printedClock={printedClock} seconds={(target ?? frame).seconds} onOpen={openMoment}>
            {run.whole ? <WholeMovement run={run} value={people} onChange={value => { setPersonMovement({run, value}); setPatternState({...patterns, run, fixedCamera:value.fixedCamera}); }} />
              : <PersonMovement key={source?.url} origin={source?.playback} run={run} value={people} fixedCamera={patterns.fixedCamera} onChange={value => {
              setPersonMovement({run, value}); if (value) setPatternState({...patterns, run, fixedCamera:value.fixedCamera});
            }} />}
            {/* Opening a saved timeline restores its thresholds, so the form starts again and cannot show values typed before. */}
            {run.tracking && <PatternSettings key={`${run.trace.run_id}-${savedOpened}`} value={patterns} areas={analysisAreas} onChange={setPatterns} onDraft={setDraftArea} />}
            <PictureHealth key={`health-${source?.url}`} run={run} value={health?.record ? health : null} failed={Boolean(health?.failed)} player={video} matched={Boolean(source)} fixedCamera={patterns.fixedCamera} onOpen={openMoment}
              extent={(recordingLength?.source === source ? recordingLength?.seconds : null) ?? run.whole?.extent_seconds ?? ((run.timeline ?? run.trace.frames).at(-1).seconds + 1)} onChange={value => { setPictureHealth({run, value}); const unkept = run.whole ? keepHealth(value.record) : null; if (unkept) setStatus(unkept); }} />
            <Sound key={`sound-${run.whole?.key ?? source?.url}`} origin={run.whole ? fileOrigin?.run === run ? fileOrigin.origin : null : source?.playback} run={run} value={sound}
              extent={(recordingLength?.source === source ? recordingLength?.seconds : null) ?? run.whole?.extent_seconds ?? ((run.timeline ?? run.trace.frames).at(-1).seconds + 1)} onChange={value => setHeardSound({run, value})} />
            <PrintedClock key={`clock-${run.whole?.key ?? source?.url}`} origin={run.whole ? fileOrigin?.run === run ? fileOrigin.origin : null : source?.playback} run={run} value={printedClock} onDraft={setDraftArea}
              extent={(recordingLength?.source === source ? recordingLength?.seconds : null) ?? run.whole?.extent_seconds ?? ((run.timeline ?? run.trace.frames).at(-1).seconds + 1)} onChange={value => setClockState({run, value})} />
          </ContextTimeline>
          {onZoneStill && source && <button className="text-button recognition-zone-still" disabled={!boxesVisible} onClick={() => {
            const picture = video.current;
            if (picture?.paused && !picture.seeking && picture.currentTime === media.presentation?.position) onZoneStill(picture, `${run.receipt.camera} · +${target.seconds.toFixed(6)}s`);
          }}>Use this frame for zones</button>}
        </div>
        {active && source && (copy || unplayable !== source) && <KinescopePanel onMeasurements={setMeasurements} copySha={copy?.record.copy_sha256 ?? null} key={playUrl} player={video} hash={run.receipt.source_sha256}
          duration={media.duration} frames={displayFrames} index={index}
          scene={{counts:summary.counts,threshold,sharpened:detectionInput==='sharpened' && Boolean(frame.comparison)}}
          partial={run.receipt.state === 'partial'} onSeek={seek} />}
        <aside className="recognition-scene">
          <p className="eyebrow">SAMPLED SCENE · +{(target?.seconds ?? frame.seconds).toFixed(6)}s · frame {frame.frame_index}</p>
          <h2>People & objects</h2>
          <label className="recognition-threshold">Display score ≥ {threshold.toFixed(2)}<input type="range" aria-label="Display score threshold" min="0.1" max="1" step="0.05" value={threshold} onChange={e => setThreshold(Number(e.target.value))} /></label>
          <p>This filter changes the display only. Recorded rules and observations stay unchanged.</p>
          {summary.counts.length ? <ul className="recognition-counts">{summary.counts.map(([label, n]) => <li key={label}><span>{label}</span><strong>{n}</strong></li>)}</ul> : <p>No detections meet this display threshold. This does not establish an empty scene.</p>}
          <p>Counts apply to this frame. They are not unique people or identities.{run.tracking ? ' A # number marks a short-lived track: the same box followed across samples.' : ''}</p>
          {summary.detections.length > 200 && <p>Showing the first 200 boxes and scores. Counts include all {summary.detections.length} detections above the display threshold.</p>}
          <div className="recognition-detections">{displayed.map((d, i) => <div key={i}><span>{d.label}{Number.isInteger(d.track) ? ` #${d.track}` : ''}</span><span>score {d.score.toFixed(2)}</span></div>)}</div>
          {frameMatches.length > 0 && <div className="recognition-matches" aria-label="Possible matches in this frame">
            <h3>Possible matches</h3>
            {frameMatches.map(m => {
              const state = matches.decided[matchKey(m)];
              return <div key={matchKey(m)}><span><strong>{m.name}</strong> · similarity {m.similarity.toFixed(2)}</span>
                {state === 'confirmed' ? <span className="recognition-confirmed">Confirmed</span> : <span>
                  <button className="button" onClick={() => decide(m, 'confirmed')}>Confirm</button>
                  <button className="text-button" onClick={() => decide(m, 'dismissed')}>Not this person</button></span>}</div>;
            })}
            <p>Confirming adds this face view to the person’s template, so later suggestions improve.</p>
          </div>}
        </aside>
      </div>
      <div className="recognition-observations">
        <h2>Rule observations <small>{run.events.length}</small></h2>
        <p>Presence and dwell follow the configured zones and class labels. They do not establish intent, an anomaly or continuity of the same person.</p>
        {run.events.length > 0 ? <>
          <div className="review-actions recognition-transfer"><button className="button amber" disabled={sending} onClick={sendToEvents}>{sending ? 'Saving stills…' : `Send ${run.events.length} observations to Events`}</button>
            {sending && <button className="button" onClick={() => transfer.current.cancel()}>Cancel sending to Events</button>}</div>
          {source && <p className="hint">Only confirmed frames can supply local stills. An observation can reach Events without a picture. Reopen the recording to check it.</p>}
          <div className="recognition-event-list">{run.receipt.events.map((e, i) => <button key={e.id} className="recognition-event" onClick={() => {setDetectionInput('original'); seek(run.eventFrames[i]);}}><span>+{displayFrames[run.eventFrames[i]].seconds.toFixed(6)}s · frame {displayFrames[run.eventFrames[i]].frame_index} · {e.rule}</span><span>score {e.score.toFixed(2)} · View frame</span></button>)}</div>
        </> : <p>No configured rules emitted an observation in the analyzed portion. Inspect detections and rule settings before drawing conclusions.</p>}
      </div>
      {run.tracking && <TrackSummary run={run} onSeek={i => { setDetectionInput('original'); seek(i); }} />}
      <RecognitionReport run={run} threshold={threshold} reviews={reviews} source={source} onSeek={seek} />
      <details className="recognition-provenance"><summary>Provenance and limits</summary>
        <p>Source SHA-256: <code>{run.receipt.source_sha256}</code></p>
        <p>Model SHA-256: <code>{run.receipt.model_sha256}</code></p>
        <p>{coverageLabel(run.receipt)}. Inventory checks do not authenticate the recording or establish continuous camera visibility.</p>
        <p>Profile: {run.receipt.inference_profile}. Recording metadata lists {run.receipt.fps_metadata.toFixed(3)} FPS.</p>
        <p>{sourceClock
          ? 'This analysis used source frame timestamps for rule decisions and track durations.'
          : 'This analysis estimated decision times from the nominal frame rate. Dwell times may be inaccurate.'}</p>
        <p>A matching recording fingerprint proves file correspondence, not authenticity or recognition accuracy. These results are unsigned. Track numbers are short-lived continuity estimates within this recording, not identities. No live camera, identity tracking, learned scene interpretation or 100-camera acceptance is established.</p>
        {run.tracking && <p>Tracker: {run.tracking.method} · {run.tracking.tracks.length} tracks{run.tracking.tracks_dropped ? ` · ${run.tracking.tracks_dropped} not retained` : ''}.</p>}
      </details>
    </>}
  </section>;
}

function TrackSummary({ run, onSeek }) {
  const rows = trackRows(run.tracking, run.trace.frames), classes = Object.entries(run.tracking.classes || {});
  return <section className="recognition-tracks" aria-label="Tracked people and objects">
    <h2>Tracks <small>{run.tracking.tracks.length}</small></h2>
    <p>Each track follows one box across sampled frames. It is not an identity: tracks can switch where objects cross, and someone who leaves and returns starts a new track.</p>
    {classes.length ? <ul className="recognition-counts">{classes.map(([label, c]) => <li key={label}><span>{label}</span><strong>{c.tracks}</strong><small>longest {c.longest_duration_seconds.toFixed(1)} s · median {c.median_duration_seconds.toFixed(1)} s</small></li>)}</ul>
      : <p>No track was confirmed. A track needs a confident box in two consecutive samples.</p>}
    {rows.length > 0 && <div className="recognition-track-list">{rows.map(t => <button key={t.id} className="recognition-event" disabled={t.frame === null} onClick={() => onSeek(t.frame)}>
      <span>#{t.id} {t.label} · +{t.first_seconds.toFixed(1)}s → +{t.last_seconds.toFixed(1)}s · {t.duration_seconds.toFixed(1)} s</span>
      <span>{Object.entries(t.zones).filter(([, z]) => z.seconds > 0).map(([name, z]) => `${z.seconds.toFixed(1)} s in ${name}`).join(' · ') || `${t.hits} samples`} · View</span>
    </button>)}</div>}
    {run.tracking.tracks.length > rows.length && <p className="hint">Showing the {rows.length} longest of {run.tracking.tracks.length} tracks.</p>}
  </section>;
}
