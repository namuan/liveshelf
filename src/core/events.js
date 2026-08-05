// ---------------------------------------------------------------------------
// Events — the source of truth.
//
// The entire application state is derived from this append-only stream of
// events. Nothing is ever mutated or deleted: you can only append. This is
// client-side event sourcing, the LiveStore/Overtone idea from the transcript.
//
// Event shape:
//   {
//     id:        string  (globally unique, generated on the creating device)
//     deviceId:  string  (which device created it)
//     ts:        number  (client clock, ms since epoch — used for LWW conflicts)
//     seq:       number  (monotonic local order, assigned by IndexedDB)
//     serverSeq: number  (monotonic global order, assigned by the sync server on push)
//     type:      string  (one of EVENT_TYPES)
//     payload:   object
//   }
// ---------------------------------------------------------------------------

export const EVENT_TYPES = {
  CATALOG_IMPORT: 'catalog.import',     // external catalog data arrived
  CATALOG_TOMBSTONE: 'catalog.tombstone', // external source removed a track
  FIELD_DEFINE: 'field.define',         // user created a custom field (meta-schema)
  FIELD_REMOVE: 'field.remove',         // user deleted a custom field
  FIELD_SET: 'field.set',               // user set a field value on a track (LWW)
  TAG_ADD: 'tag.add',                   // user added a tag to a track (set semantics)
  TAG_REMOVE: 'tag.remove',             // user removed a tag from a track
  NOTE_SET: 'note.set',                 // user wrote/edited the note on a track (LWW)
}

export const deviceIdKey = 'liveshelf.deviceId'

export function getDeviceId() {
  let id = localStorage.getItem(deviceIdKey)
  if (!id) {
    id = (globalThis.crypto?.randomUUID?.() ?? `dev-${Math.random().toString(36).slice(2)}`)
    localStorage.setItem(deviceIdKey, id)
  }
  return id
}

export function newDeviceId() {
  const id = globalThis.crypto?.randomUUID?.() ?? `dev-${Math.random().toString(36).slice(2)}`
  localStorage.setItem(deviceIdKey, id)
  return id
}

export function makeEvent(type, payload) {
  return {
    id: globalThis.crypto?.randomUUID?.() ?? `evt-${Math.random().toString(36).slice(2)}`,
    deviceId: getDeviceId(),
    ts: Date.now(),
    type,
    payload,
  }
}

// Event factories used by the UI
export const catalogImport = (tracks) => makeEvent(EVENT_TYPES.CATALOG_IMPORT, { tracks })
export const catalogTombstone = (trackId, source) => makeEvent(EVENT_TYPES.CATALOG_TOMBSTONE, { trackId, source })
export const fieldDefine = (id, name, type) => makeEvent(EVENT_TYPES.FIELD_DEFINE, { id, name, type })
export const fieldRemove = (id) => makeEvent(EVENT_TYPES.FIELD_REMOVE, { id })
export const fieldSet = (trackId, fieldId, value) => makeEvent(EVENT_TYPES.FIELD_SET, { trackId, fieldId, value })
export const tagAdd = (trackId, tag) => makeEvent(EVENT_TYPES.TAG_ADD, { trackId, tag })
export const tagRemove = (trackId, tag) => makeEvent(EVENT_TYPES.TAG_REMOVE, { trackId, tag })
export const noteSet = (trackId, content) => makeEvent(EVENT_TYPES.NOTE_SET, { trackId, content })
