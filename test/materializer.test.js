import { fileURLToPath } from 'node:url'
import initSqlJs from 'sql.js'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ensureSchema, query } from '../src/core/db.js'
import { EVENT_TYPES } from '../src/core/events.js'
import { applyEvent } from '../src/core/materializer.js'

const wasmPath = fileURLToPath(new URL('../node_modules/sql.js/dist/sql-wasm.wasm', import.meta.url))

let SQL
let db
let eventNumber = 0

function event(type, payload, ts) {
  return { id: `${type}-${ts}-${++eventNumber}`, type, payload, ts }
}

function one(sql, params = []) {
  return query(db, sql, params)[0]
}

beforeAll(async () => {
  SQL = await initSqlJs({ locateFile: () => wasmPath })
})

beforeEach(() => {
  eventNumber = 0
  db = new SQL.Database()
  ensureSchema(db)
})

afterEach(() => {
  db.close()
})

describe('materializer last-writer-wins policies', () => {
  it('keeps a newer field value when an older event is delivered later', () => {
    applyEvent(db, event(EVENT_TYPES.FIELD_SET, {
      trackId: 'track-1', fieldId: 'mood', value: 'newer',
    }, 200))
    applyEvent(db, event(EVENT_TYPES.FIELD_SET, {
      trackId: 'track-1', fieldId: 'mood', value: 'older',
    }, 100))

    expect(one('SELECT value, created_at FROM field_values')).toEqual({
      value: 'newer',
      created_at: 200,
    })
  })

  it('uses materialization order to break equal-timestamp field writes', () => {
    applyEvent(db, event(EVENT_TYPES.FIELD_SET, {
      trackId: 'track-1', fieldId: 'mood', value: 'first',
    }, 100))
    applyEvent(db, event(EVENT_TYPES.FIELD_SET, {
      trackId: 'track-1', fieldId: 'mood', value: 'last',
    }, 100))

    expect(one('SELECT value, created_at FROM field_values')).toEqual({
      value: 'last',
      created_at: 100,
    })
  })

  it('applies the same LWW rule to notes', () => {
    applyEvent(db, event(EVENT_TYPES.NOTE_SET, {
      trackId: 'track-1', content: 'latest note',
    }, 300))
    applyEvent(db, event(EVENT_TYPES.NOTE_SET, {
      trackId: 'track-1', content: 'stale note',
    }, 200))

    expect(one('SELECT content, created_at FROM notes')).toEqual({
      content: 'latest note',
      created_at: 300,
    })
  })
})

describe('materializer tag tombstone policies', () => {
  it('does not resurrect a removed tag when a stale add is replayed', () => {
    applyEvent(db, event(EVENT_TYPES.TAG_ADD, { trackId: 'track-1', tag: 'favorite' }, 100))
    applyEvent(db, event(EVENT_TYPES.TAG_REMOVE, { trackId: 'track-1', tag: 'favorite' }, 200))
    applyEvent(db, event(EVENT_TYPES.TAG_ADD, { trackId: 'track-1', tag: 'favorite' }, 100))

    expect(one('SELECT added_ts, removed_ts FROM tags')).toEqual({
      added_ts: 100,
      removed_ts: 200,
    })
  })

  it('allows a newer add to revive a tag tombstone', () => {
    applyEvent(db, event(EVENT_TYPES.TAG_REMOVE, { trackId: 'track-1', tag: 'favorite' }, 200))
    applyEvent(db, event(EVENT_TYPES.TAG_ADD, { trackId: 'track-1', tag: 'favorite' }, 300))

    expect(one('SELECT added_ts, removed_ts FROM tags')).toEqual({
      added_ts: 300,
      removed_ts: null,
    })
  })

  it('does not remove a tag when a stale remove is replayed after a newer add', () => {
    applyEvent(db, event(EVENT_TYPES.TAG_ADD, { trackId: 'track-1', tag: 'favorite' }, 100))
    applyEvent(db, event(EVENT_TYPES.TAG_REMOVE, { trackId: 'track-1', tag: 'favorite' }, 200))
    applyEvent(db, event(EVENT_TYPES.TAG_ADD, { trackId: 'track-1', tag: 'favorite' }, 300))
    applyEvent(db, event(EVENT_TYPES.TAG_REMOVE, { trackId: 'track-1', tag: 'favorite' }, 200))

    expect(one('SELECT added_ts, removed_ts FROM tags')).toEqual({
      added_ts: 300,
      removed_ts: null,
    })
  })

  it('uses materialization order to break equal-timestamp add and remove events', () => {
    applyEvent(db, event(EVENT_TYPES.TAG_ADD, { trackId: 'track-1', tag: 'favorite' }, 400))
    applyEvent(db, event(EVENT_TYPES.TAG_REMOVE, { trackId: 'track-1', tag: 'favorite' }, 400))

    expect(one('SELECT removed_ts FROM tags')).toEqual({ removed_ts: 400 })

    applyEvent(db, event(EVENT_TYPES.TAG_ADD, { trackId: 'track-2', tag: 'favorite' }, 500))
    applyEvent(db, event(EVENT_TYPES.TAG_REMOVE, { trackId: 'track-2', tag: 'favorite' }, 500))
    applyEvent(db, event(EVENT_TYPES.TAG_ADD, { trackId: 'track-2', tag: 'favorite' }, 500))

    expect(one('SELECT removed_ts FROM tags WHERE track_id = ?', ['track-2'])).toEqual({ removed_ts: null })
  })
})
