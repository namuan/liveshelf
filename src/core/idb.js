// ---------------------------------------------------------------------------
// IndexedDB persistence layer.
//
// Two stores:
//   - `events`: the append-only event log (the source of truth). Key is an
//     auto-increment integer = the local `seq`. Events are never deleted here.
//   - `kv`: small key/value store for the materialized SQLite snapshot and
//     sync cursors.
// ---------------------------------------------------------------------------

const DB_NAME = 'liveshelf'
const DB_VERSION = 1

let dbPromise = null

function open() {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('events')) {
        db.createObjectStore('events', { keyPath: 'seq', autoIncrement: true })
      }
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv', { keyPath: 'key' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbPromise
}

/** Resolve a single IDBRequest to its result. */
function requestResult(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/** Run fn against an object store inside one transaction, resolving its value. */
export function withTx(storeName, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode)
    const store = tx.objectStore(storeName)
    let out
    tx.oncomplete = () => resolve(out)
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
    Promise.resolve(fn(store, tx)).then((v) => { out = v }).catch(reject)
  }))
}

// --- event log -------------------------------------------------------------

/** Append events to the log. Returns them with their local `seq` assigned. */
export async function appendEvents(events) {
  return withTx('events', 'readwrite', async (store) => {
    for (const ev of events) {
      // `seq` is a *local* ordering artifact (auto-increment key). Events
      // pulled from other devices arrive with their origin device's seq,
      // which would collide here — always regenerate it.
      const clean = { ...ev }
      delete clean.seq
      clean.serverSeq = ev.serverSeq ?? null
      const seq = await requestResult(store.add(clean))
      clean.seq = seq
    }
    return events
  })
}

export async function getEventsAfter(seq = 0) {
  return withTx('events', 'readonly', async (store) => {
    return requestResult(store.getAll(IDBKeyRange.lowerBound(seq + 1)))
  })
}

export async function getAllEvents() {
  return withTx('events', 'readonly', (store) => requestResult(store.getAll()))
}

export async function getLastSeq() {
  return withTx('events', 'readonly', async (store) => {
    const cursor = await requestResult(store.openCursor(null, 'prev'))
    return cursor?.value?.seq ?? 0
  })
}

export async function clearEventLog() {
  return withTx('events', 'readwrite', (store) => requestResult(store.clear()))
}

// --- kv ---------------------------------------------------------------------

export async function kvGet(key) {
  return withTx('kv', 'readonly', async (store) => {
    const row = await requestResult(store.get(key))
    return row?.value ?? null
  })
}

export async function kvSet(key, value) {
  return withTx('kv', 'readwrite', (store) => requestResult(store.put({ key, value })))
}

export async function kvDelete(key) {
  return withTx('kv', 'readwrite', (store) => requestResult(store.delete(key)))
}

export async function clearAll() {
  const db = await open()
  const tx = db.transaction(['events', 'kv'], 'readwrite')
  tx.objectStore('events').clear()
  tx.objectStore('kv').clear()
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve
    tx.onerror = () => reject(tx.error)
  })
}
