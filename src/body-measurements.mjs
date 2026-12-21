import {motionReport, summarizeMotion} from './motion-summary.mjs';

const definitions = [
  ['Left elbow', [0,2,4]], ['Right elbow', [1,3,5]],
  ['Left knee', [6,8,10]], ['Right knee', [7,9,11]]
];
// Five source pixels is a numerical/visibility guard, not a clinical threshold.
export function imageAngle(a,b,c) {
  if (![a,b,c].every(p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite))) return null;
  const u=[a[0]-b[0],a[1]-b[1]],v=[c[0]-b[0],c[1]-b[1]];
  if (Math.hypot(...u)<5 || Math.hypot(...v)<5) return null;
  return Math.atan2(Math.abs(u[0]*v[1]-u[1]*v[0]),u[0]*v[0]+u[1]*v[1])*180/Math.PI;
}
function stats(values,count) {
  const usable=values.filter(x=>x!==null);
  const minimum=usable.length?Math.min(...usable):null;
  const maximum=usable.length?Math.max(...usable):null;
  return {usable:usable.length,missing:count-usable.length,coverage:usable.length/count,
    minimum,maximum,mean:usable.length?usable.reduce((a,b)=>a+b,0)/usable.length:null,
    excursion:usable.length>=2?maximum-minimum:null};
}
export function summarizeBody(data,range=[0,data.samples.length-1]) {
  // Reuse the existing validated-data range boundary and time-label policy.
  const timing=summarizeMotion(data,range);
  const rows=data.motion.rows.slice(range[0],range[1]+1);
  const angles=definitions.map(([,indices])=>rows.map(r=>imageAngle(...indices.map(i=>r.joints[i]))));
  return {range:[...range],sampleCount:rows.length,startSeconds:timing.startSeconds,
    endSeconds:timing.endSeconds,clock:timing.clock,
    angles:definitions.map(([name],i)=>({name,...stats(angles[i],rows.length)})),
    paired:['Elbows','Knees'].map((name,i)=>({name,...stats(angles[i*2].map((v,j)=>
      v===null || angles[i*2+1][j]===null?null:Math.abs(v-angles[i*2+1][j])),rows.length)}))};
}
export function bodyReport(data,range,baseline=null) {
  return {schema:'kinescope.body-measurements.v1',acceptance:'HOLD',reviewRequired:true,
    source:motionReport(data,range).source,
    method:{coordinates:'source-image pixels',minimumSegmentPixels:5,angleUnits:'degrees',
      mean:'unweighted usable sample mean',paired:'same-sample absolute left-right angle difference'},
    limitations:'Two-dimensional projected geometry, not clinical range of motion, health, emotion or identity. Perspective and pose error affect measurements. Extrema may span gaps; no interpolation. Coverage is not accuracy.',
    current:summarizeBody(data,range),baseline:baseline?summarizeBody(data,baseline):null};
}
