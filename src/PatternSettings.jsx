import React, { useEffect, useRef, useState } from 'react';
import { checkArea, checkSettings, defaultSettings, MAX_OWN_AREAS, patternDefinitions, patternSettings } from './patterns.mjs';

const names = {visit:'Time in an area', enter:'Entry', exit:'Exit', return:'Return', travel:'Direction of travel', near:'People near each other', 'object-stays':'Object arrives with a person and stays', 'object-leaves':'Object gone after being beside a person', 'vehicle-stop':'Vehicle stops and later moves'};
const empty = {name:'', left:'25', top:'25', width:'50', height:'50'};
const sides = [['left', 'Left edge'], ['top', 'Top edge'], ['width', 'Width'], ['height', 'Height']];
const areaOf = f => ({name:f.name.trim(), rect:[f.left, f.top, f.width, f.height].map(v => v.trim() === '' ? NaN : Number(v) / 100)});

// Areas and thresholds behind the patterns in the timeline. Changing one recalculates at once.
export default function PatternSettings({value, areas, onChange, onDraft, live = false}) {
  const [form, setForm] = useState(null), [message, setMessage] = useState('');
  // Closing the form returns keyboard focus to the button that opened it.
  const opener = useRef(null), wasOpen = useRef(false);
  useEffect(() => { if (!form && wasOpen.current) opener.current?.focus(); wasOpen.current = Boolean(form); }, [form]);
  const [typed, setTyped] = useState({});
  useEffect(() => () => onDraft(null), [onDraft]);
  const edit = next => { setForm(next); setMessage(''); onDraft(next && !checkArea({...areaOf(next), name:'draft'}) ? areaOf(next) : null); };
  function add(event) {
    event.preventDefault();
    const area = areaOf(form), problem = checkArea(area) ||
      ([...areas, ...value.areas].some(a => a.name === area.name) ? 'Another area already has this name.' : null);
    if (problem) return setMessage(problem);
    onChange({...value, areas:[...value.areas, area]}); edit(null);
  }
  function setting(id, raw) {
    setTyped(t => ({...t, [id]:raw}));
    const settings = {...value.settings, [id]:raw.trim() === '' ? NaN : Number(raw)};
    try { checkSettings(settings); setMessage(''); onChange({...value, settings}); } catch (error) { setMessage(error.message); }
  }
  return <section className="person-movement pattern-settings" aria-label="Areas and patterns">
    <h3>Areas and patterns</h3>
    <p>The timeline lists entries, exits, time in an area, returns, direction of travel and people near each other. It uses the boxes already found, so nothing is analyzed again.</p>
    <label><input type="checkbox" checked={value.fixedCamera} onChange={e => onChange({...value, fixedCamera:e.target.checked})} /> This camera does not move or zoom. Needed for direction of travel.</label>
    {areas.length + value.areas.length > 0 ? <ul className="pattern-areas">
      {areas.map(a => <li key={`rule-${a.name}`}><span><strong>{a.name}</strong> · from this analysis’s rules ({a.labels.slice(0, 3).join(', ')}{a.labels.length > 3 ? ` and ${a.labels.length - 3} more` : ''})</span></li>)}
      {value.areas.map(a => <li key={a.name}><span><strong>{a.name}</strong> · added here, every tracked type</span>
        <button type="button" className="text-button" aria-label={`Remove area ${a.name}`} onClick={() => onChange({...value, areas:value.areas.filter(x => x !== a)})}>Remove</button></li>)}
    </ul> : <p>No area is set. Add one, such as a doorway or a parking space.</p>}
    {form ? <form onSubmit={add} className="pattern-form" aria-label="New area">
      <label>Area name<input value={form.name} maxLength={60} autoFocus onChange={e => edit({...form, name:e.target.value})} /></label>
      {sides.map(([id, label]) => <label key={id}>{label} (%)<input type="number" min="0" max="100" step="1" value={form[id]} onChange={e => edit({...form, [id]:e.target.value})} /></label>)}
      <div className="local-analysis-actions"><button className="button amber">Add area</button><button type="button" className="text-button" onClick={() => edit(null)}>Cancel</button></div>
      <p>The dashed outline on the picture shows where it will be. Areas last until you {live ? 'clear this timeline' : 'open another recording'} or reload the page.</p>
    </form> : value.areas.length < MAX_OWN_AREAS && <button ref={opener} type="button" className="button" onClick={() => edit(empty)}>Add an area</button>}
    {message && <p className="recognition-error" role="alert">{message}</p>}
    <details><summary>How each pattern is decided</summary>
      <dl>{Object.entries(names).map(([id, name]) => <div key={id}><dt>{name}</dt><dd>{patternDefinitions[id]}</dd></div>)}</dl>
      <div className="pattern-form">{patternSettings.map(s => <label key={s.id}>{s.label} ({s.unit})
        <input type="number" min={s.min} max={s.max} step={s.step} value={typed[s.id] ?? value.settings[s.id]} onChange={e => setting(s.id, e.target.value)} aria-describedby={`pattern-${s.id}`} />
        <small id={`pattern-${s.id}`}>{s.help}</small></label>)}</div>
      <button type="button" className="text-button" onClick={() => { setTyped({}); setMessage(''); onChange({...value, settings:defaultSettings}); }}>Use the standard values</button>
    </details>
  </section>;
}
