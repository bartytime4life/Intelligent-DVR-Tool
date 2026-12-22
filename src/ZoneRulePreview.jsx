import React, {useState} from 'react';
import {FACILITY_CLASSES, previewZoneRules} from './facility-zones.mjs';

export default function ZoneRulePreview({zone,cameras,dirty=false,disabled=false}) {
  const [label,setLabel]=useState('person');
  const preview=previewZoneRules(zone,cameras);
  return <section className="facility-image-rule" aria-label="Rule effect preview">
    <h4>What this rule will flag</h4>
    <p className="facility-caption">{dirty ? 'Previewing unsaved changes. Save the zone before export.' : 'Previewing the saved zone used for export.'}</p>
    {!preview.ready ? <p role="status" className="facility-caption">Not ready to export: {preview.problem}</p> : <>
      <p className="facility-caption"><strong>{preview.labels.length} {preview.labels.length===1 ? 'class' : 'classes'} selected for review</strong> in {preview.cameraName}'s image region.</p>
      <p className="facility-caption">A detection must meet confidence {preview.threshold} and the region's presence requirement of {preview.dwell} seconds, with up to {preview.maxGap} seconds between sightings.</p>
      <label className="facility-field"><span>Check an item class</span><select value={label} disabled={disabled} onChange={event=>setLabel(event.target.value)}>
        {FACILITY_CLASSES.map(name=><option value={name} key={name}>{name}</option>)}
        <option value="">Item not in this model's classes</option>
      </select></label>
      <p className="facility-caption" role="status">{label==='' ? 'Unsupported item: this model has no dedicated class for it. No reliable item-specific result is available.' : preview.labels.includes(label) ? `${label}: selected for review if the image-region, confidence and timing conditions are met.` : `${label}: no rule for this class in this export. That does not mean the scene is safe or the item is absent.`}</p>
      <details><summary>Show all {preview.labels.length} review classes</summary><p className="facility-caption">{preview.labels.join(', ')}</p></details>
    </>}
    <p className="facility-caption">This previews configuration only. Nothing is detected or started. Presence may combine different objects of one class; it does not establish ownership, abandonment, obstruction or intent.</p>
  </section>;
}
