// The original files of syllabi stay on the device that opened them. LifeOS stores only their text; where the browser gives no storage, nothing is kept.
const run = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> => {
  try {
    const db = await new Promise<IDBDatabase>((ok, no) => {
      const r = indexedDB.open('lifeos-files', 1)
      r.onupgradeneeded = () => r.result.createObjectStore('files')
      r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => no(r.error)
    })
    try { return await new Promise<T>((ok, no) => { const tx = db.transaction('files', mode), r = f(tx.objectStore('files')); tx.oncomplete = () => ok(r.result); tx.onabort = tx.onerror = () => no(tx.error) }) } finally { db.close() }
  } catch { return null }
}
/** Kept under the fingerprint of its content. */
export const keepFile = (hash: string, file: Blob) => run('readwrite', s => s.put(file, hash))
export const keptFile = (hash: string) => run<Blob | undefined>('readonly', s => s.get(hash))
export const dropFile = (hash: string) => run('readwrite', s => s.delete(hash))
export const dropFiles = () => run('readwrite', s => s.clear())
