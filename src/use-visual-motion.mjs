import {useEffect,useState} from 'react';
import {visualMotion} from './visual-motion.mjs';

export function useVisualMotion(hidden) {
  const [paused,setPaused]=useState(false);
  const [reduced,setReduced]=useState(()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(()=>{
    const query=window.matchMedia('(prefers-reduced-motion: reduce)');
    const update=()=>setReduced(query.matches);
    query.addEventListener('change',update);update();
    return ()=>query.removeEventListener('change',update);
  },[]);
  return {motion:visualMotion({paused,reduced,hidden}),paused,reduced,toggle:()=>setPaused(value=>!value)};
}
