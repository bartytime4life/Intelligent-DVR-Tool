import { bridgeGuid } from './backup-library.mjs';

const maxBytes = 1024 * 1024;
const exact = (row, keys) => row && typeof row === 'object' && !Array.isArray(row)
  && Object.keys(row).length === keys.length && keys.every(key => Object.hasOwn(row, key));
const label = value => typeof value === 'string' && value.trim() && value.length <= 80
  && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]|:\/\//u.test(value);

export async function readInventory(file) {
  if (!Number.isSafeInteger(file?.size) || file.size < 1 || file.size > maxBytes)
    throw Error('Choose a nonempty inventory up to 1 MiB.');
  let raw, data;
  try {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength !== file.size) throw Error();
    raw = new TextDecoder('utf-8', {fatal:true}).decode(bytes);
    data = JSON.parse(raw);
  } catch {
    throw Error('Cannot read this inventory. Choose a UTF-8 JSON file.');
  }
  if (!exact(data, ['site','count','array']) || !label(data.site) || !Array.isArray(data.array))
    throw Error('Use the inventory template with site, count and array only.');
  if (!data.count || data.count !== data.array.length || data.count > 1000)
    throw Error('Check the declared count. Include 1–1,000 cameras in one complete list.');
  // JSON.parse keeps the last duplicate key. Count members in the original
  // tokens as well, including escaped keys but excluding colons inside strings.
  const tokens = raw.match(/"(?:[^"\\]|\\.)*"|:/g);
  if (tokens.filter(token => token === ':').length !== 3 + 3 * data.count)
    throw Error('Each camera needs exactly one id, displayName and enabled field.');
  const ids = new Set(), names = new Map();
  const cameras = data.array.map((row, i) => {
    if (!exact(row, ['id','displayName','enabled']) || !label(row.displayName) || typeof row.enabled !== 'boolean')
      throw Error(`Check camera ${i+1}. Use only id, displayName and a true or false enabled flag.`);
    let id;
    try { id = bridgeGuid(row.id, 'camera'); }
    catch { throw Error(`Check the GUID for camera ${i+1}.`); }
    if (ids.has(id)) throw Error(`Camera ${i+1} repeats an earlier GUID. Check the inventory.`);
    ids.add(id);
    const name = row.displayName.trim(), key = name.toLowerCase();
    names.set(key, (names.get(key) || 0) + 1);
    return {id, name, enabled:row.enabled};
  });
  return {site:data.site.trim(), cameras:cameras.map(camera => ({
    ...camera, duplicate:names.get(camera.name.toLowerCase()) > 1
  }))};
}
