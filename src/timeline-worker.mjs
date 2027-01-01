import { buildContext } from './context-timeline.mjs';
import { joinParts } from './recording-parts.mjs';

// Joins parts and builds timelines away from the page, so a long recording never freezes it.
// The last run stays here, so changing an area or a setting does not send it again.
let held = null;
self.onmessage = ({ data }) => {
  const {id, kind} = data;
  try {
    if (kind === 'join') self.postMessage({id, value:joinParts(data.manifest, data.reviews)});
    else {
      if (data.run) held = {key:data.key, run:data.run};
      if (held?.key !== data.key) throw Error('The timeline was replaced while it was being built.');
      self.postMessage({id, value:buildContext(held.run, data.options)});
    }
  } catch (error) { self.postMessage({id, error:error.message}); }
};
