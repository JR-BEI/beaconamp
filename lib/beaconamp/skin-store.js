// The imported .wsz itself, for Classic mode: its bitmaps are too big for localStorage, so the
// file's bytes live in IndexedDB under one key and are re-read on load. Only one skin is kept; a
// new import replaces it. Browser only; every call fails soft (null / false).
const DB = 'beaconamp';
const STORE = 'skins';
const KEY = 'current';

function open() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('No IndexedDB')); return; }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function run(mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(req?.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  }));
}

// { name, bytes: Uint8Array, vis: [[r,g,b]…] | null }
export async function saveSkin(rec) {
  try { await run('readwrite', (st) => st.put({ name: rec.name, bytes: rec.bytes, vis: rec.vis || null }, KEY)); return true; } catch { return false; }
}
export async function loadSkin() {
  try { return (await run('readonly', (st) => st.get(KEY))) || null; } catch { return null; }
}
export async function clearSkin() {
  try { await run('readwrite', (st) => st.delete(KEY)); return true; } catch { return false; }
}
