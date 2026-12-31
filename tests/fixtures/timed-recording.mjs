// Six generated VP8 frames, no camera or audio. Blue through frame four,
// orange at frame five. FFprobe PTS: 0, .1, .2, .3, .5, .7 seconds.
// ffmpeg -f lavfi -i color=blue:s=320x240:r=10:d=0.6 -vf "drawbox=color=orange:t=fill:enable='eq(n,5)',setpts='if(lt(N,3),N,2*N-3)'" -fps_mode passthrough -c:v libvpx -threads 1 -bitexact -g 5 -f webm generated.webm
export const timedVideo = Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAOUEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggEMTbuMU6uEHFO7a1OsggNr7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZmV0GETGF2ZkSJiECF4AAAAAAAFlSua8GuAQAAAAAAADjXgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCGhVZfVlA4g4EB4JGwggFAuoHwmoECVbCEVbmBARJUw2fQc3PNY8CLY8WIAAAAAAAAAAFnyJhFo4dFTkNPREVSRIeLTGF2YyBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAwLjcwMDAwMDAwMAAfQ7Z1QgTngQCjQL2BAACA0BIAnQEqQAHwAABHCIWFiIWEiAICAnWqA/gCBoaE9waBZJ9r25snOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHsnOHr0AP7/TRL//FhX8WFfxYV/8WFf/PzO7cX85gCjnoEAZADRAgAFEKwAGAAYWC/0AAiABDNfrXJPnHMAAKOegQDIANECAAUQrAAYABhYL/QACIAEM1+tck+ccwAAo56BASwA0QIABRCsABgAGFgv9AAIgAQzX61yT5xzAACjnoEB9ADRAgAFEKwAGAAYWC/0AAiABDNfrXJPnHMAAKNAvoECvIAQEwCdASpAAfAAAEcIhYWIhYSIAgICdaoD+AP6Aga2pPcGgWSfa9ubJzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh69AD+++j//+n32YM45/9Pwf/rYDZAFN/1oAAcU7trpLuPs4EAt4r3gQHxggFh8IEDu5GzggK8t4v3gQHxggFh8IIBQw==', 'base64');

// Legacy rule times remain 0 and .5. The verified sample clock is independent.
export function withSourceTimes(bundle, second = .7, duration = .8) {
  const {receipt, trace} = bundle;
  receipt.media_coverage = trace.media_coverage = {
    schema:'intelligent-dvr.media-coverage.v1', source_sha256:receipt.source_sha256,
    status:'inventory-matched', termination:'source-end', analysis_frames:6,
    validated_frames:6, declared_frames:6, declared_duration_seconds:null,
    decoded_duration_seconds:duration, duration_tolerance_seconds:null,
    anchor:'frames', validator_version:'test',
  };
  trace.source_timing = 'pyav-relative-pts-v1';
  trace.frames[0].source_seconds = 0;
  trace.frames[1].source_seconds = second;
  return bundle;
}
