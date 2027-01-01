import React, {useEffect, useRef, useState} from 'react';
import {Camera, Plus, Plug, PlugsConnected, X, ArrowClockwise, WarningCircle, Globe} from '@phosphor-icons/react';
import {feedRequest, localFeedOrigin, loopbackAddress, webcamController, visibleFeedTiles, frameDelayed, pictureAge, pictureShown, pictureGone, WEBCAM_KEY} from './live-feeds.mjs';
import './live-feeds.css';
import ClipCapture from './ClipCapture.jsx';
import {backdropDismiss} from './dialog-dismiss.mjs';
import {LiveOverlay, LiveTileAI} from './LiveDetection.jsx';
import {liveDetector, captureJpeg, liveObservationEvent, liveSetupInfo} from './live-ai.mjs';
import LiveTimelines, {LiveAreas, SavedLive} from './LiveTimelines.jsx';
import {timelineFor, peekTimeline, LIVE_GAP_SECONDS} from './live-timeline.mjs';
import {greyCopy} from './picture-health.mjs';
import {analysisRequest} from './local-analysis.mjs';
import {pendingLiveReviews, canStartLiveReview, pruneLiveReviews, retainedLiveTiles, LIVE_REVIEW_LIMIT_MESSAGE} from './live-review.mjs';

const guide = 'https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/local-camera-feeds.md';
const publicGuide = 'https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/public-webcams.md';
const aiGuide = 'https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/live-detection.md';
const AI_RULES_KEY = 'dvr.live.rules';
export default function LiveMonitor({onZoneStill, queue, visibleTiles=4, onCount, pageHidden, clip, onClip, onReviewClip, capturePending, onCaptureBusy, onLiveObservation, onPendingLiveChange, onConfigureCamera, onConnectControlReady}) {
  const [webcam, setWebcam] = useState({state:'disconnected', message:'No webcam connected'});
  const [devices, setDevices] = useState([]), [device, setDevice] = useState(() => { try { return localStorage.getItem(WEBCAM_KEY) || ''; } catch { return ''; } });
  const [catalog, setCatalog] = useState(null), [source, setSource] = useState('');
  const [feeds, setFeeds] = useState([]), [setup, setSetup] = useState(''), [error, setError] = useState('');
  const [working, setWorking] = useState(false), [selected, setSelected] = useState('webcam');
  const video = useRef(), dialog = useRef(), token = useRef(''), sessions = useRef(new Map());
  const generation = useRef(0), busy = useRef(false), alive = useRef(true);
  const controller = useRef(null), shown = useRef(new Set());
  // Live AI: one explicit detector per tile, created only by Start AI.
  const [aiInfo, setAiInfo] = useState({state:'unknown'}), [aiStates, setAiStates] = useState({}), [, setClock] = useState(0);
  const [aiChecking, setAiChecking] = useState(false);
  const aiRequest = useRef(null);
  const [aiRules, setAiRules] = useState(() => { try { return localStorage.getItem(AI_RULES_KEY) || ''; } catch { return ''; } });
  const detectors = useRef(new Map()), pictures = useRef(new Map());
  const aiStatesRef = useRef({}), liveSourceIds = useRef([]);
  const webcamFrames = useRef({count:-1, at:0}), webcamState = useRef('');
  webcamState.current = webcam.state;
  const sending = useRef(new Set()), [sendingIds, setSendingIds] = useState(new Set());
  if (!controller.current) controller.current = webcamController(navigator.mediaDevices, state => { if (alive.current) setWebcam(state); });
  const local = localFeedOrigin(window.location), loopbackUrl = loopbackAddress(window.location);
  const publicMode = setup === 'public';
  const choices = (catalog?.sources || []).filter(s => publicMode ? s.kind?.startsWith('public-') : s.kind === 'rtsp');
  const chosen = choices.find(s => s.id === source);
  const webcamActive = ['connecting','live','interrupted'].includes(webcam.state);
  const networkActive = feeds.filter(f => ['connecting','live'].includes(f.state)).length;
  const active = networkActive + (webcamActive ? 1 : 0);
  const live = feeds.filter(f => f.state === 'live').length + (webcam.state === 'live' ? 1 : 0);
  const sourceTiles = [
    ...(webcam.state !== 'disconnected' || webcam.message !== 'No webcam connected' ? [{id:'webcam', name:'This computer’s webcam', state:webcam.state, message:webcam.message}] : []),
    ...feeds,
  ];
  liveSourceIds.current = sourceTiles.map(source => source.id);
  function sync() { if (alive.current) setFeeds([...sessions.current.values()].map(({abort, ...s}) => s)); }
  function publishAi(states) {
    if (!alive.current) return;
    const next = pruneLiveReviews(states, liveSourceIds.current);
    if (next === aiStatesRef.current) return;
    aiStatesRef.current = next; setAiStates(next);
    onPendingLiveChange?.(pendingLiveReviews(next));
  }
  function updateAi(id, state) { publishAi({...aiStatesRef.current,[id]:state}); }
  useEffect(() => { publishAi(aiStatesRef.current); }, [feeds,webcam.state,webcam.message]);
  const aiChoices = aiInfo.live?.rules?.filter(r => r.models.includes(aiInfo.live.models[0]?.id)) || [];
  const aiRule = aiChoices.find(r => r.id === aiRules) || aiChoices[0];
  const aiReady = aiInfo.state === 'ready' && Boolean(aiRule);
  async function loadAi() {
    if (!local) { setAiInfo({state:'unavailable', message:'Live AI runs in the local app at http://127.0.0.1.'}); return; }
    aiRequest.current?.abort();
    const request = new AbortController(); aiRequest.current = request;
    setAiChecking(true);
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(4000)]);
      const value = await (await analysisRequest('/session', {signal})).json();
      if (!alive.current || aiRequest.current !== request || request.signal.aborted) return;
      setAiInfo(liveSetupInfo(value));
    } catch {
      if (alive.current && aiRequest.current === request && !request.signal.aborted)
        setAiInfo({state:'unavailable', message:'Live AI needs the local analysis service. Start the app with Start-Mac.command or the PC launcher.'});
    } finally {
      if (alive.current && aiRequest.current === request) setAiChecking(false);
    }
  }
  // A disconnected network camera returns with a new id, so its timeline follows the configured source.
  const timelineKey = tile => tile?.source || tile?.id;
  function pictureIsNew(id) {
    const now = performance.now();
    if (id !== 'webcam') { const feed = sessions.current.get(id); return Boolean(feed) && pictureAge(feed, now) <= LIVE_GAP_SECONDS; }
    const count = video.current?.getVideoPlaybackQuality?.().totalVideoFrames, seen = webcamFrames.current;
    if (count === undefined || count !== seen.count) webcamFrames.current = {count, at:now};
    return webcamState.current === 'live' && now - webcamFrames.current.at <= LIVE_GAP_SECONDS * 1000;
  }
  function stopAi(id, message = '', reason = '') {
    const detector = detectors.current.get(id);
    if (!detector) return;
    detector.stop(message, reason); detectors.current.delete(id);
  }
  function startAi(tile) {
    const previous = detectors.current.get(tile.id);
    if (!aiReady || ['starting','live'].includes(previous?.snapshot.state)) return;
    if (!canStartLiveReview(aiStatesRef.current,tile.id)) {setError(LIVE_REVIEW_LIMIT_MESSAGE); return;}
    setError('');
    const sessionToken = aiInfo.token;
    // A failed or stopped detector is replaced; its unsent observations carry over.
    detectors.current.delete(tile.id);
    const timeline = timelineFor(timelineKey(tile), tile.name);
    let fresh = true, grey = null;
    const detector = liveDetector({token:sessionToken, model:aiInfo.live.models[0].id, rules:aiRule.id, camera:tile.name,
      observations:(aiStatesRef.current[tile.id]?.observations || []).filter(o => !o.sent),
      observationsDropped:aiStatesRef.current[tile.id]?.observationsDropped || 0,
      // The same picture that goes to AI also gives a small grey copy for picture health. Only its numbers are kept.
      capture: () => { fresh = pictureIsNew(tile.id); grey = greyCopy(pictures.current.get(tile.id)); return captureJpeg(pictures.current.get(tile.id)); },
      onChange: snapshot => {
        if (detectors.current.get(tile.id) !== detector) return;
        timeline.observe(snapshot, {fresh, grey}); // Also while leaving Monitor, so the stop is recorded.
        if (!alive.current) return;
        updateAi(tile.id,{...snapshot,cameraName:tile.name});
        if (snapshot.state === 'failed' && snapshot.errorCode === 'SESSION') {
          // Another tile may report an old session after a successful recheck.
          // Only the setup that supplied this detector's token can be expired.
          setAiInfo(current => current.token === sessionToken ? {state:'unavailable', message:'The local AI session expired. Choose Check again, then Start AI when ready. Your preview and unsent observations are preserved.'} : current);
        }
      }});
    detectors.current.set(tile.id, detector); void detector.start();
  }
  async function sendObservation(id, observationId) {
    const item = aiStatesRef.current[id]?.observations?.find(o => o.observation.id === observationId);
    if (!item || item.sent || !onLiveObservation || sending.current.size) return;
    sending.current.add(observationId); setSendingIds(new Set(sending.current));
    try {
      if (!await onLiveObservation(liveObservationEvent(item.observation, item.session, item.capturedAt), item.still)) return;
      const detector = detectors.current.get(id);
      if (detector) detector.markSent(observationId);
      else {
        const state = aiStatesRef.current[id];
        if (state) updateAi(id,{...state,observations:state.observations.map(o => o.observation.id === observationId ? {...o,sent:true,still:null} : o)});
      }
    } catch (err) { if (alive.current) setError(err.message); }
    finally {
      sending.current.delete(observationId);
      if (alive.current) setSendingIds(new Set(sending.current));
    }
  }
  function dismissObservation(id, observationId) {
    if (sending.current.has(observationId)) return;
    const detector = detectors.current.get(id);
    if (detector) detector.dismiss(observationId);
    else {
      const state = aiStatesRef.current[id];
      if (state) updateAi(id,{...state,observations:state.observations.filter(o => o.observation.id !== observationId)});
    }
  }
  async function disconnect(id) {
    stopAi(id, '', 'disconnected');
    const s = sessions.current.get(id);
    if (!s) return;
    s.abort?.abort(); if (s.image) URL.revokeObjectURL(s.image);
    sessions.current.delete(id); sync();
    try { await feedRequest(`/${id}/disconnect`, {token:s.token, body:{}, signal:AbortSignal.timeout(4000)}); }
    catch { if (alive.current) setError('Disconnect could not be confirmed. This preview will stop after its 15-second lease expires.'); }
  }
  function stopAll(message = 'Disconnected', reason = 'disconnected') {
    for (const id of [...detectors.current.keys()]) stopAi(id, 'AI stopped with the preview.', reason);
    generation.current++; controller.current.stop(message);
    for (const id of [...sessions.current.keys()]) void disconnect(id);
    busy.current = false; if (alive.current) setWorking(false);
  }
  useEffect(() => {
    alive.current = true;
    const leave = () => stopAll('Preview stopped because this page closed.');
    window.addEventListener('pagehide', leave);
    return () => {
      alive.current = false; aiRequest.current?.abort(); aiRequest.current = null; stopAll();
      // A submitted Send may outlive this view. Keep only its one still alive.
      aiStatesRef.current = {}; pictures.current.clear();
      onCount(0); onPendingLiveChange?.(0); window.removeEventListener('pagehide', leave);
    };
  }, []);
  useEffect(() => { onCount(live); }, [live, onCount]);
  useEffect(() => { void loadAi(); }, []);
  // Boxes expire with their frame; tick while any AI runs so stale boxes disappear.
  const aiRunning = Object.values(aiStates).some(a => ['starting','live'].includes(a.state));
  useEffect(() => { if (!aiRunning) return; const timer = setInterval(() => setClock(performance.now()), 250); return () => clearInterval(timer); }, [aiRunning]);
  // AI follows its picture: it stops when the source stops receiving or leaves the wall.
  useEffect(() => {
    for (const id of [...detectors.current.keys()]) {
      const tile = id === 'webcam' ? (webcam.state === 'live' || webcam.state === 'interrupted' ? {id} : null) : feeds.find(f => f.id === id && f.state === 'live');
      if (!tile) stopAi(id, 'AI stopped because the source stopped.', 'disconnected');
      else if (!shown.current.has(id)) stopAi(id, 'AI stopped because this camera left the wall.', 'off-wall');
    }
  });
  useEffect(() => { if (pageHidden) { stopAll('Preview stopped while the page was hidden. Connect again when ready.', 'hidden'); setSetup(''); } }, [pageHidden]);
  // Tiles remount when the displayed set changes. Attach the stream to every new element, but never reload an attached one.
  function attachVideo(el) {
    video.current = el;
    if (el) pictures.current.set('webcam', el); else pictures.current.delete('webcam');
    if (!el || el.srcObject === (webcam.stream || null)) return;
    el.srcObject = webcam.stream || null;
    if (webcam.stream) el.play().catch(err => { if (err.name !== 'AbortError') controller.current.stop('Playback was blocked. Connect again to resume.'); });
  }
  const setupOpen = Boolean(setup);
  useEffect(() => {
    // Return focus to the control that opened the dialog, not to a source-type button inside it.
    if (!setupOpen) return;
    const previous = document.activeElement; dialog.current.showModal();
    return () => {
      // The first-run onboarding button disappears when a source becomes active.
      // Never restore focus to a detached element after successful connection.
      const fallback = document.querySelector('.live-heading .button.amber');
      (previous?.isConnected ? previous : fallback)?.focus();
    };
  }, [setupOpen]);
  useEffect(() => {
    let disposed = false, timer;
    async function poll() {
      // Sequential requests and no backlog. One retained frame per channel.
      for (const s of sessions.current.values()) {
        if (disposed || !['connecting','live'].includes(s.state)) continue;
        s.abort = new AbortController(); const deadline = setTimeout(() => s.abort.abort(), 4000);
        try {
          const next = await (await feedRequest(`/${s.id}`, {token:s.token, signal:s.abort.signal})).json();
          if (disposed || !sessions.current.has(s.id)) continue;
          Object.assign(s, next, {polledAt:performance.now()});
          // Status polls keep every lease alive; only tiles on the wall download frames.
          if (s.state === 'live' && shown.current.has(s.id)) {
            const response = await feedRequest(`/${s.id}/frame`, {token:s.token, signal:s.abort.signal});
            const blob = await response.blob();
            if (blob.size > 512 * 1024 || blob.type !== 'image/jpeg') throw Error('Unsupported preview frame. Reconnect the channel.');
            if (disposed || !sessions.current.has(s.id)) continue;
            const old = s.image; s.image = URL.createObjectURL(blob); if (old) URL.revokeObjectURL(old); pictureShown(s);
          } else if (s.state !== 'live' && s.image) { URL.revokeObjectURL(s.image); s.image = ''; pictureGone(s); }
          s.misses = 0;
        } catch (err) {
          // One slow reply from the local service (for example during a large result download) is not a lost camera.
          // Three consecutive misses stay inside the 15-second lease.
          if (!disposed && sessions.current.has(s.id) && (s.misses = (s.misses || 0) + 1) >= 3) {
            s.state = 'failed';
            s.error = {message:`${err.name === 'AbortError' ? 'Preview requests timed out.' : err.message} Check the local service and reconnect. The camera lease expires within 15 seconds.`};
            if (s.image) URL.revokeObjectURL(s.image); s.image = '';
          }
        } finally { clearTimeout(deadline); }
        sync();
      }
      if (!disposed) timer = setTimeout(poll, 250);
    }
    poll();
    return () => { disposed = true; clearTimeout(timer); for (const s of sessions.current.values()) s.abort?.abort(); };
  }, []);
  async function refreshDevices(quiet = false) {
    if (!quiet) setError('');
    try {
      if (!navigator.mediaDevices?.enumerateDevices) throw Error('Open this app on HTTPS or localhost to use a webcam.');
      const list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
      if (!alive.current) return;
      // Before permission, device ids are hidden; keep the remembered choice until real ids are listed.
      setDevices(list); setDevice(d => !list.some(v => v.deviceId) || list.some(v => v.deviceId === d) ? d : '');
      if (!list.length && !quiet) setError('No webcam is visible. Attach a camera and check browser permissions.');
    } catch (err) { if (!quiet) setError(err.message); }
  }
  function chooseDevice(id) { setDevice(id); try { id ? localStorage.setItem(WEBCAM_KEY, id) : localStorage.removeItem(WEBCAM_KEY); } catch { /* A remembered camera is only a convenience. */ } }
  // Hot-plugged cameras appear without a manual refresh; labels arrive once permission is granted.
  useEffect(() => {
    const media = navigator.mediaDevices, changed = () => { void refreshDevices(true); };
    media?.addEventListener?.('devicechange', changed);
    void refreshDevices(true);
    return () => media?.removeEventListener?.('devicechange', changed);
  }, []);
  useEffect(() => { if (webcam.state === 'live') void refreshDevices(true); }, [webcam.state]);
  async function refreshDvr() {
    if (busy.current) return;
    busy.current = true; setWorking(true); setError(''); const ticket = generation.current;
    try {
      const value = await (await feedRequest('/session', {signal:AbortSignal.timeout(4000)})).json();
      if (!value.token || !Array.isArray(value.sources)) throw Error('Open the local app with a DVR source configuration.');
      if (ticket !== generation.current || !alive.current) return;
      token.current = value.token; setCatalog(value);
      const options = value.sources.filter(s => publicMode ? s.kind?.startsWith('public-') : s.kind === 'rtsp');
      setSource(s => options.some(v => v.id === s) ? s : options[0]?.id || '');
    } catch (err) { if (ticket === generation.current && alive.current) setError(err.name === 'TimeoutError' ? 'Local service did not respond. Check it and retry.' : err.message); }
    finally { if (ticket === generation.current && alive.current) { setWorking(false); busy.current = false; } }
  }
  async function connectDvr() {
    if (busy.current || !chosen || active >= 4) return;
    busy.current = true; setWorking(true); setError(''); const ticket = generation.current, sessionToken = token.current;
    try {
      const state = await (await feedRequest('/connect', {token:sessionToken, body:{source}, signal:AbortSignal.timeout(4000)})).json();
      if (ticket !== generation.current || !alive.current) {
        await feedRequest(`/${state.id}/disconnect`, {token:sessionToken, body:{}, signal:AbortSignal.timeout(4000)}); return;
      }
      // A new explicit connection replaces terminal previews, never active ones.
      for (const [id, previous] of sessions.current) {
        if (!['connecting','live'].includes(previous.state)) {
          previous.abort?.abort(); if (previous.image) URL.revokeObjectURL(previous.image);
          sessions.current.delete(id);
        }
      }
      if (!webcamActive) controller.current.stop('No webcam connected');
      sessions.current.set(state.id, {...state, token:sessionToken, image:''}); sync(); setSelected(state.id); setSetup('');
    } catch (err) { if (ticket === generation.current && alive.current) setError(`${err.name === 'TimeoutError' ? 'The service did not respond.' : err.message} If a connection started, its lease expires within 15 seconds.`); }
    finally { if (ticket === generation.current && alive.current) { setWorking(false); busy.current = false; } }
  }
  function closeSetup() {
    generation.current++; busy.current = false; setWorking(false);
    if (webcam.state === 'connecting') controller.current.stop('Camera connection cancelled.');
    setSetup('');
  }
  function openSetup(kind = 'webcam') { setError(''); setSetup(kind); }
  function switchSetup(kind) {
    if (kind === setup) return;
    if (webcam.state === 'connecting') controller.current.stop('Camera connection cancelled.');
    generation.current++; busy.current=false; setWorking(false); setError(''); setSource(''); setSetup(kind);
  }
  const tiles = [...sourceTiles, ...retainedLiveTiles(aiStates,liveSourceIds.current)];
  const pendingReviews = pendingLiveReviews(aiStates);
  const reviewFull = !canStartLiveReview(aiStates,null);
  const displayed = visibleFeedTiles(tiles, selected, visibleTiles);
  shown.current = new Set(displayed.map(t => t.id));
  const renderNow = performance.now();
  return <div className="live-monitor">
    <div className="live-heading"><div><p className="eyebrow">YOUR CAMERAS · LOCAL PREVIEW</p><h1>Monitor <span>{live} receiving</span></h1></div>
      <div className="review-actions"><button className="button" disabled={!active} onClick={() => stopAll()}>Disconnect all</button>
        <button ref={onConnectControlReady} className="button amber" onClick={() => openSetup()} disabled={active >= 4}><Plus />Connect source</button></div></div>
    <div className="live-boundary"><span className={`connection-dot ${live ? 'receiving' : ''}`} />
      <span>{live ? 'Receiving source images' : 'Connect a webcam, local DVR or approved public webcam'}</span><span className="live-scope">Audio off · clip recording and live AI start only when you choose</span></div>
    {tiles.length > 0 && <div className="live-ai-settings" aria-label="Live AI settings">
      <span className={`connection-dot ${aiRunning ? 'receiving' : ''}`} />
      {aiInfo.state === 'ready' ? <>
        <span role="status">Live AI · {aiInfo.live.models[0]?.name} · runs on this computer, up to {aiInfo.live.limits.active_sessions} cameras</span>
        {aiChoices.length > 1 && <label>Rules<select aria-label="Live AI rules" value={aiRule?.id || ''} disabled={aiRunning} onChange={e => { setAiRules(e.target.value); try { localStorage.setItem(AI_RULES_KEY, e.target.value); } catch { /* convenience only */ } }}>
          {aiChoices.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}
        {aiChoices.length === 1 && <span className="live-ai-rule">Rules: {aiRule.name}</span>}
      </> : <span role="status">{aiInfo.state === 'unknown' || aiChecking ? 'Checking for local AI…' : aiInfo.message}</span>}
      {aiInfo.state === 'unavailable' && local && <button className="text-button" disabled={aiChecking} onClick={loadAi}><ArrowClockwise/>{aiChecking ? 'Checking…' : 'Check again'}</button>}
      <a href={aiGuide} target="_blank" rel="noreferrer">How live AI works</a>
    </div>}
    {pendingReviews > 0 && <p className="live-review-summary" role="status">{pendingReviews} unsent live {pendingReviews === 1 ? 'observation' : 'observations'} · temporary in this tab. Send to Events or dismiss before leaving Monitor.</p>}
    {reviewFull && <p className="live-ai-error" role="status">{LIVE_REVIEW_LIMIT_MESSAGE}</p>}
    <ClipCapture stream={webcam.stream} hidden={pageHidden} clip={clip} onClip={onClip} onReview={onReviewClip} capturePending={capturePending} onCaptureBusy={onCaptureBusy} />
    {error && !setup && <p className="feed-error" role="alert"><WarningCircle />{error}</p>}
    <div className="monitor-layout">
      <section className={`camera-wall ${!tiles.length ? 'wall-empty' : `wall-${Math.min(4, Math.max(1, displayed.length))}`}`} aria-label="Camera wall">
        {!tiles.length && <div className="monitor-welcome" role="region" aria-label="Start camera monitoring">
          <span className="monitor-welcome-icon"><Camera size={36} weight="duotone" aria-hidden="true"/></span>
          <p className="eyebrow">REAL SOURCES · EXPLICIT CONTROL</p>
          <h2>Your cameras belong here</h2>
          <p>Choose how you want to connect. A preview appears only after you approve the source, and no AI or recording starts automatically.</p>
          <div className="monitor-welcome-paths" role="group" aria-label="Camera source shortcuts">
            <button type="button" onClick={() => openSetup('webcam')} disabled={active >= 4}>
              <Camera size={20} aria-hidden="true"/><span>Computer webcam<small>Built-in or USB camera</small></span>
            </button>
            <button type="button" onClick={() => openSetup('dvr')} disabled={active >= 4}>
              <Plug size={20} aria-hidden="true"/><span>Local DVR / IP camera<small>Configured private LAN source</small></span>
            </button>
            <button type="button" onClick={() => openSetup('public')} disabled={active >= 4}>
              <Globe size={20} aria-hidden="true"/><span>Approved public webcam<small>Permitted HTTPS source</small></span>
            </button>
          </div>
          <small className="monitor-welcome-footnote">No sample feeds · no microphone · no automatic streaming · connect only when ready</small>
        </div>}
        {displayed.map(t => <article key={t.id} className={`camera-tile live-tile ${selected === t.id ? 'selected' : ''}`} onClick={() => setSelected(t.id)} aria-label={`${t.name} ${t.reviewOnly ? 'retained observations' : 'preview'}`}>
          {t.reviewOnly ? <div className="retained-live-heading"><strong>{t.name}</strong><p>Preview stopped. Unsent analyzed stills stay available for review.</p></div> : <div className="live-picture">
            {t.id === 'webcam' && webcam.stream && <video ref={attachVideo} autoPlay muted playsInline aria-label="Webcam video" />}
            {t.id !== 'webcam' && t.image && <img ref={el => { if (el) pictures.current.set(t.id, el); else pictures.current.delete(t.id); }} src={t.image} alt={`${t.name} current preview frame`} onError={() => {const s=sessions.current.get(t.id); if(s){s.state='failed';s.error={message:'The browser could not display this frame. Disconnect and retry.'};URL.revokeObjectURL(s.image);s.image='';sync();}}} />}
            {((t.id === 'webcam' && t.state !== 'live') || (t.id !== 'webcam' && !t.image)) && <div className="feed-placeholder"><Camera size={34}/><h3>{t.state === 'connecting' ? 'Connecting…' : t.state === 'failed' ? 'Connection needs attention' : t.state === 'interrupted' ? 'Frames interrupted' : t.state === 'live' ? 'Waiting for frames' : 'Preview stopped'}</h3>
              <p>{t.message || t.error?.message || 'Waiting for the first image from this source…'}</p></div>}
            <LiveAreas timeline={peekTimeline(timelineKey(t))} size={peekTimeline(timelineKey(t))?.size} />
            {aiStates[t.id] && <LiveOverlay ai={aiStates[t.id]} now={renderNow} />}
            <div className="live-tile-heading"><strong>{t.name}</strong><span className={`feed-status ${t.state}${t.state === 'live' && frameDelayed(t) ? ' delayed' : ''}`}>{t.state === 'live' ? frameDelayed(t) ? 'Delayed' : 'Receiving' : t.state}</span></div>
          </div>}
          {t.kind?.startsWith('public-') && <div className="public-source-credit"><a href={t.provider_url} target="_blank" rel="noreferrer noopener">{t.provider} ↗</a><span>{t.kind === 'public-jpeg' ? `Snapshot · refresh ${t.refresh_seconds}s` : 'Public MJPEG · preview ≤ 4 fps'}{t.frame_age_seconds != null ? ` · retrieved ${Math.floor(t.frame_age_seconds)}s ago` : ''}</span><small>Provider capture time and freshness unverified</small></div>}
          {(t.state === 'live' || aiStates[t.id]?.state === 'failed' || aiStates[t.id]?.observations?.length > 0) && <LiveTileAI ai={aiStates[t.id]} available={aiReady && t.state === 'live' && canStartLiveReview(aiStates,t.id)} reviewOnly={t.reviewOnly} disabledReason={reviewFull ? LIVE_REVIEW_LIMIT_MESSAGE : ''} sending={sendingIds} now={renderNow}
            onStart={() => startAi(t)} onStop={() => stopAi(t.id)} onSend={i => sendObservation(t.id, i)} onDismiss={i => dismissObservation(t.id, i)} />}
          {t.reviewOnly ? <p className="live-review-summary">Temporary review only · preview and AI stopped in this page</p> : <div className="live-tile-controls" onClick={e => e.stopPropagation()}><span>{t.id === 'webcam' ? 'Webcam · video only' : t.kind?.startsWith('public-') ? 'Internet source · local preview' : `DVR · sampled preview ≤ 4 fps${Number.isFinite(t.frame_age_seconds) ? ` · frame ${t.frame_age_seconds < 1 ? '<1' : Math.floor(t.frame_age_seconds)}s ago` : ''}`}</span>
            {onZoneStill && t.state === 'live' && <button className="text-button" onClick={e => {
              const picture = e.currentTarget.closest('article')?.querySelector('.live-picture video, .live-picture > img');
              onZoneStill(picture, t.name);
            }}>Use for zones</button>}
            <button className="text-button" onClick={() => t.id === 'webcam'
              ? controller.current.stop(['failed','disconnected'].includes(t.state) ? 'No webcam connected' : 'Disconnected')
              : disconnect(t.id)}>{t.state === 'connecting' ? 'Cancel' : ['failed','disconnected'].includes(t.state) ? 'Remove' : 'Disconnect'}</button>
            {t.id === 'webcam' && ['failed','disconnected'].includes(t.state) && <button className="text-button" onClick={() => openSetup()}>Reconnect</button>}</div>}
        </article>)}
      </section>{queue}
    </div>
    <section className="sources live-sources" aria-label="Camera sources"><div className="source-heading"><h2>Camera sources <span>{tiles.length}</span></h2><span>Up to 4 preview connections · disconnect on leaving Monitor</span></div>
      <div className="live-source-strip">{tiles.map(t => <button key={t.id} className={`live-source ${selected === t.id ? 'active' : ''}`} onClick={() => setSelected(t.id)} aria-pressed={selected === t.id}><Camera/><span>{t.name}<small>{t.reviewOnly ? 'Unsent observations' : t.state === 'live' ? 'Receiving frames' : t.state}</small></span></button>)}
        {!tiles.length && <p>No saved footage is being presented as a camera feed.</p>}
        <button className="text-button" onClick={() => openSetup('dvr')}><Plug/>Set up local DVR</button><button className="text-button" onClick={() => openSetup('public')}><Globe/>Public webcams</button></div>
    </section>
    <LiveTimelines selected={timelineKey(tiles.find(t => t.id === selected))} onOutline={() => setClock(performance.now())} />
    <SavedLive />
    {setup && <dialog className="modal wide feed-dialog" ref={dialog} aria-labelledby="feed-dialog-title" onCancel={e => {e.preventDefault(); closeSetup();}} {...backdropDismiss(closeSetup)}>
      <div className="modal-heading"><div><p className="eyebrow">EXPLICIT CONNECTION · SOURCE PREVIEW</p><h2 id="feed-dialog-title">Connect a camera source</h2></div><button className="icon-button" aria-label="Close connection setup" onClick={closeSetup}><X/></button></div>
      <div className="feed-kind" role="group" aria-label="Source type"><button className={`button ${setup === 'webcam' ? 'active' : ''}`} aria-pressed={setup === 'webcam'} onClick={() => switchSetup('webcam')}><Camera/>This computer’s webcam</button><button className={`button ${setup === 'dvr' ? 'active' : ''}`} aria-pressed={setup === 'dvr'} onClick={() => switchSetup('dvr')}><Plug/>Local DVR / IP camera</button><button className={`button ${publicMode ? 'active' : ''}`} aria-pressed={publicMode} onClick={() => switchSetup('public')}><Globe/>Public internet webcam</button></div>
      {setup === 'webcam' ? <div className="feed-setup-body"><h3>Use a built-in or USB webcam</h3><p>Your browser will ask for camera permission. Video stays in this browser. The microphone stays off.</p>
        <label>Webcam<select aria-label="Webcam" value={device} onChange={e => chooseDevice(e.target.value)} disabled={webcamActive}><option value="">Browser default camera</option>{devices.filter(d=>d.deviceId).map((d,i)=><option key={d.deviceId} value={d.deviceId}>{d.label || `Camera ${i+1}`}</option>)}</select></label>
        <button className="text-button" onClick={() => refreshDevices()}><ArrowClockwise/>Refresh devices</button>
        <p className={webcam.state === 'failed' ? 'feed-error' : 'hint'} role="status">{webcam.message}</p>
        <div className="review-actions"><button className="button amber" disabled={webcamActive || active >= 4} onClick={async () => {setSelected('webcam');await controller.current.connect(device);}}>Connect webcam</button>
          {webcamActive && <button className="button" onClick={() => controller.current.stop('Camera connection cancelled.')}>{webcam.state === 'connecting' ? 'Cancel connection' : 'Disconnect webcam'}</button>}
          {webcam.state === 'live' && <button className="button" onClick={closeSetup}>View camera wall</button>}</div>
      </div> : <div className="feed-setup-body"><h3>{publicMode ? 'Choose an approved public webcam' : 'Choose an RTSP channel on your LAN'}</h3><p>{publicMode ? 'Use a provider-published direct HTTPS JPEG or MJPEG endpoint with permission for public viewing. Connecting sends this computer’s public IP and the requested path to that provider. Your local feeds and recordings are not uploaded.' : 'The local app bridges a configured DVR channel into this browser. Each channel has its own RTSP path. It connects only when you press Connect DVR channel.'}</p>
        {!local && <p className="feed-error">Network source access needs the local app at http://127.0.0.1. {loopbackUrl ? <a href={loopbackUrl}>Open this page at 127.0.0.1</a> : 'Open the installed app to connect.'}</p>}
        <button className="button" disabled={!local || working} onClick={refreshDvr}><ArrowClockwise/>{publicMode ? 'Load approved public webcams' : catalog ? 'Refresh DVR sources' : 'Load configured DVR sources'}</button>
        {catalog && <><label>{publicMode ? 'Public webcam' : 'DVR channel'}<select aria-label={publicMode ? 'Public webcam' : 'DVR channel'} value={source} onChange={e=>setSource(e.target.value)} disabled={working}><option value="">Choose a source…</option>{choices.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          {!choices.length && <p>{publicMode ? 'No public webcams approved yet. Add a permitted direct HTTPS source, attribution and provider page to local-feeds.json, then restart the app. Loading this list does not contact providers.' : 'No DVR channels configured. Use guided source setup, then return here to load the saved channel. Saving a source does not connect or record.'}</p>}
          {publicMode && chosen && <p className="public-source-credit"><a href={chosen.provider_url} target="_blank" rel="noreferrer noopener">{chosen.provider} · provider page ↗</a><span>{chosen.kind === 'public-jpeg' ? `Periodic JPEG snapshots · refresh ${chosen.refresh_seconds}s; provider capture time unverified.` : 'MJPEG motion preview · at most 4 displayed frames per second.'}</span></p>}
          {!catalog.ready && <p className="feed-error">OpenCV is unavailable. Install the local edge requirements on Linux or Windows and restart the app.</p>}
          <button className="button amber" disabled={!chosen || working || !catalog.ready || active >= 4} onClick={connectDvr}><PlugsConnected/>{working ? 'Connecting…' : publicMode ? 'Connect public webcam' : 'Connect DVR channel'}</button></>}
        {!publicMode && onConfigureCamera && (!catalog || !choices.length) && <button className="button" onClick={() => {if (onConfigureCamera() === true) closeSetup();}}>Add camera or DVR source</button>}
        <p className="hint">{publicMode ? 'Use only intentionally published, permitted webcams. Public visibility alone does not grant reuse permission. HTTPS port 443 only; no logins, redirects, HTML players or HLS playlists. Previews stop on hidden pages and expire after 15 minutes.' : 'Use a read-only viewer account and a substream at or below 1080p. Credentials stay in the local source file; the browser receives channel names only.'}</p>
        <a href={publicMode ? publicGuide : guide} target="_blank" rel="noreferrer">{publicMode ? 'Public webcam guide and approval checklist' : 'DVR setup guide and supported connection format'}</a>
      </div>}
      {error && <p className="feed-error" role="alert">{error}</p>}
      <p className="feed-dialog-note">Previews stop when you leave Monitor, hide the page or disconnect. Network previews also end after 15 minutes. Recording recognition remains in the Recognition workspace.</p>
    </dialog>}
  </div>;
}
