// A browser presentation timestamp is evidence of a decoded frame, not a wall clock.
export function checkFrame(pts, requested, previous) {
  if (!Number.isFinite(pts) || pts < 0 || pts <= previous || Math.abs(pts-requested) > 1/12)
    throw new Error('Frame timing unavailable, repeated or outside one sample. Try a higher frame rate clip.');
  return pts;
}

export function presented(video, signal, start) {
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    if (!video.requestVideoFrameCallback)
      return reject(new Error('Frame timing requires a browser with video frame callbacks.'));
    const abort = ()=>finish(reject,signal.reason);
    const timeout = setTimeout(()=>finish(reject,new Error('Frame timing unavailable. Keep this tab visible and retry.')),4000);
    const id = video.requestVideoFrameCallback((_,meta)=>finish(resolve,meta.mediaTime));
    function finish(callback,value) {
      clearTimeout(timeout);
      video.cancelVideoFrameCallback(id);
      signal.removeEventListener('abort',abort);
      callback(value);
    }
    signal.addEventListener('abort',abort,{once:true});
    try { start(); } catch (error) { finish(reject,error); }
  });
}

// Integer block matching on a bounded luminance grid. Reject ambiguous patches.
export function flow(a,b,w,h) {
  const vectors=[];
  for (let y=9;y<h-8;y+=12) for (let x=9;x<w-8;x+=12) {
    let best=Infinity, second=Infinity, dx=0, dy=0;
    for (let v=-4;v<=4;v++) for (let u=-4;u<=4;u++) {
      let cost=0;
      for (let j=-3;j<=3;j++) {
        const k=(y+j)*w+x;
        for (let i=k-3;i<=k+3;i++) cost+=Math.abs(a[i]-b[i+v*w+u]);
      }
      if (cost<best) {second=best;best=cost;dx=u;dy=v;}
      else if (cost<second) second=cost;
    }
    if (best<49*18 && second-best>49*2) vectors.push({x,y,dx,dy});
  }
  const border=vectors.filter(({x,y})=>x<w*.25 || x>w*.75 || y<h*.25 || y>h*.75);
  const still=border.filter(({dx,dy})=>!dx&&!dy).length;
  const stability=border.length<6?'unknown':still>=border.length*.8?'quiet':'movement';
  return {vectors,stability};
}

export function inspector(width,height) {
  const canvas=document.createElement('canvas');
  const scale=160/Math.max(width,height);
  const w=canvas.width=Math.max(1,Math.round(width*scale));
  const h=canvas.height=Math.max(1,Math.round(height*scale));
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  let previous;
  return video=>{
    ctx.drawImage(video,0,0,w,h);
    const rgba=ctx.getImageData(0,0,w,h).data;
    const gray=new Uint8Array(w*h);
    let exposed=0,detail=0;
    for(let i=0;i<gray.length;i++) {
      const j=i*4;
      gray[i]=(rgba[j]+2*rgba[j+1]+rgba[j+2])/4;
      if(gray[i]>15 && gray[i]<240) exposed++;
      if(i%w) detail+=Math.abs(gray[i]-gray[i-1]);
    }
    const result=previous?flow(previous,gray,w,h):{vectors:[],stability:'unknown'};
    previous=gray;
    return {...result,w,h,exposure:exposed/gray.length,detail:detail/gray.length};
  };
}

export function quality(rows) {
  const pairs=rows.slice(1);
  const moving=pairs.filter(r=>r.stability==='movement').length;
  const quiet=pairs.filter(r=>r.stability==='quiet').length;
  const score=Math.round(100*rows.filter(r=>r.exposure>=.6 && r.detail>=3).length/rows.length);
  return {score,moving,quiet,unknown:pairs.length-moving-quiet};
}
