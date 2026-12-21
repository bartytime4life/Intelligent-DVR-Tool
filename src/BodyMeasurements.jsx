import React, {useState} from 'react';
import {summarizeBody,bodyReport} from './body-measurements.mjs';
const degrees=v=>v===null?'Unknown':v.toFixed(1)+'°';
export default function BodyMeasurements({data,range,baseline}) {
  const [enabledFor,setEnabledFor]=useState(null);
  const [notice,setNotice]=useState('');
  if (enabledFor && enabledFor!==data) { setEnabledFor(null); setNotice(''); }
  const enabled=enabledFor===data;
  function exportReport() {
    let url;
    try {
      url=URL.createObjectURL(new Blob([JSON.stringify(bodyReport(data,range,baseline),null,2)+'\n'],{type:'application/json'}));
      const a=document.createElement('a');a.href=url;a.download='kinescope-body-measurements.json';
      document.body.append(a);a.click();a.remove();setNotice('Download requested. Keep body measurements private.');
    } catch { setNotice('Could not prepare the report. Try again.'); }
    finally {if(url)setTimeout(()=>URL.revokeObjectURL(url),1000);}
  }
  const summary=enabled?summarizeBody(data,range):null;
  const reference=enabled && baseline?summarizeBody(data,baseline):null;
  return <section className="ml-review" aria-label="Body measurements">
    <h4>Body measurements · image-plane angles</h4>
    <p>For an authorized, consenting subject. Uses this clip’s existing pose points locally; no enrollment or automatic decisions.</p>
    <button type="button" aria-pressed={enabled} onClick={()=>{setEnabledFor(enabled?null:data);setNotice('');}}>{enabled?'Hide body measurements':'Show body measurements'}</button>
    {enabled && <>
      <p>Uses the selected range above. Angles describe the projected image, not clinical joint motion. Camera viewpoint and pose errors affect every value.</p>
      <div className="ml-table-wrap" tabIndex="0" role="region" aria-label="Body angle table">
        <table><caption>Observed angles · degrees · {summary.sampleCount} selected samples</caption>
          <thead><tr><th scope="col">Joint</th><th scope="col">Usable</th><th scope="col">Min</th><th scope="col">Max</th><th scope="col">Mean</th><th scope="col">Observed span</th>{reference && <th scope="col">Reference mean</th>}</tr></thead>
          <tbody>{summary.angles.map((r,i)=><tr key={r.name}><th scope="row">{r.name}</th><td>{r.usable}/{summary.sampleCount}</td><td>{degrees(r.minimum)}</td><td>{degrees(r.maximum)}</td><td>{degrees(r.mean)}</td><td>{degrees(r.excursion)}</td>{reference && <td>{degrees(reference.angles[i].mean)}</td>}</tr>)}</tbody>
        </table>
      </div>
      <p>Left/right difference uses only samples with both sides visible. It is not a health or symmetry score.</p>
      <ul>{summary.paired.map(r=><li key={r.name}>{r.name}: mean absolute difference {degrees(r.mean)} · {r.usable}/{summary.sampleCount} paired samples</li>)}</ul>
      <small>Segments shorter than 5 source pixels are withheld. Means weight usable samples equally. Extrema can span missing intervals; no gaps are filled. At least two usable samples are needed for an observed span.</small>
      <div className="ml-controls"><button type="button" onClick={exportReport}>Export body measurement JSON</button></div>
      <p role="status">{notice}</p>
      <small>Unsigned report · HOLD. Hiding clears the panel; downloaded files must be deleted separately.</small>
    </>}
  </section>;
}
