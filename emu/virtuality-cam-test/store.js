const name = 'virtuality-private-media-v1';
async function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function savedMedia() {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('files'), store = tx.objectStore('files');
      const disk = store.get('disk'), rom = store.get('rom');
      tx.oncomplete = () => resolve({disk: disk.result, rom: rom.result});
      tx.onerror = tx.onabort = () => reject(tx.error||new DOMException('Browser storage was aborted.','AbortError'));
    });
  } finally { db.close(); }
}
export async function saveMedia(disk, rom) {
  const db = await database();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('files','readwrite'), store = tx.objectStore('files');
      store.put(disk,'disk'); store.put(rom,'rom');
      tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error||new DOMException('Browser storage was aborted.','AbortError'));
    });
  } finally { db.close(); }
}
export async function forgetMedia() {
  return new Promise((resolve, reject) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = resolve; r.onerror = () => reject(r.error); });
}
