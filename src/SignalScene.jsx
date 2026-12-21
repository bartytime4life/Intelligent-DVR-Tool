import React, {useId} from 'react';

// Decorative signal artwork. It never represents live sources or measurements.
export default function SignalScene() {
  const id=useId().replaceAll(':','');
  return <div className="signal-scene" aria-hidden="true">
    <svg viewBox="0 0 480 260" focusable="false">
      <defs>
        <linearGradient id={id+'line'} x1="0" y1="1" x2="1" y2="0"><stop stopColor="#4ee6bd"/><stop offset=".5" stopColor="#64c9f5"/><stop offset="1" stopColor="#ae9dff"/></linearGradient>
        <radialGradient id={id+'halo'}><stop stopColor="#35d9c5" stopOpacity=".18"/><stop offset="1" stopColor="#35d9c5" stopOpacity="0"/></radialGradient>
      </defs>
      <ellipse cx="250" cy="135" rx="210" ry="125" fill={'url(#'+id+'halo)'}/>
      <g className="signal-grid" fill="none" stroke="#80b9c7" strokeOpacity=".15">
        {[30,70,110,150,190,230].map(y=><path key={y} d={'M20 '+y+'H460'}/>)}
        {[40,100,160,220,280,340,400,460].map(x=><path key={x} d={'M'+x+' 15V245'}/>)}
      </g>
      <g transform="translate(252 130)" fill="none">
        <g className="signal-orbit orbit-one"><ellipse rx="114" ry="77" stroke="#4ee6bd" strokeOpacity=".45" strokeDasharray="2 9"/><circle cx="114" r="4" fill="#77f6d8"/></g>
        <g className="signal-orbit orbit-two"><ellipse rx="148" ry="104" stroke="#8ea4ff" strokeOpacity=".3"/><circle cx="-148" r="3" fill="#b5a5ff"/></g>
        <path className="signal-trace" d="M-190 32H-140L-108 0H-80L-55-38H-22L0 0H22L45 42H78L102 7H139L160-20H195" stroke={'url(#'+id+'line)'} strokeWidth="2" strokeLinejoin="round"/>
        <g className="signal-core"><rect x="-31" y="-31" width="62" height="62" rx="18" fill="#092631" stroke="#70e6d6"/><rect x="-17" y="-12" width="34" height="24" rx="5" fill="none" stroke="#a6fff0" strokeWidth="2"/><circle r="6" stroke="#a6fff0" strokeWidth="2"/><path d="M-10 19H10" stroke="#a6fff0" strokeWidth="2"/></g>
      </g>
      <g className="signal-node" transform="translate(54 47)"><rect width="74" height="38" rx="8" fill="#102b38" stroke="#365e6d"/><path d="M12 23V14H26V23ZM17 12V8H23V12" fill="none" stroke="#88e6d7"/><text x="36" y="23" fill="#bfd8e1" fontSize="9">SOURCE</text></g>
      <g className="signal-node node-two" transform="translate(334 180)"><rect width="100" height="38" rx="8" fill="#152b3b" stroke="#565073"/><path d="M12 19L17 24L27 13" fill="none" stroke="#c0acff"/><text x="37" y="23" fill="#d6cdec" fontSize="9">REVIEW</text></g>
      <text x="28" y="248" fill="#779da9" fontSize="8" letterSpacing="2">SIGNAL ART · NOT LIVE DATA</text>
    </svg>
  </div>;
}
