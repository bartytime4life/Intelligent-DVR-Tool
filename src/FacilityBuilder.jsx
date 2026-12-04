import { requestSiteLocation } from "./facility-location.mjs";
import BuildingShapePicker from "./BuildingShapePicker.jsx";
import React, { useEffect, useMemo, useRef, useState, useContext } from "react";
import {
  MapPin,
  Buildings,
  Stack,
  VideoCamera,
  Path,
  CaretRight,
  CaretLeft,
  Check,
  Plus,
  ArrowCounterClockwise,
  ArrowClockwise,
  DownloadSimple,
  UploadSimple,
  Crosshair,
  Polygon,
  Trash,
  Play,
  Pause,
  MagnifyingGlass,
  WarningCircle,
  Printer,
  MapTrifold,
  X
} from "@phosphor-icons/react";
import "maplibre-gl/dist/maplibre-gl.css";
import "./facility.css";
import {
  STEPS,
  LIMITS,
  validateFacility,
  uid,
  centroid,
  rehearsalSeconds,
  routeLength,
  WALK_SPEED,
  routePoint,
  pointInPolygon,
  groundRange
} from "./facility.mjs";
import { createFacilityMap } from "./facility-map.mjs";
import { OpenMapStarter, MeasurementSummary, ConstructionGuide } from './FacilityStarter.jsx';
import { draftFacility, drawnSearchRectangle } from './facility-starter.mjs';
import { AddressSearch } from "./AddressSearch.jsx";
import { BASEMAPS, basemap, readBasemapPreference, writeBasemapPreference, fadeChoices, inAerialCoverage } from "./facility-basemap.mjs";
import LineDimensions from './LineDimensions.jsx';
import ShapeDimensions from './ShapeDimensions.jsx';
import FloorGeometry,{PointListEntry} from './FloorGeometry.jsx';
import FacilityStairs,{StairDestination} from './FacilityStairs.jsx';
import {stairAtStart,suggestedStair,stairPlacementIssue} from './facility-stair-placement.mjs';
import {addBuildingLevel} from './facility.mjs';
import {unitFactor, displayLength, unitLabel, enteredLength, localizeLengths, nextBuildingName, rotateShape, shapeBounds, suggestBuildingOffset, translateShape} from './facility-shape-edit.mjs';
import {formatDistance, formatDistanceRange, formatArea} from './facility-measurements.mjs';
import {formatCoveragePercent,formatReadoutNumber} from './readout-format.mjs';
import {createFloorOpening,createFloorPath,snapToBuilding,solidSpaceProblem,applyBuildingEdit,buildingMotion,fittingRectangle,reoriginPlan,SNAP_TOLERANCE} from './facility.mjs';
import {backdropDismiss} from './dialog-dismiss.mjs';
import FacilityLevels from './FacilityLevels.jsx';
import RoomSketch from './RoomSketch.jsx';
import RoomWallEditor from './RoomWallEditor.jsx';
import FacilityDoorways from './FacilityDoorways.jsx';
import FacilityWindows from './FacilityWindows.jsx';
import {WINDOW_WIDTH,placeWindow,windowFloorHeight} from './facility-windows.mjs';
import {DOOR_WIDTH,placeDoorway} from './facility-doorways.mjs';
import {roomAdditions} from './facility-room-sketch.mjs';
import FacilityZones from './FacilityZones.jsx';
import { createFacilityZone } from './facility-zones.mjs';
import FacilityCameraPreview from './FacilityCameraPreview.jsx';
import {useFacilityVisibility} from './use-facility-visibility.mjs';
import {rehearseVisibility,visibleAtPoint} from './facility-visibility.mjs';
import './facility-visibility.css';
import {useFacilityCoverage} from './use-facility-coverage.mjs';
import { DORI_NOTE, LENS_PRESETS, lensPreset, doriDistances, densityAtGround, PIXELS_WIDE, pixelsWideOK } from './facility-dori.mjs';
import { installerSheetHTML, installerSheetFilename } from './facility-installer.mjs';
import './facility-camera-planning.css';
const MeasurementUnits = React.createContext("metric");
import FacilityLibrary,{downloadFacilityData} from './FacilityLibrary.jsx';
import {facilityFilename} from './facility-library.mjs';
import {FacilityEmptyState} from './FacilitySwitcher.jsx';
const keyOf = { building: "buildings", camera: "cameras", room: "rooms", doorway:"doorways", window:"windows", label: "labels", zone: "zones", opening: "openings", stair: "stairs", path: "paths" };
const round = (n) => Math.round(n * 100) / 100;
function download(data){downloadFacilityData(data,facilityFilename(data));}
// Length fields keep the typed text and convert only a changed number; limits round outward so 3.28 ft still means 1 m.
function Field({ name, label, value, onChange, min, max, step = "any", type = "number", suffix, maxLength = 100 }) {
  const units=useContext(MeasurementUnits), length=suffix==='m',factor=length?unitFactor(units):1;
  const shown=String((length?displayLength(value,units):value) ?? ''), [text,setText]=useState(shown);
  const sent=useRef(value), base=useRef({value,units});
  useEffect(()=>{if(value!==sent.current || units!==base.current.units){sent.current=value;base.current={value,units};setText(shown);}},[value,units]);
  const lo=min===undefined?undefined:length?Math.floor(min/factor*100)/100:min, hi=max===undefined?undefined:length?Math.ceil(max/factor*100)/100:max;
  function change(t) {
    setText(t);
    if (type !== 'number') return onChange(t);
    if (t === '') { sent.current=''; return onChange(''); }
    const n=Number(t);
    let next=length?enteredLength(n,base.current.value,units):n;
    if (length && min!==undefined && next<min && n>=lo) next=min;
    if (length && max!==undefined && next>max && n<=hi) next=max;
    sent.current=next;onChange(next);
  }
  return <label className="facility-field"><span>{label}{suffix && <small>{length?unitLabel(units):suffix}</small>}</span><input name={name} aria-label={label} type={type} value={type==='number'?text:value ?? ''} required min={lo} max={hi} step={type === 'number' ? step : undefined} maxLength={type === 'text' ? maxLength : undefined} onChange={e=>change(e.target.value)}/></label>;
}
// Steps that can select an item kind in place; other kinds open their own step.
const STEP_KINDS = [[], ["building"], ["building", "room", "doorway", "window", "label", "opening", "path", "stair"], ["camera"], ["camera"], ["camera"], ["zone"]];
const HOME_STEP = { building: 1, room: 2, doorway:2, window:2, label: 2, opening: 2, path: 2, stair: 2, camera: 3, zone: 6 };
const SOLID_KINDS = { room: "Room", opening: "Floor opening", "floor-path": "Floor pathway" };
// onDirtyChange(true) while leaving would discard unsaved edits, drafts or memory-only facilities.
function FacilityBuilder({onDirtyChange,...props}) {
  const [libraryDirty,setLibraryDirty]=useState(false),[importDraft,setImportDraft]=useState(false);
  const dirtyCallback=useRef(onDirtyChange);dirtyCallback.current=onDirtyChange;
  useEffect(()=>{dirtyCallback.current?.(libraryDirty || importDraft);},[libraryDirty,importDraft]);
  useEffect(()=>()=>dirtyCallback.current?.(false),[]);
  useEffect(()=>{
    if(!importDraft)return;
    const warn=event=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
  },[importDraft]);
  return <FacilityLibrary onDirtyChange={setLibraryDirty}>{libraryProps=><FacilityEditor key={libraryProps.facilityId} {...props} {...libraryProps} onImportDraftChange={setImportDraft}/>}</FacilityLibrary>;
}
// After a map drag, mobile browsers can omit the compatibility click on an
// external form button. Submit a completed tap directly and suppress that click.
function MapFormSubmit({form,label,disabled,children}) {
  const touch = useRef(null);
  return <button type="submit" form={form} aria-label={label} className="facility-primary" disabled={disabled}
    onTouchStart={e=>{const p=e.touches.length===1?e.touches[0]:null;touch.current=p?[p.clientX,p.clientY]:null;}}
    onTouchCancel={()=>{touch.current=null;}}
    onTouchEnd={e=>{
      const start=touch.current,p=e.changedTouches[0];touch.current=null;
      if(disabled || !start || !p || Math.hypot(p.clientX-start[0],p.clientY-start[1])>10)return;
      const rect=e.currentTarget.getBoundingClientRect();
      if(p.clientX<rect.left || p.clientX>rect.right || p.clientY<rect.top || p.clientY>rect.bottom)return;
      e.preventDefault();e.currentTarget.form?.requestSubmit();
    }}>{children}</button>;
}

function FacilityEditor({onPreviewCount,initialPlan,facilityControls,persistencePending=false,persistenceSaved=true,onPersist,onDraftChange,onImportFacilities,onOpenImport,onImportDraftChange}) {
  const initial=useRef({plan:initialPlan,status:'Ready to edit',error:''});
  const [siteDirty,setSiteDirty]=useState(false),[shapePending,setShapePending]=useState(false),[linePending,setLinePending]=useState(false);
  const [routePointsPending,setRoutePointsPending]=useState(false),[pathPointsPending,setPathPointsPending]=useState(false),[starterPending,setStarterPending]=useState(false);
  const [shapeOpen,setShapeOpen] = useState(false), [shapePreview,setShapePreview] = useState(null);
  const positionPick = useRef(null), newBuildingFocus = useRef(null), properties = useRef(null);
  const [zoneDirty, setZoneDirty] = useState(false);
  const [mapFocus, setMapFocus] = useState(false), [helpOpen, setHelpOpen] = useState(false);
  const [calibrationMapPick,setCalibrationMapPick]=useState(null);
  const mapCalibrationRequest=useRef(null);
  const [measurements, setMeasurements] = useState(true), [units, setUnits] = useState(()=>{try{return localStorage.getItem("dvr.facility.units")==="imperial"?"imperial":"metric";}catch{return "metric";}}), [mapBearing, setMapBearing] = useState(-27);
  const [pickedOrigin,setPickedOrigin]=useState(null), [drawnArea,setDrawnArea]=useState(null);
  const [sketchOpen,setSketchOpen]=useState(false);
  const [wallRoomId,setWallRoomId]=useState(null);
  // Real map layer (remembered in this browser), its load status, and an unsaved suggested origin.
  const [mapLayer, setMapLayer] = useState(readBasemapPreference), [layerStatus, setLayerStatus] = useState({});
  const [sitePreview, setSitePreview] = useState(null), [emptyDismissed, setEmptyDismissed] = useState(false), [addressFocus, setAddressFocus] = useState(0);
  const layer = basemap(mapLayer.id);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [blindZone, setBlindZone] = useState(''), [dragging, setDragging] = useState('');
  const [mapDrafts, setMapDrafts] = useState([]), [searchArea, setSearchArea] = useState(null);
  const [replaceDrafts, setReplaceDrafts] = useState(false);
  // Mapped-building drafts under review (all of them, included or not), plus one-click load and map-click toggles.
  const [draftCandidates, setDraftCandidates] = useState([]), [draftLoad, setDraftLoad] = useState(0), [draftToggle, setDraftToggle] = useState(null);
  const [plan, setPlan] = useState(initial.current.plan), [step, setStep] = useState(0), [selected, setSelected] = useState(
    { kind: "camera", id: "" }
  ), [draft, setDraft] = useState(null), [view, setView] = useState("3d"), [floor, setFloor] = useState(
    0
  ), [floorBuilding, setFloorBuilding] = useState(initialPlan.buildings[0]?.id || ""), [tool, setTool] = useState("select"), [error, setError] = useState(
    initial.current.error
  ), [status, setStatus] = useState(initial.current.status), [ready, setReady] = useState(false), [
    mapError,
    setMapError
  ] = useState(""), [search, setSearch] = useState(""), [
    page,
    setPage
  ] = useState(0), [history, setHistory] = useState([]), [future, setFuture] = useState([]), [playing, setPlaying] = useState(false), [seconds, setSeconds] = useState(
    0
  ), [decisions, setDecisions] = useState({});
  useEffect(()=>{try{localStorage.setItem("dvr.facility.units",units);}catch{}},[units]);
  const mapEl = useRef(), api = useRef(), input = useRef(), latest = useRef();
  const selectedItem = plan[keyOf[selected.kind]]?.find((x) => x.id === selected.id);
  const directPlacement=['window','doorway','stair'].includes(selected.kind);
  const propertyDirty = selected.kind!=='zone' && !!(draft && draft.id === selected.id && (selectedItem || directPlacement) && JSON.stringify(draft) !== JSON.stringify(selectedItem));
  const dirty = propertyDirty || zoneDirty ||  siteDirty;
  const pointListPending=routePointsPending || pathPointsPending;
  const editingDirty=dirty || shapePending || linePending || pointListPending || starterPending;
  const navigationDirty=sketchOpen || !!wallRoomId || editingDirty || mapDrafts.length>0 || tool!=='select';
  useEffect(()=>{onDraftChange(navigationDirty);return()=>onDraftChange(false);},[navigationDirty,onDraftChange]);
  useEffect(() => {
    if(directPlacement && !selectedItem)return;
    setDraft(selectedItem ? structuredClone(selectedItem) : null);
  }, [selectedItem]);
  useEffect(()=>{if(selectedItem && ['window','doorway','opening','path','stair'].includes(selected.kind)){setFloorBuilding(selectedItem.buildingId);setFloor(selectedItem.level ?? selectedItem.fromLevel);setView('floors');}},[selected.kind,selected.id,selectedItem?.id]);
  const b = plan.buildings.find((x) => x.id === floorBuilding) || plan.buildings[0];
  useEffect(() => { if (b) setFloor(f => Math.min(f, b.floors - 1)); else setFloor(0); }, [b?.id, b?.floors]);
  const stairEditor=step===2 && selected.kind==='stair' && draft?.id===selected.id && draft.buildingId===b?.id && draft.fromLevel===floor ? draft : null;
  useEffect(()=>{
    if(!stairEditor || !window.matchMedia('(min-width:1101px)').matches)return;
    const body=properties.current?.querySelector('.facility-property-body'),section=body?.querySelector('.facility-stairs');
    if(section)body.scrollTop+=section.getBoundingClientRect().top-body.getBoundingClientRect().top-12;
  },[stairEditor?.id]);
  const stairIssue=useMemo(()=>stairEditor ? stairPlacementIssue(plan,b,stairEditor) : '',[plan,b,stairEditor]);
  // Simulated walking time; long routes play back faster so a run takes about a minute.
  const duration = useMemo(() => rehearsalSeconds(plan.route), [plan.route]), playRate = Math.max(1, Math.ceil(duration / 60));
  const position = plan.route.length > 1 ? routePoint(plan.route, duration ? seconds / duration : 0) : null;
  useEffect(() => {
    setDecisions({});
    setPlaying(false);
    setSeconds(0);
  }, [plan]);
  useEffect(() => {
    if (!playing) return;
    let prior = performance.now();
    const timer = setInterval(() => {
      const now = performance.now(), elapsed = (now - prior) / 1e3;
      prior = now;
      setSeconds((s) => {
        if (s + elapsed * playRate >= duration) {
          setPlaying(false);
          return duration;
        }
        return s + elapsed * playRate;
      });
    }, 100);
    return () => clearInterval(timer);
  }, [playing, duration, playRate]);
  function commit(next, message) {
    try {
      const clean = validateFacility(next);
      if (JSON.stringify(clean) === JSON.stringify(plan)) { setError(""); setStatus("No changes to save"); return true; }
      const result=onPersist(clean);
      setHistory((h) => [...h.slice(-19), plan]);
      setFuture([]);
      setPlan(clean);
      setError("");
      setStatus(result.saved || result.pending ? (message || 'Saved in this browser') : 'Changes applied in memory — export a backup');
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  }
  function select(id, kind) {
    if (tool === 'calibration-ground') {
      mapCalibrationRequest.current=null;
      setTool('select');
      api.current?.setTool('select');
    }
    if (positionPick.current) { setError("Finish or cancel map placement before selecting another item."); return false; }
    if (editingDirty) {
      setError("Save or discard your preview before selecting another item.");
      return false;
    }
    if (step === 1) setShapeOpen(false);
    setSelected({ id, kind });
    if(["window","doorway","opening","path","stair"].includes(kind)){const item=plan[keyOf[kind]]?.find(x=>x.id===id);if(item){setFloorBuilding(item.buildingId);setFloor(item.level ?? item.fromLevel);setView("floors");}}
    if(kind === 'building' && id !== floorBuilding) {setFloorBuilding(id);setFloor(0);}
    setError("");
    return true;
  }
  function selectZone(id) {
    if(!select(id,'zone')) return;
    const zone=(plan.zones || []).find(z=>z.id===id);
    if(zone?.buildingId) {setFloorBuilding(zone.buildingId);setFloor(zone.level);setView('floors');}
    else setView('2d');
    api.current?.centerSelection(id);
  }
  function selectOnMap(id,kind) {
    const here=STEP_KINDS[step].includes(kind);
    // Building envelopes are backdrop context while placing cameras, routes or zones.
    if(!here && step>=3 && kind==='building') return;
    if (kind === 'zone') {if(!editingDirty && !positionPick.current){if(!here)setStep(6);selectZone(id);}else setError('Save or discard your preview before selecting another item.');return;}
    if(!select(id,kind)) return;
    if(kind==='room') { const room=plan.rooms.find(r=>r.id===id); if(room){setFloorBuilding(room.buildingId);setFloor(room.level);setView('floors');}}
    if(!here) setStep(HOME_STEP[kind]);
  }
  // Vertices just outside solid floor snap to the wall; a larger miss names the vertex and keeps the outline for redrawing.
  function solidPoints(kind, points) {
    const fit=snapToBuilding(points.map(p=>p.map(round)),b,{clearance:kind==='opening'?.05:0,holes:kind!=='floor-path'});
    const problem=solidSpaceProblem(fit.points,b,{holes:kind!=='floor-path'});
    if(!problem) return fit;
    const label=SOLID_KINDS[kind];
    setError(problem.edge ? `${label} not saved: edge ${problem.edge[0]}–${problem.edge[1]} crosses outside the solid floor of ${b.name}. Redraw it beside the kept outline, or press Escape.` :
      `${label} not saved: vertex ${problem.vertex} is ${formatDistance(problem.distance,units)} ${problem.where==='courtyard'?'inside a courtyard of':'outside'} ${b.name}. Vertices within ${formatDistance(SNAP_TOLERANCE,units)} snap to the wall; redraw beside the kept outline, or press Escape.`);
    return null;
  }
  const snapNote=(message,fit)=>fit.snapped ? `${message} · ${fit.snapped} ${fit.snapped===1?'vertex':'vertices'} snapped to the building outline` : message;
  function onDraw(kind, ring) {
    if(kind==='search-rectangle') {
      try {
        setDrawnArea({rectangle:drawnSearchRectangle(plan.origin,ring)});
        setError('');
        return true;
      } catch(error) {setError(error.message);return false;}
    }
    if(kind==='search-area') {setDrawnArea({ring:ring.map(p=>p.map(round))});return true;}

    if (editingDirty) { setError("Save or discard your preview before drawing."); return false; }
    if (kind === 'opening' || kind === 'floor-path') {
      if(!b) {setError('Choose a building and floor first.');return false;}
      const fit=solidPoints(kind,ring);
      if(!fit) return false;
      try {
        const item=kind==='opening' ? createFloorOpening(plan,b.id,floor,fit.points) : createFloorPath(plan,b.id,floor,fit.points);
        const key=kind==='opening'?'openings':'paths',selection=kind==='opening'?'opening':'path';
        if(!commit({...plan,[key]:[...(plan[key] || []),item]},snapNote(kind==='opening'?'Floor opening saved; ceiling below updated':'Floor path saved',fit))) return false;
        select(item.id,selection);setView('floors');return true;
      } catch(e) {setError(e.message);return false;}
    }
    if (kind === "zone") {
      try {
        const item = createFacilityZone(ring.map(p => p.map(round)));
        if (!commit({...plan, zones:[...(plan.zones || []), item]}, "Zone saved — configure its rule")) return false;
        select(item.id, "zone");return true;
      } catch (e) { setError(e.message); return false; }
    }
    if (kind === "route") return commit({ ...plan, route: ring }, "Route saved");
    if (kind === "building") {
      return addBuilding({name:"Building",footprint:ring.map(p=>p.map(round)),height:8,floors:2});
    }
    if (kind === "room" && b) {
      const fit=solidPoints(kind,ring);
      if(!fit) return false;
      const item = { id: uid("r"), name: "New room", footprint: fit.points, buildingId: b.id, level: floor, wallHeight: 2.8 };
      if (!commit({ ...plan, rooms: [...plan.rooms, item] }, snapNote("Room saved",fit))) return false;
      select(item.id, "room");return true;
    }
    return true;
  }
  const sketchBlock = !b ? 'Add a building first.' : b.openFloors?.includes(floor) ? 'Choose a level with a solid floor.' : plan.rooms.length>=LIMITS.rooms ? 'This facility has reached the room limit.' : editingDirty || mapDrafts.length || tool!=='select' ? 'Finish the current edit before sketching.' : '';
  const roomsHere = plan.rooms.filter(room => room.buildingId === b?.id && room.level === floor);
  const wallRoom = roomsHere.find(room => room.id === wallRoomId);
  function openWalls() {
    const room = roomsHere.find(item => item.id === selected.id) || roomsHere[0];
    if (!room || navigationDirty || b.openFloors?.includes(floor)) return;
    setError('');setWallRoomId(room.id);
  }
  function closeWalls(id) {
    setWallRoomId(null);
    if (id) setSelected({kind:'room',id});
    requestAnimationFrame(()=>properties.current?.querySelector('.room-walls-launch')?.focus({preventScroll:true}));
  }
  function addDoorway(wall,point) {
    if(editingDirty){setError('Save or discard your preview before placing another doorway.');return false;}
    try {
      const rooms=wall.roomIds.map(id=>plan.rooms.find(r=>r.id===id));
      const width=Math.min(DOOR_WIDTH.initial,Math.hypot(wall.points[1][0]-wall.points[0][0],wall.points[1][1]-wall.points[0][1]));
      const door=placeDoorway(plan,wall,point,{id:uid('d'),name:nextBuildingName(plan.doorways || [],'Doorway'),width,height:Math.min(2.1,...rooms.map(r=>r.wallHeight))});
      validateFacility({...plan,doorways:[...(plan.doorways || []),door]});
      if(tool!=='doorway')newBuildingFocus.current=wall.buildingId;
      setSelected({kind:'doorway',id:door.id});setDraft(door);setError('');setTool('select');setView('floors');
      api.current?.setTool('select');return true;
    }catch(e){setError(e.message);return false;}
  }
  function addWindow(wall,point) {
    if(editingDirty || mapDrafts.length || !['select','window'].includes(tool)){setError('Finish the current edit before placing a window.');return false;}
    try {
      const building=plan.buildings.find(b=>b.id===wall.buildingId),rise=windowFloorHeight(building);
      const width=Math.min(WINDOW_WIDTH.initial,Math.hypot(wall.points[1][0]-wall.points[0][0],wall.points[1][1]-wall.points[0][1]));
      const sill=Math.min(.9,Math.max(0,rise-.2)/2),height=Math.min(1.2,rise-sill);
      const item=placeWindow(plan,wall,point,{id:uid('w'),name:nextBuildingName(plan.windows || [],'Window'),width,height,sill});
      validateFacility({...plan,windows:[...(plan.windows || []),item]});
      if(tool!=='window')newBuildingFocus.current=wall.buildingId;
      setSelected({kind:'window',id:item.id});setDraft(item);setTool('select');setView('floors');setError('');
      api.current?.setTool('select');return true;
    } catch(e){setError(e.message);return false;}
  }
  function addStair(point) {
    if(editingDirty || mapDrafts.length || !['select','stair'].includes(tool) || plan.stairs.length>=LIMITS.stairs)return;
    try {
      const stair=point?stairAtStart(plan,b,floor,point):suggestedStair(plan,b,floor);
      if(!point)newBuildingFocus.current=b.id;
      const item={...stair,name:nextBuildingName(plan.stairs,'Straight stair')};
      setSelected({kind:'stair',id:item.id});setDraft(item);setError('');setView('floors');setTool('select');api.current?.setTool('select');
    }catch(e){setError(e.message);}
  }
  function addStairLevel() {
    try{commit(addBuildingLevel(plan,b.id),'Destination level added — choose Place stairs to mark the start.');}catch(e){setError(e.message);}
  }
  function discardPlacement() {
    setError('');
    if(selectedItem)setDraft(structuredClone(selectedItem));
    else {setDraft(null);setSelected({kind:'building',id:b.id});}
  }
  function openSketch() {
    if (sketchBlock) return;
    go(2); setMapFocus(false); setSketchOpen(true);
  }
  function closeSketch() {
    setSketchOpen(false);setError('');
    requestAnimationFrame(()=>properties.current?.querySelector('.room-sketch-launch button')?.focus({preventScroll:true}));
  }
  function saveSketch(rooms) {
    try {
      const items=roomAdditions(plan,b,floor,rooms,()=>uid('r'));
      if (commit({...plan,rooms:[...plan.rooms,...items]}, items.length+' room'+(items.length===1?'':'s')+' added — Undo available')) {
        setSelected({kind:'room',id:items[0].id}); closeSketch();
      }
    } catch(e) {setError(e.message);}
  }
  function addRectangularRoom() {
    if (editingDirty) { setError("Save or discard your preview before adding a room."); return; }
    if (!b) { setError("Add a building before adding rooms."); return; }
    try {
      const footprint=fittingRectangle(b,4,plan.rooms.filter(r=>r.buildingId===b.id && r.level===floor).map(r=>r.footprint));
      const item = { id: uid("r"), name: "New room", footprint, buildingId: b.id, level: floor, wallHeight: 2.8 };
      if (commit({ ...plan, rooms: [...plan.rooms, item] }, "Rectangular room added — set its size and position below")) select(item.id, "room");
    } catch (e) { setError(e.message); }
  }
  function place(kind, p) {
    if (editingDirty) {
      setError("Save or discard your preview before adding another item.");
      return;
    }
    const far = outsideGrid(p);
    if (far) { setError(far); return; }
    // A label placed inside the active building while editing floors belongs to that level only.
    const indoor = kind === "label" && b && (step === 2 || view === "floors") && pointInPolygon(p, b.footprint) ? { buildingId: b.id, level: floor } : {};
    const item = kind === "camera" ? {
      id: uid("C"),
      name: "New camera",
      x: round(p[0]),
      y: round(p[1]),
      z: 4,
      bearing: 180,
      tilt: 25,
      hfov: 86,
      vfov: 52,
      range: 40,
      enabled: true
    } : { id: uid("l"), name: "New label", x: round(p[0]), y: round(
      p[1]
    ), z: 0, ...indoor };
    if (commit({ ...plan, [keyOf[kind]]: [...plan[keyOf[kind]], item] }, kind === "camera" ? "Camera placed \u2014 adjust its\
 view" : indoor.buildingId ? `Label placed on ${b.name} \u00b7 Level ${floor + 1}` : "Label placed")) select(item.id, kind);
  }
  function aimCamera(p) {
    if (selected.kind !== 'camera' || !draft) return false;
    const dx = p[0] - draft.x, dy = p[1] - draft.y;
    if (Math.hypot(dx,dy) < .05) { setError('Choose a point away from the camera to aim its view.'); return false; }
    setDraft(d => ({...d, bearing: Math.min(359.99, round((Math.atan2(dx,dy)*180/Math.PI+360)%360))}));
    setError('');
    return true;
  }
  const outsideGrid = p => Math.abs(p[0]) > 2e3 || Math.abs(p[1]) > 2e3 ? `That point is ${formatDistance(Math.hypot(p[0], p[1]), units)} from the site origin. Plan items must stay within ${formatDistance(2e3, units)} east and north of it; move the site origin first.` : '';
  function moveCamera(p) {
    if (selected.kind !== 'camera' || !draft) return false;
    const far = outsideGrid(p);
    if (far) { setError(far); return false; }
    setDraft(d => ({...d,x:round(p[0]),y:round(p[1])}));
    setError('');
    return true;
  }
  // Direct manipulation (drag, rotate handle, Alt+Arrow, [ and ]) edits only the unsaved draft; Save camera commits.
  const manipulate = (step === 3 || step === 4) && selected.kind === 'camera' && !!draft && draft.id === selected.id && tool === 'select';
  function cameraKey(e) {
    if (!manipulate || e.ctrlKey || e.metaKey) return false;
    const nudge = {ArrowUp:[0,.5],ArrowDown:[0,-.5],ArrowLeft:[-.5,0],ArrowRight:[.5,0]}[e.key];
    // Functional updates keep fast key repeats cumulative before the next render.
    if (e.altKey && nudge) {
      const p = [draft.x + nudge[0], draft.y + nudge[1]], far = p.every(Number.isFinite) ? outsideGrid(p) : 'Enter a valid camera position before nudging it.';
      if (far) { setError(far); return true; }
      setDraft(d => ({...d, x: round(d.x + nudge[0]), y: round(d.y + nudge[1])}));
      setError('');
      return true;
    }
    if (e.altKey || !['[', ']'].includes(e.key)) return false;
    if (!Number.isFinite(draft.bearing)) { setError('Enter a valid direction before rotating the camera.'); return true; }
    const turn = b => { const t = round(((b + (e.key === ']' ? 5 : -5)) % 360 + 360) % 360); return t > 359.99 ? 0 : t; };
    setDraft(d => ({...d, bearing: turn(d.bearing)}));
    setError('');
    return true;
  }
  function requestCalibrationMapPoint(token) {
    if(!ready || navigationDirty) { setError('Finish or discard pending changes before selecting a ground reference.'); return; }
    mapCalibrationRequest.current=token;
    setTool('calibration-ground');setView('2d');setError('');
    api.current?.setTool('calibration-ground');
  }
  function pickBuildingPosition(preview, apply, button) {
    if (!ready || tool !== 'select') return;
    positionPick.current = {preview,apply,button};
    setView('2d');
    setError('');
    setTool('position-building');
    api.current.setTool('position-building',preview);
    mapEl.current.querySelector('canvas')?.focus();
  }
  function finishPositionPick() {
    const pick = positionPick.current;
    positionPick.current = null;
    if (pick) requestAnimationFrame(() => pick.button?.focus());
  }
  function cancelTool() {
    api.current?.setTool('select');
    setTool('select');
    if (positionPick.current) { finishPositionPick(); setError(''); }
  }
  latest.current = { cancelTool, onBuildingPosition: point=>{
    const pick = positionPick.current;
    if (!pick) return false;
    const {shape,center} = pick.preview;
    if (shape.footprint.some(p=>p.some((v,i)=>Math.abs(v + (point[i] - center[i])) > 2000))) {
      setError('Choose a position that keeps the entire outline inside the local grid.');
      return false;
    }
    pick.apply(point);
    setError('');
    finishPositionPick();
    return true;
  }, undo, redo, go, cameraKey, onBearing:setMapBearing, onPlaceStair:addStair,onChangeStair:setDraft,onPlaceWindow:addWindow,onChangeWindow:setDraft,onPlaceDoorway:addDoorway,onMoveDoorway:door=>{setDraft(door);setError('');},onDoorwayError:setError,
    onCalibrationGround: point=>{
      const token=mapCalibrationRequest.current;mapCalibrationRequest.current=null;
      if(token) setCalibrationMapPick(previous=>({token,point,serial:(previous?.serial||0)+1}));
    }, onAim:aimCamera, onMoveCamera:moveCamera, onCameraDrag:(kind,active)=>setDragging(active ? kind : ''), onPin: p=>setPickedOrigin(p), onDraw, onPlace: place, onSelect: selectOnMap, onToolDone: () => {
    setTool("select");
  }, onReady: () => setReady(true), onError: setMapError,
    onBasemapStatus: next => setLayerStatus(previous => ({...previous, ...next})),
    onDraftToggle: id => setDraftToggle(previous => ({id, serial: (previous?.serial || 0) + 1})) };
  useEffect(() => {
    try {
      api.current = createFacilityMap(mapEl.current, Object.fromEntries(["onPlaceStair","onChangeStair","onPlaceWindow","onChangeWindow","onPlaceDoorway","onMoveDoorway","onDoorwayError","onBuildingPosition", "onBearing", "onAim", "onMoveCamera", "onCameraDrag", "onPin", "onDraw", "onPlace", "onSelect", "onCalibrationGround", "onToolDone", "onReady", "onError", "onBasemapStatus", "onDraftToggle"].map((k) => [k, (...args) => latest.current[k](...args)])), plan);
    } catch (e) {
      setMapError("3D graphics are unavailable here. You can still edit numeric properties and export the plan. " + e.message);
    }
    const observer = new ResizeObserver(() => api.current?.resize());
    observer.observe(mapEl.current);
    return () => {
      observer.disconnect();
      api.current?.destroy();
      api.current = null;
    };
  }, []);
  // A building move/rotation carries its contents; other edits replace only the selected item.
  const edited = (kind, item) => ['window','doorway','stair'].includes(kind) ? {...plan,[keyOf[kind]]:plan[keyOf[kind]].some(d=>d.id===item.id)?plan[keyOf[kind]].map(d=>d.id===item.id?item:d):[...plan[keyOf[kind]],item]} : kind === 'building' ? applyBuildingEdit(plan, item) : { ...plan, [keyOf[kind]]: plan[keyOf[kind]].map((x) => x.id === item.id ? item : x) };
  // Typing settles for 120 ms before the preview is validated and the map rebuilt; Save always uses the live draft.
  const [settledDraft, setSettledDraft] = useState(draft);
  useEffect(() => { if (settledDraft === draft) return; if(directPlacement){setSettledDraft(draft);return;} const timer = setTimeout(() => setSettledDraft(draft), 120); return () => clearTimeout(timer); }, [draft,selected.kind]);
  const { plan: preview, error: previewError } = useMemo(() => {
    if (!propertyDirty || !keyOf[selected.kind] || settledDraft?.id !== selected.id) return { plan, error: '' };
    try {
      return { plan: validateFacility(edited(selected.kind, settledDraft)), error: '' };
    } catch (e) {
      return { plan, error: e.message };
    }
  }, [plan, settledDraft, selected, propertyDirty]);
  // Map, area metrics, routes and exports share one displayed-plan snapshot.
  const {plan:displayed,error:draftPreviewError}=useMemo(()=>{
    if(!mapDrafts.length) return {plan:preview,error:''};
    try { return {plan:draftFacility(preview,mapDrafts,replaceDrafts),error:''}; }
    catch(e) { return {plan:preview,error:e.message}; }
  },[preview,mapDrafts,replaceDrafts]);
  const visibility=useFacilityVisibility(displayed);
  const draftPending=propertyDirty && settledDraft!==draft;
  const currentSnapshot=visibility.status==='ready' && !draftPending ? visibility.snapshot : null;
  const aggregateSnapshot=dragging ? null : currentSnapshot;
  const viewsReady=!!aggregateSnapshot?.estimated;
  const geometryOf=useMemo(()=>{
    const entries=new Map((currentSnapshot?.cameras || []).map(entry=>[entry.id,entry]));
    return camera=>dragging && camera.id===selected.id ? null : entries.get(camera.id) || null;
  },[currentSnapshot,dragging,selected.id]);
  const visibilityPending=visibility.status==='loading' || draftPending || !!dragging;
  const viewsUnavailable=visibility.status==='error' || !!currentSnapshot && !currentSnapshot.estimated;
  const savedViews=displayed===plan && !navigationDirty && viewsReady ? aggregateSnapshot : null;
  const rehearsal=useMemo(()=>displayed.route.length>1 ? rehearseVisibility(displayed,aggregateSnapshot) : [],[displayed,aggregateSnapshot]);
  const visibleAtPosition=useMemo(()=>position ? visibleAtPoint(aggregateSnapshot,position) : [],[aggregateSnapshot,position?.[0],position?.[1]]);
  const proposals = useMemo(() => {
    if (rehearsal === null) return null;
    const out = [];
    let last = null;
    for (const s of rehearsal) {
      const id = s.cameras.includes(last) ? last : s.cameras[0];
      if (id && last && id !== last) out.push({ from: last, to: id, seconds: s.seconds, key: last + ">" + id + "@" + s.seconds });
      if (id) last = id;
    }
    return out.slice(0, 20);
  }, [rehearsal]);
  useEffect(()=>{ if(!viewsReady) setPlaying(false); },[viewsReady]);
  useEffect(() => {
    api.current?.update(displayed, selected.id, view, floor, {geometryOf,measurements, units, floorBuildingId:b?.id, apertureEditing:directPlacement && step===2, stairEditor, apertureDragEnabled:!previewError, manipulate});
    if (ready && newBuildingFocus.current) {
      api.current?.centerSelection(newBuildingFocus.current);
      newBuildingFocus.current = null;
    }
  }, [displayed, geometryOf, previewError, selected.id, view, floor, ready, measurements, units, b?.id, manipulate, stairEditor, directPlacement, step]);
  useEffect(() => api.current?.setBuildingPreview(step === 1 && shapeOpen ? shapePreview : null), [step,shapeOpen,shapePreview,ready]);
  const {metrics:coverage, status:coverageStatus, error:coverageError, retry:retryCoverage} = useFacilityCoverage(displayed, step === 4, aggregateSnapshot);
  const blindSpots = useMemo(() => {
    const zone = coverage?.zones.find(z => z.id === blindZone && z.estimated);
    return zone?.blindSpots ?? null;
  }, [coverage, blindZone]);
  useEffect(() => api.current?.setBlindSpots(blindSpots), [blindSpots, ready]);
  const photoCenter = sitePreview || plan.origin;
  useEffect(() => { if (ready) api.current?.setBasemap(mapLayer.id, {fade: mapLayer.fade, photoCenter}); }, [ready, mapLayer.id, mapLayer.fade, photoCenter[0], photoCenter[1]]);
  useEffect(() => { if (ready) api.current?.previewSite(sitePreview); }, [ready, sitePreview?.[0], sitePreview?.[1]]);
  useEffect(() => { if (ready) api.current?.setDraftCandidates(draftCandidates); }, [ready, draftCandidates]);
  // The start card covers the map, so it steps aside once a site is suggested or saved by any route.
  const openedOrigin = useRef(plan.origin.join(','));
  useEffect(() => { if (plan.origin.join(',') !== openedOrigin.current) setEmptyDismissed(true); }, [plan.origin]);
  function chooseLayer(id, fade = mapLayer.fade) {
    const next = {id: basemap(id).id, fade};
    if (next.id !== mapLayer.id) setLayerStatus({});
    setMapLayer(next);
    writeBasemapPreference(next);
  }
  function satelliteCaption() {
    if (!layerStatus.roofArea) return 'Sentinel-2 satellite overview · 2016 · about 10 m/pixel';
    if (layerStatus.roofs === 'error') return 'Satellite overview · some U.S. roof tiles are unavailable';
    if (layerStatus.roofs !== 'ready') return 'Satellite overview · loading U.S. roof detail…';
    return 'USGS/USDA aerial roof detail · typically 0.6 m/pixel where available';
  }
  function findSiteOnMap() {
    setEmptyDismissed(true);
    go(0);
    if (!layer.external) chooseLayer(inAerialCoverage(plan.origin) ? 'aerial' : 'streets');
    setAddressFocus(n => n + 1);
  }
  useEffect(() => api.current?.setArea(searchArea), [searchArea, ready]);
  useEffect(() => api.current?.setTrack(step === 5 ? position : null), [step, seconds, plan, ready]);
  useEffect(() => {
    const stop = (e) => {
      if (e.target?.closest?.("dialog")) return;
      if (e.key === "Escape") {
        latest.current.cancelTool();
        setHelpOpen(false);
      }
      // Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo, unless focus is in a text-entry control.
      const t = e.target, key = e.key?.toLowerCase();
      const typing = t?.isContentEditable || ["TEXTAREA", "SELECT"].includes(t?.tagName) || t?.tagName === "INPUT" && !["checkbox", "radio", "button", "submit", "range", "file", "color"].includes(t.type);
      if (!typing && !t?.closest?.("dialog") && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '?') {
        e.preventDefault(); setHelpOpen(open => !open); return;
      }
      if (!typing && !t?.closest?.("dialog") && !e.ctrlKey && !e.metaKey && !e.altKey && /^[1-7]$/.test(e.key)) {
        e.preventDefault(); setMapFocus(false); latest.current.go(Number(e.key) - 1); return;
      }
      if (!typing && !t?.closest?.("dialog") && latest.current.cameraKey(e)) { e.preventDefault(); return; }
      if (!(e.ctrlKey || e.metaKey) || e.altKey || typing || !["z", "y"].includes(key)) return;
      e.preventDefault();
      if (key === "y" || e.shiftKey) latest.current.redo(); else latest.current.undo();
    };
    document.addEventListener("keydown", stop);
    return () => document.removeEventListener("keydown", stop);
  }, []);
  function go(n) {
    mapCalibrationRequest.current=null;
    if(tool==='search-area' || tool==='search-rectangle'){
      setError('Finish or cancel the search-area drawing before changing tasks.');
      return;
    }
    if (editingDirty) {
      setError("Save or discard your preview before changing steps.");
      return;
    }
    positionPick.current = null;
    setShapeOpen(n === 1 && !plan.buildings.length);
    if (n === 1 && !plan.buildings.length) setView('2d');
    setStep(n);
    setError("");
    setTool("select");
    api.current?.setTool("select");
    setPlaying(false);
    const keeps = kind => selected.kind === kind && plan[keyOf[kind]].some(x => x.id === selected.id);
    if (n === 1 && !keeps("building") && b) select(b.id, "building");
    if (n === 2) {
      setView("floors");
      if (b) select(b.id, "building");
    }
    if (n === 3 || n === 4) {
      setView("3d");
      if (!keeps("camera") && plan.cameras[0]) select(plan.cameras[0].id, "camera");
    }
    if (n === 5) setView("3d");
    if (n === 6) { setView("2d"); setSelected({kind:'zone',id:plan.zones?.[0]?.id || ''}); }
  }
  function switchFloor(level) {
    if(editingDirty){setError('Save or discard your preview before changing floors.');return;}
    if(directPlacement && (draft?.level ?? draft?.fromLevel)!==level)setSelected({kind:'building',id:b?.id || ''});
    setFloor(level);setView('floors');
  }
  function startTool(kind) {
    if (editingDirty && !(kind === "site-pin" && step === 0 && siteDirty) && !["aim-camera", "move-camera"].includes(kind)) {
      setError("Save or discard your preview before drawing.");
      return;
    }
    setError("");
    if (["stair","window","doorway","room","opening","floor-path"].includes(kind) && !b) {
      setError("Add a building before drawing floor geometry.");
      return;
    }
    if (kind === "building" && plan.buildings.length >= LIMITS.buildings || kind === "camera" && plan.cameras.length >= LIMITS.
    cameras) {
      setError("This plan has reached its item limit.");
      return;
    }
    setTool(kind);
    if (["building", "route", "zone", "search-area", "search-rectangle", "site-pin", "camera", "aim-camera", "move-camera"].includes(kind) || kind === "label" && view !== "floors") setView("2d");
    if (["stair","window","doorway","room","opening","floor-path"].includes(kind)) setView("floors");
    api.current?.setTool(kind);
    if(['window','doorway','stair'].includes(kind) && b){if(directPlacement)setSelected({kind:'building',id:b.id});api.current?.centerSelection(b.id);}
    if(['window','stair'].includes(kind) && window.matchMedia('(max-width:620px)').matches)mapEl.current?.scrollIntoView({block:'center'});
  }
  function saveSelected(e) {
    e.preventDefault();
    if (!draft) return;
    if(selected.kind==='stair' && stairIssue){setError(stairIssue);return;}
    let next;
    try { next = validateFacility(edited(selected.kind, draft)); } catch (x) { setError(x.message); return; }
    const motion = selected.kind === 'building' && selectedItem && buildingMotion(selectedItem, draft);
    if (commit(next, motion && !motion.identity ? "Building and its contents moved — Undo available" : "Changes saved"))
      setDraft(structuredClone(next[keyOf[selected.kind]].find(item => item.id === draft.id)));
  }
  function removeSelected() {
    if (!selectedItem) return;
    const next = { ...plan, [keyOf[selected.kind]]: plan[keyOf[selected.kind]].filter((x) => x.id !== selected.id) };
    if (selected.kind === "camera") next.zones = (plan.zones || []).map(z => { if(z.imageRegion?.cameraId !== selected.id) return z; const copy={...z}; delete copy.imageRegion; return copy; });
    if(selected.kind==="room")next.doorways=(plan.doorways || []).filter(d=>!d.roomIds.includes(selected.id));
    if (selected.kind === "building") {
      next.windows=(plan.windows || []).filter(w=>w.buildingId!==selected.id);
      next.doorways=(plan.doorways || []).filter(d=>d.buildingId!==selected.id);
      next.rooms = plan.rooms.filter((r) => r.buildingId !== selected.id);
      next.zones = (plan.zones || []).filter(z => z.buildingId !== selected.id);
      next.openings=(plan.openings || []).filter(o=>o.buildingId!==selected.id);
      next.stairs=(plan.stairs || []).filter(o=>o.buildingId!==selected.id);
      next.paths=(plan.paths || []).filter(o=>o.buildingId!==selected.id);
      next.labels=plan.labels.map(l=>{if(l.buildingId!==selected.id)return l;const copy={...l};delete copy.buildingId;delete copy.level;return copy;});
    }
    if (commit(next, "Removed \u2014 Undo is available")) {
      setSelected({ kind: "camera", id: "" });
      setDraft(null);
    }
  }
  const busyMessage = action => editingDirty ? `Save or discard your preview before ${action}.` : `Finish or cancel the drawing or map draft before ${action}.`;
  function undo() {
    if (navigationDirty) {setError(busyMessage("undoing"));return;}
    const prev = history.at(-1);
    if (!prev) return;
    let result;try{result=onPersist(prev);}catch(e){setError(e.message);return;}
    setFuture((f) => [...f.slice(-19), plan]);
    if(directPlacement && !prev[keyOf[selected.kind]]?.some(d=>d.id===selected.id)){setSelected({kind:'building',id:b?.id || ''});setDraft(null);}
    setPlan(prev);
    setHistory((h) => h.slice(0, -1));
    setError("");
    setStatus(result.saved || result.pending?'Previous edit restored · Redo available':'Restored in memory — export a backup');
  }
  function redo() {
    if (navigationDirty) {setError(busyMessage("redoing"));return;}
    const next = future.at(-1);
    if (!next) return;
    let result;try{result=onPersist(next);}catch(e){setError(e.message);return;}
    setHistory((h) => [...h.slice(-19), plan]);
    if(directPlacement && !next[keyOf[selected.kind]]?.some(d=>d.id===selected.id)){setSelected({kind:'building',id:b?.id || ''});setDraft(null);}
    setPlan(next);
    setFuture((f) => f.slice(0, -1));
    setError("");
    setStatus(result.saved || result.pending?'Edit redone':'Redone in memory — export a backup');
  }

  function downloadInstallerSheet() {
    try {
      const url = URL.createObjectURL(new Blob([installerSheetHTML(plan, {units, snapshot:savedViews})], {type:'text/html'}));
      const a = document.createElement('a'); a.href = url; a.download = installerSheetFilename(plan); a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      setError(''); setStatus('Installer sheet downloaded — planning estimate, verify on site');
    } catch (x) { setError(x.message); }
  }
  // Optional camera fields are removed, not stored empty, when their input is cleared.
  const optional = (key, value) => setDraft(d => { const next = {...d}; if (String(value ?? '').trim() === '') delete next[key]; else next[key] = value; return next; });
  function addBuilding(shell) {
    const item = {...shell, id:uid("b"), name:nextBuildingName(plan.buildings,shell.name)};
    if (!commit({...plan,buildings:[...plan.buildings,item]}, item.name + ' added · Undo available')) return false;
    setSelected({id:item.id,kind:'building'});
    setFloorBuilding(item.id);
    setFloor(0);
    setShapeOpen(false);
    newBuildingFocus.current = item.id;
    return true;
  }
  function addSpacedBuilding(shell) {
    const offset = suggestBuildingOffset(shell,plan.buildings,selected.kind === 'building' ? selectedItem : undefined);
    if (!offset) { setError('No clear space found. Choose a shape and set its position on the map.'); return; }
    addBuilding(translateShape(shell,...offset));
  }
  function copyOutline() {
    const {name,footprint,holes,height,base,floors,source} = selectedItem;
    addSpacedBuilding({name:name.slice(0,95) + ' copy',footprint,holes,height,base,floors,source});
  }
  function moveBuilding(event) {
    const {x,y} = shapeBounds(draft);
    pickBuildingPosition({shape:draft,center:[x,y]}, point=>{
      setDraft(translateShape(draft,point[0]-x,point[1]-y));
    },event.currentTarget);
  }
  async function importFile(e) {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
      if (f.size > 4_000_000) throw Error("Facility backups must be smaller than 4 MB.");
      onImportFacilities(await f.text());
    } catch (x) {
      setError(x.message);
    }
  }
  const cameraQuery = search.trim().toLowerCase();
  const cameras = plan.cameras.filter(c => `${c.name} ${c.id} ${c.channel ?? ''}`.toLowerCase().includes(cameraQuery));
  useEffect(() => setPage((p) => Math.min(p, Math.max(0, Math.ceil(cameras.length / 6) - 1))), [cameras.length]);
  const toolText = {stair:"Click the center of the start landing on this floor.",window:"Click a highlighted outside wall. Drag the center to move the window, or drag either end to resize.", doorway:"Click a highlighted shared room wall to place a doorway. Then drag its handle and Save doorway.", "position-building":`Click or tap to position the outline. Hold Shift to snap to whole ${units === 'imperial' ? 'feet' : 'meters'}.`, "calibration-ground":"Select the measured ground marker that corresponds to the current frame reference. Verify its surveyed coordinates before accepting.", opening:"Trace the open area on this floor. The same opening becomes the ceiling void below.", "floor-path":"Click a route through solid floor. Double-click to finish; openings cannot be crossed.", "aim-camera":"Click the point you want this camera to face, then Save camera.", "move-camera":"Click the new mounting position, then Save camera.", zone:"Trace the zone boundary. Click its first corner to finish.", "site-pin":"Click the map to suggest a site location, then review and Save site.", "search-rectangle":"Click or tap two opposite corners. Review the width and depth before loading.", "search-area":"Click the area corners, then its first corner to finish. Review or edit the vertices before loading.", building: layer.external ? "Click each roof corner on the map, then click the first corner to finish. Zoom in for accuracy: roofs include overhangs and photos can sit a few meters off." : "Click each corner, then click the first corner to finish.", room: "Trace a room inside t\
he selected building. Click its first corner to finish.", route: "Click route points. Double-click the last point to fin\
ish.", camera: "Click the map to place a camera. Adjust its height and view next.", label: "Click the map to position a \
label. Inside the active building it belongs to the current level; elsewhere it is a ground label." };
  const change = (key, value) => setDraft((d) => ({ ...d, [key]: value }));
  const note = <p className="facility-estimate"><WarningCircle size={17} /><span>Estimated ground visibility · verify on site. Includes doorway gaps; exterior glazing is treated as opaque. Excludes floor slabs, floor openings, furniture and lens effects.</span></p>;
  return <MeasurementUnits.Provider value={units}><section className={`facility-workspace${mapFocus ? ' is-map-focused' : ''}`} aria-label="Guided facility builder">
    <header className="facility-workbench" aria-label="Facility Studio toolbar">
      <div className="facility-workbench-identity"><strong>FACILITY STUDIO</strong><span title={plan.name}>{plan.name} · {plan.buildings.length} buildings · {plan.cameras.length} cameras</span></div>
      <div className="facility-workbench-tasks">
        <span className="facility-task-progress" aria-label={`Step ${step + 1} of ${STEPS.length}`}>STEP {step + 1} / {STEPS.length}</span>
        <label className="facility-task-jump">Current task
          <select aria-label="Jump to facility task" value={step}
            onChange={e => {setMapFocus(false);go(Number(e.target.value));}}>
            {STEPS.map(([name],index)=><option key={name} value={index}>{index + 1}. {name}</option>)}
          </select>
        </label>
        <span className="facility-task-context" title={STEPS[step][1]}>{STEPS[step][1]}</span>
      </div>
      <div className="facility-workbench-actions">
        {navigationDirty && <span className="facility-workbench-unsaved" role="status">Unsaved work</span>}
        <button type="button" className="facility-focus-button" aria-pressed={mapFocus}
          aria-label={mapFocus ? 'Show facility panels' : 'Focus facility map'} onClick={() => setMapFocus(focused => !focused)}>
          {mapFocus ? 'Show panels' : 'Focus map'}</button>
        <button type="button" aria-expanded={helpOpen} aria-controls="facility-shortcuts" onClick={() => setHelpOpen(open => !open)}>Help</button>
      </div>
      {mapFocus && (step === 3 || step === 4) && selected.kind === 'camera' && selectedItem && propertyDirty && <div className="facility-focus-camera-actions" role="group" aria-label="Unsaved camera placement">
        <strong>{draft.name || selectedItem.name}</strong>
        <span>Unsaved placement</span>
        <MapFormSubmit form="facility-camera-form" label="Save camera on map" disabled={!!previewError || !!dragging || tool !== 'select'}>Save camera</MapFormSubmit>
        <button type="button" onClick={() => {cancelTool();discardPlacement();}}>Discard preview</button>
        {(previewError || error) && <small role="alert">{localizeLengths(previewError || error, units)}</small>}
      </div>}
    </header>
    <aside className="facility-guide">{facilityControls}
      <p className="eyebrow">FACILITY WORKSPACE</p><h1>Design your coverage</h1><p className="facility-intro">Measure the space. Build each level.<br />Place, aim and review your cameras.</p>
      <ol className="facility-steps">{STEPS.map(([title, desc], i) => <li key={title}><button aria-current={step === i ?
  "step" : void 0} onClick={() => go(i)}><span className="facility-step-number">{i + 1}</span><span><strong>{title}</strong><small>{desc}</small></span></button></li>)}</ol>
      <div className={`facility-inventory${step === 3 || step === 4 ? ' is-camera-task' : ''}`}><h2>{step === 1 ? "Buildings" : "Camera inventory"} <small>{step === 1 ? plan.
  buildings.length : plan.cameras.length}</small></h2>
        {step === 1 ? <div className="facility-item-list">{plan.buildings.map((o) => <button className={selected.id === o.
  id ? "selected" : ""} key={o.id} onClick={() => {if (select(o.id, "building")) api.current?.centerSelection(o.id);}}><Buildings size={17} /><span>{o.name}<small>{formatDistance(o.height,units)} · {o.floors} floors</small></span></button>)}</div> : <>
          <label className="facility-search"><MagnifyingGlass size={16} /><input aria-label="Find a camera" placeholder="Name, ID or recorder channel" value={search} onChange={(e) => {
    setSearch(e.target.value);
    setPage(0);
  }} /></label>
          <div className="facility-item-list">{cameras.slice(page * 6, page * 6 + 6).map((c) => <button key={c.id} className={selected.
  id === c.id ? "selected" : ""} onClick={() => {
    if(select(c.id, "camera") && !STEP_KINDS[step].includes("camera")) setStep(3);
  }}><VideoCamera size={17} /><span>{c.name}<small>{c.id}{c.channel ? ` · ${c.channel}` : ''}{!c.enabled ? " \xB7 excluded" : ""}</small></span></button>)}{!cameras.
  length && <p>No cameras match.</p>}</div>
          {cameras.length > 6 && <div className="facility-pagination"><button aria-label="Previous cameras" disabled={!page} onClick={() => setPage(
    (p) => p - 1
  )}><CaretLeft /></button><span>{page + 1} / {Math.ceil(cameras.length / 6)}</span><button aria-label="Next cameras" disabled={(page +
  1) * 6 >= cameras.length} onClick={() => setPage((p) => p + 1)}><CaretRight /></button></div>}
        </>}
      </div>
      <div className="facility-file-actions"><button disabled={navigationDirty} onClick={() => download(plan)}><DownloadSimple />Export plan</button><button disabled={navigationDirty} onClick={() => input.
  current.click()}><UploadSimple />Import plan</button><button disabled={navigationDirty} onClick={() => setPasteOpen(true)}><UploadSimple />Paste JSON</button><button onClick={undo} disabled={!history.length || navigationDirty} title="Undo (Ctrl/⌘+Z)" aria-keyshortcuts="Control+Z Meta+Z"><ArrowCounterClockwise />Undo edit</button><button onClick={redo} disabled={!future.length || navigationDirty} title="Redo (Ctrl/⌘+Shift+Z or Ctrl+Y)" aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"><ArrowClockwise />Redo edit</button></div>
      <p className="facility-save-state" role="status">{persistencePending?'Saving in this browser…':!persistenceSaved?'Facilities are only in memory — export a backup':status}</p>
    </aside>
    <div className={'facility-stage'+(view==='floors' && (tool==='stair' || stairEditor)?' is-editing-stairs':'')}>
      {helpOpen && <section id="facility-shortcuts" className="facility-workbench-help" role="region" aria-label="Facility keyboard and map help">
        <div><strong>Work faster in Facility Studio</strong><button type="button" onClick={() => setHelpOpen(false)} aria-label="Close facility help"><X size={17}/></button></div>
        <p><kbd>1</kbd>–<kbd>7</kbd> switches tasks, <kbd>?</kbd> toggles this help, and <kbd>Esc</kbd> cancels drawing. Ctrl/⌘+Z undoes committed edits.</p>
        <p>Use <strong>Focus map</strong> to maximize the canvas. Save or discard a camera placement from the map, then use <strong>Show panels</strong> for camera details and to reconnect a preview explicitly. Alt+Arrow nudges a selected camera 0.5 m; [ and ] rotate it 5°.</p>
        <p><strong>Map layer</strong>: Grid requests nothing. Streets, Aerial and Satellite load pictures of the area you view so you can trace your real site; they are a drawing guide, not a survey.</p>
        <p>Camera coverage, distances and handoffs are planning estimates. Real video sampling is opt-in under a selected camera's Image diagnostics.</p>
      </section>}
      {!emptyDismissed && !sitePreview && !draftCandidates.length && !plan.buildings.length && !plan.cameras.length && !plan.labels.length && !plan.zones?.length && !plan.route.length && tool==='select' && step===0 && <FacilityEmptyState disabled={navigationDirty} ready={ready} onFindSite={findSiteOnMap} onBuild={()=>{go(1);requestAnimationFrame(()=>{properties.current?.querySelector('.building-shapes button')?.focus({preventScroll:true});properties.current?.scrollIntoView({block:'nearest'});});}} onImport={onOpenImport} />}
      <div className="facility-map" ref={mapEl} role="group" aria-label="Facility map. Use arrow keys to pan; use the add-with-coordinates, rectangle and point-list controls to place items without drawing." />
      <div className="facility-view-controls" role="group" aria-label="Map view">{[["2d", "2D"], ["3d", "3D"], ["floors", "Floors"]].
  map(([id, title]) => <button key={id} aria-pressed={view === id} onClick={() => setView(id)}>{title}</button>)}<button className="facility-fit" title="Center facility" aria-label="Center facility" onClick={() => api.
  current?.center()}><Crosshair size={18} /></button><button title="Reset map view" aria-label="Reset map view" onClick={() => api.current?.reset()}><ArrowCounterClockwise size={18}/></button></div>
      <div className="facility-map-tools">
        <button className="facility-compass" aria-label="Point map north" title="Point map north" onClick={() => api.current?.north()}><span style={{transform:`rotate(${-mapBearing}deg)`}}>↑</span><b>N</b><small>{Math.round((mapBearing+360)%360)}°</small></button>
        <div className="facility-layer-switch" role="group" aria-label="Map layer">{BASEMAPS.map(option => <button key={option.id} type="button" aria-pressed={layer.id === option.id} disabled={!ready} title={option.disclosure} onClick={() => chooseLayer(option.id)}>{option.id !== 'grid' && <MapTrifold size={15} aria-hidden="true"/>}{option.label}</button>)}</div>
        {layer.external && <select className="facility-layer-strength" aria-label="Map picture strength" value={mapLayer.fade} onChange={e => chooseLayer(layer.id, Number(e.target.value))}>{fadeChoices().map(v => <option key={v} value={v}>Map {Math.round(v * 100)}%</option>)}</select>}
        <label><input type="checkbox" checked={measurements} onChange={e=>setMeasurements(e.target.checked)}/>Dimensions</label>
        <select aria-label="Measurement units" disabled={linePending || pointListPending || starterPending} value={units} onChange={e=>setUnits(e.target.value)}><option value="metric">Meters · m / m²</option><option value="imperial">Feet · ft / ft²</option></select>
      </div>
      <div className="facility-map-context"><span className={`facility-local-dot${layer.external ? ' is-online' : ''}`} />{plan.name}<small>{layer.id === 'grid' ? `Local grid · ${formatDistance(20,units)} spacing · no map pictures requested` :
        layerStatus.tiles === 'blocked' ? 'Streets unavailable · showing the local grid' :
        layer.id === 'streets' ? 'Streets · OpenStreetMap · requested for the area you view' :
        layer.id === 'satellite' ? satelliteCaption() :
        layerStatus.photo === 'loading' ? 'Aerial · USGS · loading a sharper site photo…' :
        layerStatus.photo === 'ready' ? `Aerial · USGS NAIP site photo ≈ ${formatDistance(layerStatus.metresPerPixel, units)} per pixel · photo dates vary; not a live view` :
        'Aerial · USGS The National Map · requested for the area you view'}</small></div>
      {layer.external && (layerStatus.photo === 'outside' || layerStatus.photo === 'error' || layerStatus.tiles || layerStatus.roofs === 'error' && layerStatus.roofArea) && <div className="facility-layer-notice" role="status">
        <WarningCircle size={17} aria-hidden="true"/><span>{layerStatus.tiles === 'blocked' ? 'OpenStreetMap declined this request. You can keep editing on the grid.' :
          layerStatus.roofs === 'error' && layerStatus.roofArea ? 'Some roof images could not load. The satellite overview remains available where its tiles load.' :
          layerStatus.photo === 'outside' && layer.id === 'aerial' ? 'Aerial photos cover the contiguous United States. Streets works worldwide.' :
          layerStatus.photo === 'error' && layer.id === 'aerial' ? layerStatus.message : 'Some map pictures could not load. Your plan is unaffected; check the connection or switch layers.'}</span>
        {layer.id === 'aerial' && layerStatus.photo === 'outside' && <button type="button" onClick={() => chooseLayer('streets')}>Use Streets</button>}
        {layer.id === 'aerial' && layerStatus.photo === 'error' && <button type="button" onClick={() => api.current?.retrySitePhoto()}>Retry photo</button>}
        {(layerStatus.tiles === 'blocked' && inAerialCoverage(photoCenter) || layerStatus.roofs === 'error' && layerStatus.roofArea) && <button type="button" onClick={() => chooseLayer('aerial')}>Use Aerial</button>}
        {layerStatus.tiles && !(layer.id === 'aerial' && layerStatus.photo) && <button type="button" onClick={() => chooseLayer('grid')}>Use Grid</button>}
      </div>}
      {!!mapDrafts.length && <div className="facility-draft-banner" role="status">{draftPreviewError ? `Draft preview unavailable: ${draftPreviewError}` : `Preview: ${mapDrafts.length} of ${draftCandidates.length || mapDrafts.length} mapped buildings selected · click an outline to include or exclude it, then add them`}</div>}
      {mapError && <div className="facility-map-error" role="alert"><WarningCircle /><span>{mapError}</span><button aria-label="Dismiss graphics message" onClick={() => setMapError(
    ""
  )}><X /></button></div>}
      {tool !== "select" && <div className="facility-draw-hint" role="status"><Polygon /><span>{['position-building','stair','search-rectangle'].includes(tool) && error ? error : toolText[tool]}<small>Escape cancels drawing.</small></span><button onClick={cancelTool}>Cancel</button></div>}
      {step===2 && view==='floors' && ready && selected.kind==='window' && draft?.id===selected.id && draft.level===floor && <div className="window-map-actions" role="group" aria-label="Window map actions">
        <strong>{formatDistance(draft.width,units)} wide</strong>
        <button type="button" className="facility-secondary" onClick={()=>{setMapFocus(false);requestAnimationFrame(()=>properties.current?.querySelector('.facility-windows')?.scrollIntoView({block:'center'}));}}>Window details</button>
        {propertyDirty?<MapFormSubmit form="facility-window-form" label="Save window on map" disabled={!!previewError}>Save</MapFormSubmit>:<button type="button" className="facility-primary" aria-label="Place another window on map" onClick={()=>startTool('window')}>Add another</button>}
      </div>}
      {ready && view==='floors' && stairEditor && <div className="stair-map-actions" role="group" aria-label="Stair map actions">
        <span>From <strong>L{stairEditor.fromLevel+1}</strong></span><StairDestination onMap building={b} item={stairEditor} onChange={setDraft}/>
        {propertyDirty ? <><MapFormSubmit form="facility-stair-form" label="Save stair on map" disabled={!!(stairIssue || previewError)}>Save</MapFormSubmit>
          <button type="button" aria-label="Discard stair changes on map" className="facility-secondary" onClick={discardPlacement}><X/></button></> : <button type="button" className="facility-secondary" onClick={()=>startTool('stair')}>Place another</button>}
        {(stairIssue || previewError) && <small role="status">{stairIssue || previewError}</small>}
      </div>}
      {dragging && <div className="facility-draw-hint facility-drag-hint" role="status"><VideoCamera /><span>{dragging === 'move' ? 'Moving the selected camera' : 'Aiming the selected camera'}<small>Release to update the unsaved preview. Escape cancels. Save camera commits.</small></span></div>}
      {(step === 2 || view === "floors") && <div className="facility-floor-picker"><Stack size={18} /><select aria-label="Building for floor editing" value={b?.
  id || ""} onChange={(e) => {
    if(editingDirty) {setError("Save or discard your preview before changing floors.");return;}
    setFloorBuilding(e.target.value);
    setFloor(0);
    select(e.target.value, "building");
  }}>{plan.buildings.map((b2) => <option value={b2.id} key={b2.id}>{b2.name}</option>)}</select><select aria-label="Active floor" value={floor} onChange={(e) => {
    switchFloor(+e.target.value);
  }}>{Array.from({ length: b?.floors || 1 }, (_, i) => <option key={i} value={i}>{i === 0 ? b?.base ? `Lowest modeled floor (${formatDistance(b.base,units)})` : "Ground floor" : "Level " + (i +
  1)}</option>)}</select><button className="facility-secondary" aria-label="Center active building" onClick={()=>b&&api.current?.centerSelection(b.id)}><Crosshair size={17}/></button></div>}
      {step === 1 ? <div className="building-map-key">{(shapeOpen && shapePreview || tool === 'position-building') && ready
        ? <><i/><span>Footprint preview</span>{measurements && shapeOpen && shapePreview && <strong>{formatDistance(shapePreview.width,units)} × {formatDistance(shapePreview.depth,units)}</strong>}</> : 'Building footprints'}</div> : <div className="facility-map-legend"><span><i className="coverage-key" />Estimated visibility</span><span><i className="route-key" />Route / object watch</span><span><i className="restricted-key" />Restricted</span><span>Selected camera’s ground-view envelope is shown in 3D.</span>{!!blindSpots?.length && <span><i className="blind-spot-key" />Blind spot · estimate</span>}</div>}
      {step!==5 && (!!displayed.cameras.length || displayed.route.length>1) && (visibilityPending || viewsUnavailable) && <div className="facility-visibility-status" role="status">
        {dragging ? 'Release to update this camera’s estimated view.' : visibilityPending ? 'Updating estimated views… You can keep editing.' : 'Some estimated views are unavailable. Coverage totals and handoff proposals are withheld; you can still edit, save and Undo.'}
        {!visibilityPending && <button type="button" onClick={visibility.retry}>Try views again</button>}
      </div>}
      {step === 5 && <div className="facility-rehearsal"><div className="facility-rehearsal-top"><button aria-label={playing ?
  "Pause rehearsal" : "Play rehearsal"} disabled={plan.route.length < 2 || !viewsReady} onClick={() => {
    if (seconds >= duration) setSeconds(0);
    setPlaying((v) => !v);
  }}>{playing ? <Pause weight="fill" /> : <Play weight="fill" />}</button><span>{seconds.toFixed(1)} / {duration.toFixed(1)} s{playRate > 1 ? ` · ${playRate}× playback` : ""}</span><input aria-label="Rehearsal time" type="range" min="0" max={duration.toFixed(1)} step=".1" value={Math.min(seconds, duration)} onChange={(e) => {
    setPlaying(false);
    setSeconds(+e.target.value);
  }} /></div><p><strong>Simulated Track P-014</strong><span>{visibleAtPosition===null ? (visibilityPending ? "Updating estimated visibility…" : "Estimated visibility unavailable") : visibleAtPosition.length ? "In estimated view: " + visibleAtPosition.
  join(", ") : "Blind spot \xB7 no camera observation"}</span></p><small>A planned route walked at an assumed {formatDistance(WALK_SPEED, units)}/s ({formatDistance(routeLength(plan.route), units)}), not measured movement or a person identity.</small>{viewsUnavailable && !visibilityPending && <button type="button" className="facility-visibility-retry" onClick={visibility.retry}>Try views again</button>}</div>}
    </div>
    <aside className="facility-properties" ref={properties}>
      <header><p className="eyebrow">STEP {step + 1} OF {STEPS.length}</p><h2>{["Locate your facility", "Shape a building", "Define f\
loors & labels", "Aim this camera", "Check estimated coverage", "Test camera handoffs", "Zones & object rules"][step]}</h2><p>{["Set a geographi\
c origin for your facility; dimensions use the local map grid.", "Start with a shape, add a quick rectangle, or trace the corners yourself.", "Add \
rooms, stairs, openings and pathways on each level.", "Adjust the camera\u2019s position and viewing volume.", "Select a camera to ins\
pect its modeled view.", "Draw a route and review proposed camera transitions.", "Mark restricted areas and define expected objects for review."][step]}</p></header>
      <div className="facility-property-body">
      {step === 0 && <fieldset className="facility-layer-choice"><legend>Map layer</legend>
        <div>{BASEMAPS.map(option => <label key={option.id}><input type="radio" name="facility-map-layer" value={option.id} checked={layer.id === option.id} disabled={!ready} onChange={() => chooseLayer(option.id)}/>{option.title}</label>)}</div>
        <small>{layer.disclosure}{layer.external ? ' Plans, cameras and recordings are never sent. This choice is remembered in this browser.' : ' Choose Satellite for a regional view and U.S. roof detail, or choose Streets or Aerial.'}</small></fieldset>}
      {step === 0 && <SiteForm onDirtyChange={setSiteDirty} onPreview={setSitePreview} addressFocus={addressFocus} focusAddress={()=>setAddressFocus(n=>n+1)} pickedOrigin={pickedOrigin} onPin={()=>startTool("site-pin")} ready={ready} plan={plan} commit={(next,message)=>{
        if(starterPending){setError('Apply or discard the map draft before saving site changes.');return false;}
        return commit(next,message);
      }} center={() => api.current?.center()} />}
      {step === 0 && !plan.buildings.length && !draftCandidates.length && <div className="facility-next-callout"><MapTrifold size={20} aria-hidden="true"/><div><strong>Next: outline your buildings</strong>
        <p>Start from buildings already mapped around your site, then keep the ones that are yours. Or trace each roof yourself{layer.external ? '' : ' (turn on Streets or Aerial to see your real site)'}. You can adjust every corner and dimension afterwards.</p>
        <div className="facility-next-actions"><button type="button" className="facility-primary" disabled={!ready || navigationDirty} onClick={() => {setView('2d');setDraftLoad(n => n + 1);}}><Buildings aria-hidden="true"/>Find mapped buildings</button>
        <button type="button" className="facility-secondary" disabled={!ready || navigationDirty} onClick={() => {go(1);setShapeOpen(false);startTool('building');}}><Polygon aria-hidden="true"/>Trace a building</button></div>
        <small>Finding sends only the search area outlined on the map to the OpenStreetMap building service chosen below. Outlines are volunteer-mapped and may be missing or out of date.</small></div></div>}
      {step === 0 && <OpenMapStarter units={units} drawnArea={drawnArea} onDrawArea={startTool} onCancelArea={()=>{setDrawnArea(null);cancelTool();setError('');}} ready={ready} plan={plan} commit={commit} onPendingChange={setStarterPending} onPreview={(buildings,replace,candidates=[]) => {setMapDrafts(buildings);setReplaceDrafts(!!replace);setDraftCandidates(candidates);}} onArea={setSearchArea} disabled={dirty} loadSignal={draftLoad} toggle={draftToggle} />}
      {step === 0 && <div className="facility-section-note"><MapPin/><p>Find your site, then trace buildings over the real map. Map pictures are a drawing guide, not a survey: verify dimensions on site. Imported files and examples open as separate facilities.</p></div>}
      {step === 1 && <>
        <BuildingShapePicker open={shapeOpen} onOpen={open=>{setShapeOpen(open);if(open)setView('2d');}} buildings={plan.buildings} near={selected.kind === 'building' ? selectedItem : undefined} units={units} onUnits={setUnits}
          onDirtyChange={setShapePending} onPreview={setShapePreview} onPick={pickBuildingPosition} add={addBuilding}
          disabled={dirty || plan.buildings.length >= LIMITS.buildings || !['select','position-building'].includes(tool)}
          picking={tool==='position-building'} ready={ready}/>
        {plan.buildings.length >= LIMITS.buildings && <p className="facility-caption">Building limit reached ({LIMITS.buildings}).</p>}
        <div className="facility-action-row building-shortcuts"><button className="facility-secondary" disabled={navigationDirty || plan.buildings.length >= LIMITS.buildings}
          onClick={()=>addSpacedBuilding({name:'Building',height:8,floors:2,footprint:[[-20,-10],[20,-10],[20,10],[-20,10],[-20,-10]]})}><Plus/>Add rectangle</button>
          <button className="facility-secondary" disabled={!ready || navigationDirty || plan.buildings.length >= LIMITS.buildings}
          onClick={()=>{setShapeOpen(false);startTool('building');}}><Polygon/>Draw building</button></div>
        {!shapeOpen && selected.kind === 'building' && draft?.id === selected.id && <form noValidate onSubmit={saveSelected}>
          <fieldset className="building-inspector" disabled={tool !== 'select' || shapePending}>
          <legend>Selected building</legend>
          <Field label="Building name" type="text" value={draft.name} onChange={v=>change('name',v)}/>
          <div className="facility-field-pair"><Field label="Building height" suffix="m" value={draft.height} min={1} max={150} onChange={v=>change('height',v)}/>
            <Field label="Number of floors" value={draft.floors} min={1} max={40} step="1" onChange={v=>change('floors',v)}/></div>
          <div className="facility-action-row building-tools">
            <button type="button" className="facility-secondary" disabled={!ready} onClick={moveBuilding}><MapPin/>Move on map</button>
            <button type="button" className="facility-secondary" onClick={()=>setDraft(rotateShape(draft,-90))}><ArrowClockwise/>Rotate 90°</button>
          </div>
          <button className="facility-primary" type="submit">Save building<Check/></button>
          <button type="button" className="facility-secondary room-building-launch" disabled={!!sketchBlock} title={sketchBlock || undefined} onClick={openSketch}><Stack/>Sketch rooms inside</button>
          <ShapeDimensions shape={draft} onChange={setDraft} units={units}/>
          <MeasurementSummary ring={draft.footprint} holes={draft.holes} units={units}/>
          {draft.source && <p className="facility-caption">OpenStreetMap {draft.source.id}. Original height basis {draft.source.heightBasis}. Original floor basis {draft.source.floorsBasis}. Updated {draft.source.updated}.</p>}
          <Field label="Building base" suffix="m" value={draft.base ?? 0} min={0} max={149} onChange={v=>change('base',v)}/>
          <p className="facility-caption">{draft.holes?.length || 0} courtyards. {draft.part && 'Independent building part. '}Roof height is above ground.</p>
          <button type="button" className="facility-secondary" disabled={editingDirty || plan.buildings.length >= LIMITS.buildings} onClick={copyOutline}>Copy building outline</button>
          <p className="facility-caption">Creates a separate shell with the same dimensions and floor count. Rooms and equipment stay with the original.</p>
          </fieldset>
        </form>}
        <ConstructionGuide/>
      </>}
      {step === 2 && <><section className="room-sketch-launch"><h3>Room sketch</h3><p>{sketchBlock || 'Lay out one room, a row, or both sides of a hallway.'}</p>{b ? <button className="facility-primary" disabled={!!sketchBlock} onClick={openSketch}><Stack/>Sketch rooms</button> : <button className="facility-secondary" onClick={()=>go(1)}><Plus/>Add a building</button>}
        {roomsHere.length>0 && <button className="facility-secondary room-walls-launch" disabled={navigationDirty || b.openFloors?.includes(floor)} onClick={openWalls}><Polygon/>Edit room walls</button>}
      </section><FacilityDoorways plan={plan} building={b} floor={floor} units={units} ready={ready} placing={tool==='doorway'}
        door={selected.kind==='doorway' && draft?.id===selected.id ? draft : null} dirty={propertyDirty}
        disabled={editingDirty && selected.kind!=='doorway'} onStart={()=>startTool('doorway')} onPlace={addDoorway}
        onChange={setDraft} onSave={saveSelected} onDiscard={discardPlacement} onSelect={select} onRemove={removeSelected}/>
      <FacilityWindows key={selected.kind==='window'?selected.id:'windows'} plan={plan} building={b} floor={floor} units={units} ready={ready} dirty={propertyDirty}
        item={selected.kind==='window' && draft?.id===selected.id && draft.level===floor && draft.buildingId===b?.id?draft:null} invalid={selected.kind==='window'?previewError:''}
        disabled={(editingDirty && selected.kind!=='window') || !!mapDrafts.length || !['select','window'].includes(tool)} placing={tool==='window'}
        onStart={()=>startTool('window')} onPlace={addWindow} onChange={setDraft} onSave={saveSelected} onDiscard={discardPlacement} onSelect={select} onRemove={removeSelected}/>
      <FacilityStairs plan={plan} building={b} floor={floor} item={stairEditor} ready={ready} units={units} dirty={!!stairEditor && propertyDirty} issue={stairIssue || (stairEditor && previewError)}
        disabled={(editingDirty && !stairEditor) || !!mapDrafts.length || !['select','stair'].includes(tool)} placing={tool==='stair'}
        onStart={()=>startTool('stair')} onSuggest={()=>addStair()} onAddLevel={addStairLevel} onChange={setDraft} onSave={saveSelected} onDiscard={discardPlacement} onSelect={select} onRemove={removeSelected}/>
      <FacilityLevels units={units} plan={plan} building={b} floor={floor} onFloor={switchFloor} commit={commit} disabled={editingDirty} onSelect={select}/><div className="facility-action-row"><button className="facility-primary" disabled={!ready || !b} onClick={() => startTool(
    "room"
  )}><Polygon />Draw room</button><button className="facility-secondary" disabled={!b || editingDirty} onClick={addRectangularRoom}><Plus />Add rectangular room</button><button className="facility-secondary" disabled={!ready} onClick={() => startTool(
    "label"
  )}><Plus />Place label</button></div><p className="facility-caption">Choose a building and floor on the map. Modeled floors divide the occupied height above the building base evenly. Room outlines reserve walls independently of the floor surface. Labels can name doors, corridors and outdoor areas.</p><div className="facility-item-list compact">{plan.
  rooms.filter((r) => r.buildingId === b?.id && r.level === floor).map((r) => <button key={r.id} className={selected.id ===
  r.id ? "selected" : ""} onClick={() => select(r.id, "room")}><Stack /><span>{r.name}</span></button>)}{plan.labels.filter(l => !l.buildingId || l.buildingId === b?.id && l.level === floor).map(
    (l) => <button key={l.id} className={selected.id === l.id ? "selected" : ""} onClick={() => select(l.id, "label")}><MapPin /><span>{l.
    name}<small>{l.buildingId ? `Level ${l.level + 1}` : "Outdoor / ground"}</small></span></button>
  )}</div>
        {["room", "label"].includes(selected.kind) && draft?.id === selected.id && <form noValidate onSubmit={saveSelected}><Field label={selected.kind ===
  "room" ? "Room name" : "Label text"} type="text" value={draft.name} onChange={(v) => change("name", v)} />{selected.kind ===
  "room" ? <><ShapeDimensions shape={draft} onChange={setDraft} units={units}/><Field label="Room wall height" suffix="m" value={draft.wallHeight} min={0.2} max={10} onChange={(v) => change(
    "wallHeight",
    v
  )} /></> : <div className="facility-field-pair"><Field label="Label east" suffix="m" value={draft.x} min={-2e3} max={2e3} onChange={(v) => change(
    "x",
    v
  )} /><Field label="Label north" suffix="m" value={draft.y} min={-2e3} max={2e3} onChange={(v) => change("y", v)} /></div>}
  {selected.kind === "label" && <label className="facility-field"><span>Label floor</span><select aria-label="Label floor" value={draft.buildingId ? `${draft.buildingId}:${draft.level}` : "outdoor"} onChange={e => {
    const next = { ...draft }; delete next.buildingId; delete next.level;
    if (e.target.value !== "outdoor") { const [id, level] = e.target.value.split(":"); next.buildingId = id; next.level = Number(level); }
    setDraft(next);
  }}><option value="outdoor">Outdoor / ground plan · all ground views</option>{plan.buildings.flatMap(b2 => Array.from({ length: b2.floors }, (_, i) => <option value={`${b2.id}:${i}`} key={`${b2.id}:${i}`}>{b2.name} · Level {i + 1}</option>))}</select></label>}
  <button className="facility-primary" type="submit">Save {selected.
  kind}<Check /></button></form>}
        <button className="facility-secondary" onClick={() => {
    place("label", [0, 0]);
  }}>Add label at origin</button>
      </>}
      {(step === 3 || step === 4) && <>{step === 4 && (coverage ? <CoverageMetrics metrics={coverage} blindZone={blindZone} onBlindZone={setBlindZone} blindSpots={blindSpots} dirty={propertyDirty} units={units}/> : <section className="facility-coverage-metrics" aria-label="Estimated coverage metrics"><h3 className="facility-subheading">Estimated coverage</h3><p className="facility-caption" role="status">{viewsUnavailable && !visibilityPending ? 'Coverage is unavailable until estimated camera views recover.' : coverageStatus === 'error' ? coverageError : 'Updating coverage… You can keep editing your plan.'}</p>{coverageStatus === 'error' && <button type="button" className="facility-secondary" onClick={retryCoverage}>Try coverage again</button>}</section>)}<div className="facility-action-row"><button className="facility-secondary" disabled={!ready} onClick={() => startTool(
    "camera"
  )}><Plus />Place camera</button><button className="facility-link" onClick={() => place("camera", [0, -20])}>Add with coordinates</button></div>
        <label className="facility-field"><span>Selected camera</span><select aria-label="Selected camera" value={selected.
  kind === "camera" ? selected.id : ""} onChange={(e) => select(e.target.value, "camera")}><option value="">Choose a camera…</option>{plan.
  cameras.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.name}</option>)}</select></label>
        {selected.kind === 'camera' && draft?.id === selected.id && <>
          <div className="facility-camera-actions"><button className="facility-secondary" disabled={!ready} onClick={()=>api.current?.centerCamera(selected.id)}><Crosshair/>Center camera</button><button className="facility-secondary" disabled={!ready} onClick={()=>startTool('aim-camera')}>Aim on map</button><button className="facility-secondary" disabled={!ready} onClick={()=>startTool('move-camera')}>Move on map</button></div>
          <p className="facility-caption facility-manipulate-help">Drag the selected camera or its round heading handle on the map. With the map or a button focused, Alt+Arrow nudges 0.5 m and [ or ] rotates 5°. These change the preview only; Save camera commits.</p>
          <FacilityCameraPreview onCount={onPreviewCount} suspended={mapFocus} key={selected.id}
             camera={preview.cameras.find(c=>c.id===selected.id)}
             facilityName={plan.name} origin={plan.origin} mapPick={calibrationMapPick}
             onRequestMapPoint={requestCalibrationMapPoint}
             onCenter={()=>api.current?.centerCamera(selected.id)} onAim={()=>startTool('aim-camera')}/>
        </>}
        {selected.kind === "camera" && draft?.id === selected.id ? <form id="facility-camera-form" noValidate className="facility-camera-form" onSubmit={saveSelected}>
          <Field label="Camera name" type="text" value={draft.name} onChange={(v) => change("name", v)} />
          <Field label="Recorder channel" type="text" suffix="optional" maxLength={60} value={draft.channel ?? ''} onChange={(v) => optional("channel", v)} />

          <Field label="Mount elevation above ground" suffix="m" value={draft.z} min={0.5} max={150} onChange={(v) => change(
    "z",
    v
  )} />
          <div className="facility-field-pair"><Field label="Direction from north" suffix="°" value={draft.bearing} min={0} max={359.99} onChange={(v) => change(
    "bearing",
    v
  )} /><Field label="Tilt downward" suffix="°" value={draft.tilt} min={0} max={89} onChange={(v) => change(
    "tilt",
    v
  )} /></div>
          <label className="facility-direction-slider"><span>Rotate view</span><input aria-label="Rotate camera view" type="range" min="0" max="359" step="1" value={draft.
  bearing || 0} onChange={(e) => change("bearing", +e.target.value)} /></label>
          <Field label="Horizontal field of view" suffix="°" value={draft.hfov} min={5} max={170} onChange={(v) => change(
    "hfov",
    v
  )} />
          <label className="facility-field"><span>Lens preset<small>typical</small></span><select aria-label="Lens preset (typical)" value={lensPreset(draft.hfov)?.id || ''} onChange={(e) => { const lens = LENS_PRESETS.find(l => l.id === e.target.value); if (lens) change("hfov", lens.hfov); }}><option value="">Custom angle</option>{LENS_PRESETS.map(l => <option key={l.id} value={l.id}>{l.label} · {l.hfov}°</option>)}</select></label>
          <Field label="Maximum viewing range" suffix="m" value={draft.range} min={1} max={300} onChange={(v) => change(
    "range",
    v
  )} />
          <Field label="Horizontal resolution" suffix="px" value={draft.pixelsWide} min={PIXELS_WIDE.min} max={PIXELS_WIDE.max} step="1" onChange={(v) => optional("pixelsWide", v)} />
          <PixelDensity camera={draft} units={units} />
          <details className="facility-advanced"><summary>Position and vertical field of view</summary><div className="facility-field-pair"><Field label="Camera east" suffix="m" value={draft.
  x} min={-2e3} max={2e3} onChange={(v) => change("x", v)} /><Field label="Camera north" suffix="m" value={draft.y} min={-2e3} max={2e3} onChange={(v) => change(
    "y",
    v
  )} /></div><Field label="Vertical field of view" suffix="°" value={draft.vfov} min={5} max={150} onChange={(v) => change(
    "vfov",
    v
  )} /></details>
          <label className="facility-checkbox"><input type="checkbox" checked={draft.enabled} onChange={(e) => change("e\
nabled", e.target.checked)} />Include in coverage estimates</label>
          {note}<button className="facility-primary" type="submit">Save camera<Check /></button>
        </form> : <p className="facility-caption">Select a camera in the inventory, or place the first camera.</p>}
        {step === 3 && <p className="hint">Use the source preview to compare your camera placement. View guides are estimates; centering moves the map, not a physical camera.</p>}
        <button type="button" className="facility-secondary facility-installer-button" disabled={navigationDirty || !plan.cameras.length || !savedViews} title={navigationDirty ? 'Save or discard edits first' : !savedViews ? 'Estimated views must finish for the saved plan' : undefined} onClick={downloadInstallerSheet}><Printer />Download installer sheet</button>
        <p className="facility-caption">Printable offline page of the saved plan: mounts, angles, lenses and DORI distances. {DORI_NOTE}.</p>
      </>}
      {step === 2 && <><FloorGeometry pending={linePending} onPendingChange={setLinePending} pointDraftPending={pathPointsPending} onPointDraftChange={setPathPointsPending} plan={plan} building={b} floor={floor} selected={selected} draft={draft} onDraft={setDraft} onSelect={select} commit={commit} onDraw={startTool} disabled={dirty} ready={ready} units={units}/></>}
      {step === 5 && <><div className="facility-action-row"><button className="facility-primary" disabled={!ready} onClick={() => startTool(
    "route"
  )}><Path />Draw route</button><button className="facility-secondary" disabled={plan.route.length < 2 || !viewsReady} onClick={() => {
    setSeconds(0);
    setPlaying(true);
  }}><Play />Run rehearsal</button></div><p className="facility-caption">Follow the route in the map and scrub the timeline. Coverage changes produce proposals for review; no identity matching is running.</p>{plan.route.length>1 && <><LineDimensions disabled={routePointsPending} onDirtyChange={setLinePending} points={plan.route} onChange={route=>commit({...plan,route},'Route dimensions saved — Undo available')} units={units}/><p className="facility-caption">Route dimension edits save immediately. Undo restores the previous geometry.</p></>}<PointListEntry label="Route points" units={units} disabled={linePending} submitLabel={plan.route.length>1?'Replace route with these points':'Save route points'} onSubmit={route=>commit({...plan,route},'Route saved from point list — Undo available')} onDirtyChange={setRoutePointsPending}/><h3 className="facility-subheading">Proposed transitions</h3>{proposals===null ? <p className="facility-caption">{visibilityPending ? 'Updating estimated views before proposing transitions…' : 'Transitions are unavailable because the estimated views could not be completed.'}</p> : proposals.length ? proposals.map((p) => <div className="facility-proposal" key={p.key}><strong>{p.from}<CaretRight />{p.to}</strong><small>At {p.
  seconds.toFixed(1)} s · simulated, unverified</small><div><button aria-pressed={decisions[p.key] === "link"} onClick={() => setDecisions(
    (d) => ({ ...d, [p.key]: "link" })
  )}>Link in rehearsal</button><button aria-pressed={decisions[p.key] === "separate"} onClick={() => setDecisions(
    (d) => ({ ...d, [p.key]: "separate" })
  )}>Keep separate</button></div>{decisions[p.key] && <p>{decisions[p.key] === "link" ? "Linked for this rehearsal." : "\
Kept as separate tracks."} This does not verify identity.</p>}</div>) : <p className="facility-caption">No camera transitions on this route yet. Draw a route through two estimated camera views.</p>}{note}<p className="facility-caption">Rehearsal decisions last for this session. Real cross-camera tracking needs calibrated cameras, synchronized recordings, qualified detection and association models, and source review.</p></>}
      {step === 6 && <FacilityZones units={units} plan={plan} selectedId={selected.kind === 'zone' ? selected.id : ''} onSelect={selectZone} onDraw={()=>startTool('zone')} commit={commit} disabled={propertyDirty} ready={ready} building={b} floor={floor} onDirtyChange={setZoneDirty}/>}
      {!(step === 1 && (selected.kind !== 'building' || shapeOpen || shapePending || tool !== 'select')) && selectedItem && step !== 0 && step !== 5 && step !== 6 && !['window','doorway','opening','path','stair'].includes(selected.kind) && <button className="facility-delete" onClick={removeSelected}><Trash />Remove {selected.
  kind}<small>Undo available</small></button>}
      </div>
      <div className="facility-step-footer">{propertyDirty && !directPlacement && <div className="facility-unsaved"><span>Previewing unsaved edits</span><button onClick={() => {
    if (positionPick.current) cancelTool();
    setDraft(structuredClone(selectedItem));
    setError("");
  }}>Discard preview</button></div>}{propertyDirty && previewError && <p className="error facility-preview-error" role="status">Preview not shown — the map keeps the saved geometry. {localizeLengths(previewError,units)}</p>}{error && <p className="error" role="alert">{localizeLengths(error,units)}</p>}{step === 1 && shapeOpen ? <div className="building-create-footer">
        {shapePending
          ? <button type="reset" form="facility-new-building" className="facility-secondary" disabled={tool !== 'select'}>Discard shape draft</button>
          : <button type="button" className="facility-secondary" disabled={tool !== 'select'} onClick={()=>setShapeOpen(false)}>Close shapes</button>}
        <button type="submit" form="facility-new-building" className="facility-primary" disabled={!shapePreview || dirty || tool !== 'select'}><Plus/>Add selected shape</button>
      </div> : <div><button className="facility-secondary" disabled={step ===
  0} onClick={() => go(step - 1)}><CaretLeft />Back</button>{step < STEPS.length - 1 ? <button className="facility-primary" onClick={() => go(
    step + 1
  )}>Continue<CaretRight /></button> : <button disabled={dirty} className="facility-primary" onClick={() => download(
    plan
  )}>Export plan<DownloadSimple /></button>}</div>}</div>
    </aside>{wallRoom && <RoomWallEditor plan={plan} building={b} level={floor} initialRoom={wallRoom} units={units} onUnits={setUnits} onClose={closeWalls} commit={commit}/>}
    {sketchOpen && b && <RoomSketch plan={plan} building={b} level={floor} units={units} onUnits={setUnits} onSave={saveSketch} error={error} onClose={closeSketch}/>}<>{pasteOpen && <PlanPasteDialog close={() => setPasteOpen(false)} onImport={text=>onImportFacilities(text)} onDirtyChange={onImportDraftChange} />}</><input ref={input} hidden type="file" accept=".json,application/json" aria-label="Import facility plan" onChange={importFile} />
  </section></MeasurementUnits.Provider>;
}
const percent = formatCoveragePercent;
// Pixel density bands for the draft camera; nothing is shown until a horizontal resolution is entered.
function PixelDensity({ camera, units }) {
  const bands = doriDistances(camera);
  if (!bands) return <p className="facility-caption facility-dori-empty">{pixelsWideOK(camera?.pixelsWide) ? 'Enter a valid height, viewing angles and range to estimate pixel-density distances.' : `Enter the horizontal resolution (${PIXELS_WIDE.min}–${PIXELS_WIDE.max} px) to estimate Detect, Observe, Recognize and Identify distances.`}</p>;
  const { near, far } = groundRange(camera), farDensity = far > near ? densityAtGround(camera, far) : null;
  return <div className="facility-dori" role="group" aria-label="Pixel density estimate">
    <p className="facility-dori-note"><WarningCircle size={15} />{DORI_NOTE}</p>
    <table><thead><tr><th scope="col">Band</th><th scope="col">≥ px/m</th><th scope="col">Centreline ground range</th></tr></thead><tbody>{bands.map(band => <tr key={band.id}><th scope="row"><i style={{ background: band.color }} />{band.name}</th><td>{band.ppm}</td><td>{band.reached ? <>{formatDistanceRange(band.from, band.to, units)}{band.limited && <small> · view limit</small>}</> : 'Not reached'}</td></tr>)}</tbody></table>
    <p className="facility-caption">Estimated horizontal detail across the ground, perpendicular to the camera’s bearing. Ranges run forward from the mount along that bearing within the modeled view, before wall shadows.{farDensity !== null && <> About {formatReadoutNumber(farDensity,{digits:0})} px/m at the far centreline limit.</>} Colored lines mark thresholds inside the estimated ground view, including off-axis areas. IEC 62676-4 figures are planning thresholds; verify detail on site.</p>
  </div>;
}
function CoverageMetrics({ metrics, blindZone, onBlindZone, blindSpots, dirty, units }) {
  const shown = metrics.zones.find(z => z.id === blindZone && z.estimated);
  return <section className="facility-coverage-metrics" aria-label="Estimated coverage metrics"><h3 className="facility-subheading">Estimated coverage</h3>
    {metrics.zones.length || metrics.route ? <table><thead><tr><th scope="col">Area</th><th scope="col">Coverage<small>≥1 camera</small></th><th scope="col">Overlap<small>≥2 cameras</small></th><th scope="col" aria-label="Blind-spot overlay" /></tr></thead><tbody>
      {metrics.zones.map(z => <tr key={z.id}><th scope="row">{z.name}<small>{z.type === 'object_watch' ? 'Object watch' : 'Restricted'}{z.estimateReason === 'indoor' ? ' · indoor' : ''}</small>{z.estimated && <small>{formatArea(z.area, units)} planned area</small>}</th>{z.estimated ? <><td>{percent(z.coverage)}</td><td>{percent(z.overlap)}</td><td><button type="button" className="facility-blind-toggle" aria-pressed={blindZone === z.id} aria-label={`Blind spots for ${z.name}`} onClick={() => onBlindZone(blindZone === z.id ? '' : z.id)}>Blind spots</button></td></> : <td colSpan={3} className="facility-not-estimated">{z.estimateReason === 'indoor' ? 'Not estimated · ground-plane only' : z.estimateReason === 'visibility-unavailable' ? 'Not estimated · camera views unavailable' : z.estimateReason === 'geometry-limit' ? 'Not estimated · geometry is too complex' : 'Not estimated · geometry could not be resolved'}</td>}</tr>)}
      {metrics.route && <tr><th scope="row">Handoff route<small>{formatDistance(metrics.route.length, units)} path length</small></th>{metrics.route.estimated===false ? <td colSpan={3} className="facility-not-estimated">Not estimated · camera views unavailable</td> : <><td>{percent(metrics.route.coverage)}</td><td>{percent(metrics.route.overlap)}</td><td /></>}</tr>}
    </tbody></table> : <p className="facility-caption">Add an enabled outdoor zone (step 7) or a handoff route (step 6) to estimate coverage.</p>}
    {shown && blindSpots && <p className="facility-caption" role="status">{blindSpots.length ? `Map shows uncovered areas in ${shown.name}.` : `No uncovered area in ${shown.name}.`}</p>}
    {metrics.zones.some(z => !z.estimated && z.estimateReason !== 'indoor') && <p className="facility-caption">Change or simplify the zone or camera plan to retry unavailable estimates. You can still edit, save and Undo.</p>}
    {metrics.route && metrics.route.estimated!==false && <p className="facility-caption" aria-label="Route coverage details">{formatDistance(metrics.route.uncoveredLength, units)} of the route is outside the drawn coverage. Longest continuous gap: {formatDistance(metrics.route.longestBlindStretch, units)}.</p>}
    <p className="facility-caption">Zone percentages measure area inside the drawn ground coverage. Overlap requires two different cameras. Routes measure path length for {metrics.cameras} included {metrics.cameras === 1 ? 'camera' : 'cameras'}. {dirty ? 'Includes the unsaved camera preview. ' : ''}Indoor and level zones are not estimated because coverage is ground-plane only. Planning estimate; verify on site.</p>
  </section>;
}
function SiteForm({ plan, commit, center, pickedOrigin, onPin, ready, onDirtyChange, onPreview, addressFocus, focusAddress }) {
  const [name, setName] = useState(plan.name), [lng, setLng] = useState(plan.origin[0]), [lat, setLat] = useState(plan.origin[1]);
  const [locating, setLocating] = useState(false), [locationNote, setLocationNote] = useState("");
  const mapped = plan.buildings.some(b => b.source), [keep, setKeep] = useState(mapped), [formError, setFormError] = useState("");
  const hasGeometry = plan.buildings.length || plan.cameras.length || plan.labels.length || plan.zones?.length || plan.route.length;
  const stopRequest = useRef(null);
  const [chooseLocation, setChooseLocation] = useState(false);
  function stopLocating() {
    stopRequest.current?.();
    stopRequest.current = null;
    setLocating(false);
  }
  function manualCoordinate(setValue, value) {
    stopLocating();
    setChooseLocation(false);
    setLocationNote("");
    onPreview(null);
    setValue(value);
  }
  const changed=name!==plan.name || lng!==plan.origin[0] || lat!==plan.origin[1];
  useEffect(()=>{onDirtyChange(changed);return()=>onDirtyChange(false);},[changed,onDirtyChange]);
  useEffect(() => () => { stopRequest.current?.(); onPreview(null); }, []);
  useEffect(()=>{
    if(!pickedOrigin)return;
    stopLocating();setChooseLocation(false);setLng(+pickedOrigin[0].toFixed(7));setLat(+pickedOrigin[1].toFixed(7));
    setLocationNote('Map pin suggestion. Review coordinates, then Save site.');
    onPreview([...pickedOrigin]);
  },[pickedOrigin]);
  function locate() {
    if (locating) return;
    function unavailable(message) {
      setLocating(false);
      setChooseLocation(true);
      setLocationNote(message + " Search for the facility address, pick its roof on the map, or enter coordinates.");
    }
    if (!window.isSecureContext || !navigator.geolocation) {
      unavailable("Device location is unavailable here.");
      return;
    }
    setChooseLocation(false);
    setLocating(true);
    setLocationNote("Allow location access to look for a precise reading (up to 20 seconds).");
    stopRequest.current = requestSiteLocation(navigator.geolocation, {
      progress: setLocationNote,
      failed: unavailable,
      found: (origin, radius) => {
        setLocating(false);
        setLng(origin[0]);
        setLat(origin[1]);
        onPreview(origin);
        setLocationNote(`Device estimate within ${radius}. Check the pin against the building before choosing Save site.`);
      },
    });
  }
  useEffect(() => {
    stopLocating();
    setChooseLocation(false);
    setLocationNote("");
    setName(plan.name);
    setLng(plan.origin[0]);
    setLat(plan.origin[1]);
    setKeep(plan.buildings.some(b => b.source));
    setFormError("");
    onPreview(null);
  }, [plan]);
  return <><button type="button" className="facility-secondary" disabled={!ready} onClick={()=>{stopLocating();setLocationNote("Click the facility on the map.");onPin();}}>Pick site on map</button><AddressSearch focusSignal={addressFocus} initiallyOpen={!hasGeometry} onChoose={p=>{stopLocating();setChooseLocation(false);setLng(+p.origin[0].toFixed(7));setLat(+p.origin[1].toFixed(7));onPreview([+p.origin[0].toFixed(7),+p.origin[1].toFixed(7)]);setLocationNote('Suggested: '+p.label+'. The map shows this place; check the pin, then Save site. Existing plan positions remain unchanged until then.');}} /><form onSubmit={(e) => {
    e.preventDefault();
    if (locating || chooseLocation) return;
    const moved = lng !== plan.origin[0] || lat !== plan.origin[1];
    let next = { ...plan, name, origin: [lng, lat] };
    if (moved && keep && hasGeometry) {
      try { next = { ...reoriginPlan(plan, [lng, lat]), name }; } catch (x) { setFormError(x.message); return; }
    }
    setFormError("");
    if (commit(next, moved && keep && hasGeometry ? "Site origin saved — buildings and cameras kept their map positions" : "Site origin saved — choose an area and review building outlines below")) center();
  }}><button type="button" className="facility-secondary" disabled={locating} onClick={locate}>{locating ? "Finding location…" : "Use my location"}</button>
  {locating && <button type="button" className="facility-secondary" onClick={() => { stopLocating(); setLocationNote("Location search cancelled. You can search by address or choose a map pin."); }}>Cancel location</button>}
  <p className="facility-caption">A new plan starts in central Kansas. Use my location asks your device for an estimate within 100 m. If the pin looks wrong, search for the facility address or pick its roof on the map.</p>
  {locationNote && <p className="facility-caption" role="status">{locationNote}</p>}
  {chooseLocation && <div className="facility-action-row">
    <button type="button" className="facility-secondary" onClick={focusAddress}>Find by address</button>
    <button type="button" className="facility-secondary" onClick={()=>{setChooseLocation(false);setLocationNote("Review the coordinates below before saving.");}}>Keep entered coordinates</button>
  </div>}
  <Field label="Facility name" type="text" value={name} onChange={setName} /><Field label="Latitude" value={lat} min={-80} max={80} onChange={v=>manualCoordinate(setLat,v)} /><Field label="Longitude" value={lng} min={-180} max={180} onChange={v=>manualCoordinate(setLng,v)} />
  {!!hasGeometry && <label className="facility-checkbox"><input type="checkbox" checked={keep} onChange={e=>setKeep(e.target.checked)} />Keep buildings at their map positions<small>{mapped ? 'On by default because this plan has map-sourced buildings.' : 'Off by default for hand-drawn plans.'}</small></label>}
  <p className="facility-caption">Building and camera positions are meters east and north of this origin. {hasGeometry && keep ? 'Saving a new origin re-centres the local grid; buildings, cameras, zones and routes keep their map positions and dimensions.' : 'Changing the origin moves the whole plan geographically.'} This is a local planning coordinate system, not a surveyed model.</p>{formError && <p className="error" role="alert">{formError}</p>}<button className="facility-primary" type="submit" disabled={locating || chooseLocation}>Save site<Check /></button>{changed && <button type="button" className="facility-secondary" onClick={()=>{stopLocating();setChooseLocation(false);setName(plan.name);setLng(plan.origin[0]);setLat(plan.origin[1]);setLocationNote('');setFormError('');onPreview(null);}}>Discard site edits</button>}</form></>;
}
function PlanPasteDialog({ close, onImport, onDirtyChange }) {
  const ref = useRef();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const dirty=!!text.trim(),dirtyCallback=useRef(onDirtyChange);dirtyCallback.current=onDirtyChange;
  useEffect(()=>{dirtyCallback.current?.(dirty);},[dirty]);
  useEffect(()=>()=>dirtyCallback.current?.(false),[]);
  function requestClose(){if(!dirty || window.confirm('Discard pasted facility JSON? It has not been imported.'))close();}
  useEffect(() => {
    const before = document.activeElement;
    ref.current.showModal();
    return () => before?.focus();
  }, []);
  return <dialog aria-labelledby="facility-import-title" className="modal facility-paste-modal" ref={ref} onCancel={e=>{e.preventDefault();requestClose();}} {...backdropDismiss(requestClose)}><div className="modal-heading"><h2 id="facility-import-title">Import facility JSON</h2><button className="icon-button" onClick={requestClose} aria-label="Close JSON import"><X /></button></div><p>Paste an exported facility plan. Only validated geometry and labels are retained. Maximum 4 MB for a facility collection, 2 MB per facility. Import adds separate facilities and keeps existing work.</p><form onSubmit={(e) => {
    e.preventDefault();
    try {
      if (onImport(text)) close();
    } catch (e2) {
      setError(e2.message);
    }
  }}><label className="facility-field"><span>Facility plan JSON</span><textarea autoFocus aria-label="Facility plan JSON" value={text} onChange={(e) => setText(
  e.target.value)} maxLength={4e6} required rows={9} spellCheck={false} /></label>{error && <p className="error" role="alert">{error}</p>}<div className="facility-paste-actions"><button className="facility-secondary" type="button" onClick={close}>{dirty?'Discard pasted JSON':'Cancel'}</button><button className="facility-primary" type="submit">Import pasted plan<UploadSimple /></button></div></form></dialog>;
}
export {
  FacilityBuilder
};
