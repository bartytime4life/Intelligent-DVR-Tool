import BodyMeasurements from './BodyMeasurements.jsx';
import React, {useMemo, useState} from 'react';
import {summarizeMotion, compareMotion, motionReport, motionCsv} from './motion-summary.mjs';

const number = (n, suffix='') => n === null ? 'Unknown' : n.toFixed(1)+suffix;
const change = (n, scale=1) => n === null ? 'Unknown' : (n>0?'+':'')+(n*scale).toFixed(1);

export default function MotionReview({data,cursor,onCursor,index,onJoint}) {
  const [selection,setSelection] = useState({data,range:[0,data.samples.length-1],baseline:null});
  const [notice,setNotice] = useState('');
  // Measurements can be replaced without changing the recording fingerprint.
  if (selection.data !== data) {
    setSelection({data,range:[0,data.samples.length-1],baseline:null});
    setNotice('');
  }
  const {range,baseline} = selection;
  const summary = useMemo(()=>summarizeMotion(data, selection.data===data ? range : undefined),[data,selection]);
  const reference = useMemo(()=>baseline && selection.data===data ? summarizeMotion(data,baseline) : null,[data,selection]);
  const comparison = compareMotion(summary,reference);
  function setRange(next) { setSelection({...selection,range:next}); setNotice(''); }
  function download(format) {
    let url;
    try {
      const report = motionReport(data,range,baseline);
      const text = format==='json' ? JSON.stringify(report,null,2)+'\n' : motionCsv(report);
      url = URL.createObjectURL(new Blob([text],{type:format==='json'?'application/json':'text/csv;charset=utf-8'}));
      const a = document.createElement('a');
      a.href=url; a.download='kinescope-motion-report.'+format;
      document.body.append(a); a.click(); a.remove();
      setNotice('Download requested. Contains joint measurements; keep the file private.');
    } catch { setNotice('Could not prepare the report. Your measurements remain available.'); }
    finally { if (url) setTimeout(()=>URL.revokeObjectURL(url),1000); }
  }
  return <section className="ml-review" aria-label="Motion range comparison">
    <h4>Compare movement ranges</h4>
    <p>Scrub to a moment, mark the start and end, then keep that range as a reference. Select another range to compare.</p>
    <div className="ml-controls">
      <button type="button" onClick={()=>setRange([cursor,Math.max(cursor,range[1])])}>Start here</button>
      <button type="button" onClick={()=>setRange([Math.min(range[0],cursor),cursor])}>End here</button>
      <button type="button" onClick={()=>setRange([0,data.samples.length-1])}>Whole clip</button>
      <button type="button" onClick={()=>{setSelection({...selection,baseline:[...range]});setNotice('Reference range saved for this review.');}}>Keep reference</button>
      {baseline && <button type="button" onClick={()=>setSelection({...selection,baseline:null})}>Clear reference</button>}
    </div>
    <p><strong>Selected {summary.startSeconds.toFixed(3)}–{summary.endSeconds.toFixed(3)}s</strong> · {summary.sampleCount} samples · {summary.clock==='browser-presentation'?'checked frame times':'nominal sample times; speed unavailable'}
      {reference && <>. Reference {reference.startSeconds.toFixed(3)}–{reference.endSeconds.toFixed(3)}s · {reference.sampleCount} samples.</>}</p>
    <div className="ml-coverage" aria-label="Selected joint coverage timeline">
      {data.motion.rows.map((row,i)=><button type="button" key={i}
        className={(row.joints[index]?'visible':'missing')+(i>=range[0] && i<=range[1]?' selected':'')}
        aria-label={'Sample '+(i+1)+', '+data.samples[i].t.toFixed(2)+' seconds, '+(row.joints[index]?'joint visible':'joint missing')}
        aria-pressed={i===cursor} onClick={()=>onCursor(i)} />)}
    </div>
    <small>Joint coverage: mint = present, striped = missing. Outlined samples are in the selected range.</small>
    <div className="ml-table-wrap" tabIndex="0" role="region" aria-label="Joint measurement table">
      <table><caption>All joints · selected range{reference?' vs reference':''}</caption>
        <thead><tr><th scope="col">Joint</th><th scope="col">Visible</th><th scope="col">Runs</th><th scope="col">Path px</th><th scope="col">Mean px/s</th><th scope="col">Peak px/s</th>
          {reference && <><th scope="col">Coverage Δ pp</th><th scope="col">Mean Δ px/s</th></>}</tr></thead>
        <tbody>{summary.rows.map((row,j)=><tr key={j}>
          <th scope="row"><button type="button" aria-pressed={index===j} onClick={()=>onJoint(j)}>{row.name}</button></th>
          <td>{row.visible}/{summary.sampleCount}</td><td>{row.segments}</td><td>{number(row.pathPixels)}</td>
          <td>{number(row.meanSpeed)}</td><td>{number(row.peakSpeed)}</td>
          {reference && <><td>{change(comparison[j].coverageDelta,100)}</td><td>{change(comparison[j].meanSpeedDelta)}</td></>}
        </tr>)}</tbody>
      </table>
    </div>
    <p>Paths and speeds use adjacent visible samples only. Gaps are excluded, not filled. Mean speed uses only measured time. Differences are selected minus reference; a higher value is not an accuracy improvement. Camera movement and pose errors affect every reading.</p>
    <div className="ml-controls"><button type="button" onClick={()=>download('json')}>Export measurement JSON</button>
      <button type="button" onClick={()=>download('csv')}>Export measurement CSV</button></div>
    <small>Unsigned review report · HOLD · no footage or speech. Downloaded files are not removed by Clear metadata.</small>
    <p role="status">{notice}</p>
    <BodyMeasurements data={data} range={summary.range} baseline={reference?.range ?? null} />
  </section>;
}
