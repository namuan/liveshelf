// ---------------------------------------------------------------------------
// EventSourcedStore — the reactive engine.
//
// Pipeline:  append event → IndexedDB log (source of truth)
//                    → fold into SQLite (materialized view)
//                    → bump version + notify only queries whose tables changed
//                    → debounced SQLite snapshot for fast boots
//
// The store is what makes SQLite feel reactive: the UI registers SQL queries
// with a `tables` hint, and after every commit only the queries touching
// affected tables re-run. No manual refetching, no loading spinners.
// ---------------------------------------------------------------------------

import { applyEvent } from './materializer.js'
import * as idb from './idb.js'
import {
  openDb, ensureSchema, run, query,
  scheduleSave, saveNow, setReplayedSeq, getReplayedSeq,
  resetMaterialization,
} from './db.js'

const SEED_KEY = 'liveshelf.seeded.v1'

export class EventSourcedStore {
  constructor() {
    this.db = null
    this.version = 0
    this.subs = new Set()        // callbacks receiving the affected-table set
    this.ready = false
    this.bootError = null
  }

  async boot({ seed } = {}) {
    if (this.ready || this.bootPromise) return this.bootPromise
    this.bootPromise = this._boot({ seed })
    return this.bootPromise
  }

  async _boot({ seed } = {}) {
    try {
      const { db, replayFromSeq } = await openDb()
      this.db = db

      // First run: plant a seed library so the app isn't empty.
      const seeded = await idb.kvGet(SEED_KEY)
      if (!seeded && seed) {
        await this.commit(seed())
        await idb.kvSet(SEED_KEY, true)
      }

      // Re-materialize anything appended since the last snapshot.
      const lastSeq = await idb.getLastSeq()
      if (lastSeq > replayFromSeq) {
        const events = await idb.getEventsAfter(replayFromSeq)
        this.applyBatch(events)
        await setReplayedSeq(db, lastSeq)
        scheduleSave(db)
      }

      this.ready = true
      this.notifyAll()
    } catch (err) {
      this.bootError = err
      console.error('Store boot failed', err)
    }
  }

  applyBatch(events) {
    const affected = new Set()
    for (const ev of events) {
      const tables = applyEvent(this.db, ev)
      if (tables) tables.forEach((t) => affected.add(t))
    }
    return affected
  }

  /** Append + materialize + persist + notify. */
  async commit(events, opts = {}) {
    const list = Array.isArray(events) ? events : [events]
    if (list.length === 0) return []
    const appended = await idb.appendEvents(list)
    const affected = this.applyBatch(appended)
    await setReplayedSeq(this.db, await idb.getLastSeq())
    scheduleSave(this.db, { delay: opts.saveDelay ?? 250 })
    this.bump(affected)
    return appended
  }

  /** Full replay: wipe the derived tables and rebuild from the whole log. */
  async replayAll() {
    resetMaterialization(this.db)
    const all = await idb.getAllEvents()
    const affected = this.applyBatch(all)
    await setReplayedSeq(this.db, await idb.getLastSeq())
    await saveNow(this.db)
    this.bump(new Set(['tracks', 'fields', 'field_values', 'tags', 'notes']))
    return all.length
  }

  /** Wipe local data — simulates buying a new machine. */
  async factoryReset() {
    this.subs.clear()
    await idb.clearAll()
    await idb.kvSet(SEED_KEY, true) // don't auto-reseed
  }

  subscribe(cb) {
    this.subs.add(cb)
    return () => this.subs.delete(cb)
  }

  notifyAll() {
    this.version += 1
    for (const cb of this.subs) cb(null)
  }

  bump(affected) {
    this.version += 1
    const tables = [...affected]
    for (const cb of this.subs) cb(tables)
  }

  query(sql, params = []) {
    return query(this.db, sql, params)
  }

  run(sql, params = []) {
    return run(this.db, sql, params)
  }

  get lastReplayedSeq() {
    try {
      return getReplayedSeq(this.db)
    } catch {
      return 0
    }
  }
}

/** Simple table-name extraction for queries that don't pass an explicit hint. */
const TABLE_RE = /\b(?:FROM|JOIN|INTO|UPDATE|TABLE)\s+([a-z_]+)/gi
export function inferTables(sql) {
  const out = []
  let m
  while ((m = TABLE_RE.exec(sql)) !== null) {
    if (!out.includes(m[1])) out.push(m[1])
  }
  return out
}
