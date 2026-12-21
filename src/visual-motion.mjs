export function visualMotion({paused=false,reduced=false,hidden=false}={}) {
  return paused || reduced || hidden ? 'quiet' : 'full';
}
