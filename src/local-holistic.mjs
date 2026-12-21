import { checkFrame, presented, inspector, quality } from './frame-quality.mjs';
import { measure, sampleCount, finishMeasurements } from './measurements.mjs';
import { target } from './angle-review.mjs';
import { onLocalDvr } from './ollama.mjs';
import asset0 from '@mediapipe/holistic/holistic.js?url&no-inline';
import asset1 from '@mediapipe/holistic/holistic.binarypb?url&no-inline';
import asset2 from '@mediapipe/holistic/pose_landmark_full.tflite?url&no-inline';
import asset3 from '@mediapipe/holistic/holistic_solution_packed_assets_loader.js?url&no-inline';
import asset4 from '@mediapipe/holistic/holistic_solution_packed_assets.data?url&no-inline';
import asset5 from '@mediapipe/holistic/holistic_solution_simd_wasm_bin.js?url&no-inline';
import asset6 from '@mediapipe/holistic/holistic_solution_simd_wasm_bin.wasm?url&no-inline';
import asset7 from '@mediapipe/holistic/holistic_solution_wasm_bin.js?url&no-inline';
import asset8 from '@mediapipe/holistic/holistic_solution_wasm_bin.wasm?url&no-inline';

const files = {
  'holistic.js':asset0, 'holistic.binarypb':asset1, 'pose_landmark_full.tflite':asset2,
  'holistic_solution_packed_assets_loader.js':asset3, 'holistic_solution_packed_assets.data':asset4,
  'holistic_solution_simd_wasm_bin.js':asset5, 'holistic_solution_simd_wasm_bin.wasm':asset6,
  'holistic_solution_wasm_bin.js':asset7, 'holistic_solution_wasm_bin.wasm':asset8
};
function locateFile(name) {
  if (!Object.hasOwn(files,name)) throw new Error('Unexpected model asset.');
  const url = new URL(files[name],location.href);
  if (url.origin !== location.origin) throw new Error('Expected local model assets.');
  return url.href;
}

function bounded(signal, start) {
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const abort = ()=>finish(reject,signal.reason);
    const timer = setTimeout(()=>finish(reject,new Error('Local measurement timed out.')),45000);
    function finish(callback,value) {
      clearTimeout(timer);
      signal.removeEventListener('abort',abort);
      callback(value);
    }
    signal.addEventListener('abort',abort,{once:true});
    Promise.resolve().then(()=>{signal.throwIfAborted();return start();})
      .then(value=>finish(resolve,value),error=>finish(reject,error));
  });
}
function waitFor(signal,node,event,start) {
  return bounded(signal,()=>new Promise((resolve,reject)=>{
    node.addEventListener(event,resolve,{once:true});
    node.onerror = ()=>reject(new Error('Cannot load local video or model.'));
    start();
  }));
}

// Isolate the classic MediaPipe scripts and their WebGL state per job.
// Revoking the source URL remains the responsibility of the review player.
export async function analyze({url,hash,duration,signal,progress}) {
  const count = sampleCount(duration);
  if (!onLocalDvr() || !count || !/^([a-f0-9]{64})$/.test(hash) ||
      !url?.startsWith('blob:'+location.origin+'/')) throw new Error('Choose a matched local clip up to 12 seconds.');
  signal.throwIfAborted();
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.title = 'Local movement processor';
  document.body.append(frame);
  const doc = frame.contentDocument;
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  try {
    const [first] = await Promise.all([
      presented(video,signal,()=>{}),
      waitFor(signal,video,'loadeddata',()=>{video.src=url;})
    ]);
    const {videoWidth:width, videoHeight:height} = video;
    if (video.duration !== duration || Math.min(width,height)<64 || Math.max(width,height)>4096)
      throw new Error('Use the original video with dimensions between 64 and 4096 pixels.');
    const script = doc.createElement('script');
    script.src = locateFile('holistic.js');
    await waitFor(signal,script,'load',()=>doc.head.append(script));
    const model = new frame.contentWindow.Holistic({locateFile});
    model.setOptions({staticImageMode:true, modelComplexity:1, smoothLandmarks:false, minDetectionConfidence:.55});
    let output;
    model.onResults(result=>{output=result;});
    // Keep the MediaPipe image in its own realm so it recognizes the canvas dimensions.
    const image=doc.createElement("canvas");
    image.width=width;
    image.height=height;
    const context=image.getContext("2d");
    const inspect=inspector(width,height);
    const rows = [], frames=[];
    let previous=-Infinity;
    for (let i=0;i<count;i++) {
      const t=i/12;
      if (target(t,duration,0,video.seekable)===null) throw new Error('This recording has a gap. Choose a continuous clip.');
      // Presentation and seek completion may arrive in either order.
      const pts=i ? (await Promise.all([
        presented(video,signal,()=>{}),
        waitFor(signal,video,'seeked',()=>{video.currentTime=t;})
      ]))[0] : first;
      previous=checkFrame(pts,t,previous);
      context.drawImage(video,0,0);
      frames.push({pts,...inspect(image)});
      if (video.readyState<2 || Math.abs(video.currentTime-t)>.01) throw new Error('Frame unavailable.');
      output = null;
      await bounded(signal,()=>model.send({image}));
      if (!output) throw new Error('No model output.');
      rows.push(measure(output,width,height,i));
      progress(i+1,count);
    }
    signal.throwIfAborted();
    const data=finishMeasurements({hash,duration,width,height,rows});
    data.generated.frames=frames;
    data.generated.quality=quality(frames);
    return data;
  } finally {
    video.onerror = null;
    video.removeAttribute('src');
    video.load();
    frame.remove();
  }
}
