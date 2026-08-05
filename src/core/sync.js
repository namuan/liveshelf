// ---------------------------------------------------------------------------
// Sync client — a deliberately Git-like push/pull of the event log.
//
//   push():  send unsynced local events to the server, which assigns each a
//            global `serverSeq`. Local bookkeeping only — the domain state is
//            never rewritten, we just record the server-assigned ordering.
//   pull():  fetch events created on *other* devices, append them to the
//            local log, and let the materializer fold them in.
//
// The offline flag simulates poor connectivity — edits keep working locally
// and the pending events simply wait to be pushed, exactly like commits
// sitting in a git branch ahead of origin.
// ---------------------------------------------------------------------------

import * as idb from './idb.js'

const LOG_ID = 'main'
const CURSOR_KEY = 'sync.cursor'

const INITIAL_STATE = Object.freeze({
  offline: false,       // user toggled "airplane mode"
  pushing: false,
  pulling: false,
  lastPushAt: null,
  lastPullAt: null,
  error: null,
})

let state = INITIAL_STATE
const subscribers = new Set()

/** Return the immutable snapshot consumed by React's useSyncExternalStore. */
export function getState() {
  return state
}

/** Subscribe to sync-state changes. Returns an unsubscribe function. */
export function subscribe(listener) {
  subscribers.add(listener)
  return () => subscribers.delete(listener)
}

function setState(patch) {
  const next = { ...state, ...patch }
  if (Object.keys(next).every((key) => next[key] === state[key])) return

  state = Object.freeze(next)
  for (const listener of subscribers) listener()
}

export function setOffline(v) {
  setState({ offline: Boolean(v), error: null })
}

async function getCursor() {
  return (await idb.kvGet(CURSOR_KEY)) ?? { lastPushedLocalSeq: 0, lastPulledServerSeq: 0 }
}

async function setCursor(c) {
  await idb.kvSet(CURSOR_KEY, c)
}

function simulateNetwork() {
  // A small artificial delay makes the sync state machine visible in the UI.
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      if (state.offline) reject(new Error('Offline: sync requests are blocked. Edits still work locally.'))
      else resolve()
    }, 350)
  })
}

/** Push local events that haven't been assigned a server sequence yet. */
export async function push(store) {
  if (state.pushing) return
  setState({ pushing: true, error: null })
  try {
    await simulateNetwork()
    const events = await idb.getAllEvents()
    const unsynced = events.filter((e) => !e.serverSeq)

    const res = await fetch(`/api/sync/${LOG_ID}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ events: unsynced }),
    })
    if (!res.ok) throw new Error(`Push failed (HTTP ${res.status})`)
    const { assigned } = await res.json()

    if (assigned.length > 0) {
      // Stamp each pushed event with its server-assigned seq. This is
      // bookkeeping on the log records, not a change to domain state.
      const byId = new Map(assigned.map((a) => [a.id, a.serverSeq]))
      const updated = events
        .filter((e) => byId.has(e.id))
        .map((e) => ({ ...e, serverSeq: byId.get(e.id) }))
      await idb.withTx('events', 'readwrite', (store2) => {
        for (const ev of updated) store2.put(ev)
      })
    }

    const cursor = await getCursor()
    cursor.lastPushAt = Date.now()
    cursor.lastPushedLocalSeq = await idb.getLastSeq()
    await setCursor(cursor)
    setState({ lastPushAt: cursor.lastPushAt, pushing: false })
    if (assigned.length > 0) store.notifyAll() // refresh "unsynced" counts in the UI
    return { pushed: assigned.length }
  } catch (err) {
    setState({ error: err.message, pushing: false })
    throw err
  }
}

/** Pull events created on other devices since our last pull. */
export async function pull(store) {
  if (state.pulling) return
  setState({ pulling: true, error: null })
  try {
    await simulateNetwork()
    const cursor = await getCursor()
    const deviceId = localStorage.getItem('liveshelf.deviceId')

    const url = `/api/sync/${LOG_ID}/events?since=${cursor.lastPulledServerSeq}&deviceId=${encodeURIComponent(deviceId)}`
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Pull failed (HTTP ${res.status})`)
    const { events, serverSeq } = await res.json()

    if (events.length > 0) {
      // New remote events flow through the exact same pipeline as local ones:
      // append to the log, fold into SQLite, notify the reactive queries.
      await store.commit(events)
    }

    const newCursor = await getCursor()
    newCursor.lastPulledServerSeq = serverSeq
    newCursor.lastPullAt = Date.now()
    await setCursor(newCursor)
    setState({ lastPullAt: newCursor.lastPullAt, pulling: false })
    return { pulled: events.length, serverSeq }
  } catch (err) {
    setState({ error: err.message, pulling: false })
    throw err
  }
}

/** Fetch server-side facts for the sync panel. */
export async function fetchServerStatus() {
  if (state.offline) return null
  const res = await fetch(`/api/sync/${LOG_ID}/status`)
  if (!res.ok) return null
  return res.json()
}
