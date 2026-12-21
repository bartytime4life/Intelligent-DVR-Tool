export const joints=['Shoulder','Elbow','Wrist','Hip','Knee','Ankle'];

// Never connect through occlusion. Use presentation time for speeds, not grid time.
export function limbTrack(motion,index,frames) {
  let covered=0, distance=0;
  const samples=motion.rows.map(({joints},i)=>{
    const point=joints[index], prior=motion.rows[i-1]?.joints[index];
    if (point) covered++;
    const dx=point && prior ? point[0]-prior[0] : null;
    const dy=point && prior ? point[1]-prior[1] : null;
    const step=dx===null?null:Math.hypot(dx,dy);
    distance+=step??0;
    const dt=frames?.[i]?.pts-frames?.[i-1]?.pts;
    return {point,step,speed:step!==null && Number.isFinite(dt) && dt>0 ? step/dt : null};
  });
  return {samples,covered,distance};
}

export function trail(samples,end) {
  const points=[];
  for(let i=end;i>=Math.max(0,end-11);i--) {
    if(!samples[i].point) break;
    points.unshift(samples[i].point);
  }
  return points;
}
