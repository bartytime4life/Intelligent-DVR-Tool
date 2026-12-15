import React, {useRef, useState} from 'react';
import {readInventory} from './xprotect-inventory.mjs';

const template = {site:'Example site',count:1,array:[
  {id:'00000000-0000-0000-0000-000000000001',displayName:'Example camera',enabled:false}
]};
const templateUrl = 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(template,null,2));

export default function XProtectInventory({onPick, selected}) {
  const [inventory, setInventory] = useState(null);
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState('');
  const generation = useRef(0);
  function clear() {
    generation.current++;
    setInventory(null); setSearch(''); setMessage('');
    if (selected) onPick(null);
  }
  async function load(event) {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    clear();
    const ticket = generation.current;
    setMessage('Reading inventory…');
    try {
      const list = await readInventory(file);
      if (ticket !== generation.current) return;
      setInventory(list); setMessage('');
    } catch (error) {
      if (ticket === generation.current) setMessage(error.message);
    }
  }
  const term = search.trim().toLowerCase();
  const matches = inventory?.cameras.filter(c => c.name.toLowerCase().includes(term) || c.id.includes(term));
  return <section className="backup-channel-path xp-list" aria-label="XProtect inventory">
    <div className="xp-title"><strong>Choose from a camera list</strong>
      <a href={templateUrl} download="xprotect-inventory.json">Download JSON template</a></div>
    <p>Optional · Use an approved single-site list without passwords. The list stays in this tab. You can also enter a GUID below.</p>
    <label>Import XProtect inventory<input type="file" accept=".json,application/json" onChange={load}/></label>
    {(inventory || message) && <button type="button" className="button" onClick={clear}>Clear inventory</button>}
    {message && <p role="status">{message}</p>}
    {inventory && <>
      <p><strong>{inventory.site}</strong> · {inventory.cameras.length} listed · {inventory.cameras.filter(c=>c.enabled).length} enabled</p>
      {!inventory.cameras.some(c=>c.enabled) && <p>No enabled cameras. The template contains a disabled example. Request an approved inventory from your administrator.</p>}
      <label>Find by camera name or GUID<input type="search" value={search} onChange={e=>setSearch(e.target.value)}
        onKeyDown={e=>{if (e.key === 'Enter') e.preventDefault();}} spellCheck="false"/></label>
      <p role="status">{matches.length ? `${matches.length} matches · Check the GUID before choosing.` : 'No matches. Try a different name or GUID.'}</p>
      <div className="xp-results">
        {matches.map(c => <button key={c.id} type="button" disabled={!c.enabled || selected === c.id}
          aria-pressed={selected === c.id} onClick={()=>onPick(c, inventory.site)}>
          <span><strong>{c.name}</strong>{c.duplicate && ' · Duplicate name'}<small>{c.id}</small></span>
          <span>{!c.enabled ? 'Disabled' : selected === c.id ? 'Selected' : 'Use camera'}</span>
        </button>)}
      </div>
      <p>Choosing a camera replaces the draft and clears bridge details. Clearing or replacing this list also clears a selected draft.</p>
    </>}
  </section>;
}
