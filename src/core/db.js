// ---------------------------------------------------------------------------
// SQLite — the materialized view.
//
// The event log is the source of truth; the SQLite database is a *derived*
// read model that we rebuild from the log. It exists so the UI can run real,
// fast, reactive SQL queries. This mirrors the LiveStore idea of "SQLite with
// reactivity bolted on, running on the main thread where the frontend lives".
//
// The DB itself is persisted as a snapshot (db.export()) in IndexedDB so the
// materialization doesn't have to be replayed from zero on every boot — the
// snapshot plus a "replayed up to seq N" watermark is enough. A full rebuild
// is one button away ("Replay from scratch").
// ---------------------------------------------------------------------------

import initSqlJs from 'sql.js'
import sqlWasmUrl from 'sql.js/dist/sql-wasm.wasm?url'
import { kvGet, kvSet } from './idb.js'

const SNAPSHOT_KEY = 'sqlite.snapshot'
const WATERMARK_KEY = 'sqlite.replayedSeq'

let SQL = null

async function loadSqlJs() {
  if (!SQL) {
    SQL = await initSqlJs({ locateFile: () => sqlWasmUrl })
  }
  return SQL
}

/** Create the schema (idempotent — safe to run on any fresh or old DB). */
export function ensureSchema(db) {
  db.run(`
    -- materialization watermark: highest local event seq already applied
    CREATE TABLE IF NOT EXISTS meta (
      key   TEXT PRIMARY KEY,
      value TEXT
    );

    -- canonical track rows, merged from every external source we've imported
    CREATE TABLE IF NOT EXISTS tracks (
      id           TEXT PRIMARY KEY,
      title        TEXT NOT NULL,
      artist       TEXT NOT NULL,
      album        TEXT,
      duration_ms  INTEGER,
      source       TEXT NOT NULL,        -- 'spotify' | 'bandcamp' | 'local' ...
      source_id    TEXT,                 -- id within that source
      isrc         TEXT,
      cover_url    TEXT,
      tombstoned   INTEGER DEFAULT 0,    -- source dropped it; user data survives
      created_at   INTEGER,
      updated_at   INTEGER
    );

    -- user-defined meta-schema: fields the end user creates, not the developer
    CREATE TABLE IF NOT EXISTS fields (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL UNIQUE,
      type       TEXT NOT NULL,          -- 'text' | 'number' | 'rating' | 'boolean'
      created_at INTEGER
    );

    -- per-track field values (last-writer-wins by created_at)
    CREATE TABLE IF NOT EXISTS field_values (
      track_id   TEXT NOT NULL,
      field_id   TEXT NOT NULL,
      value      TEXT NOT NULL,
      created_at INTEGER,
      PRIMARY KEY (track_id, field_id)
    );

    -- per-track tags (set semantics with tombstones; LWW on add/remove)
    CREATE TABLE IF NOT EXISTS tags (
      track_id   TEXT NOT NULL,
      tag        TEXT NOT NULL,
      added_ts   INTEGER,
      removed_ts INTEGER,
      PRIMARY KEY (track_id, tag)
    );

    -- per-track free-form note (LWW by created_at)
    CREATE TABLE IF NOT EXISTS notes (
      track_id   TEXT PRIMARY KEY,
      content    TEXT,
      created_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_tracks_artist ON tracks(artist);
    CREATE INDEX IF NOT EXISTS idx_tracks_title  ON tracks(title);
    CREATE INDEX IF NOT EXISTS idx_tags_tag      ON tags(tag);
  `)
}

/** Run one parameterized statement. */
export function run(db, sql, params = []) {
  db.run(sql, params)
}

/** Run a query and return an array of plain objects. */
export function query(db, sql, params = []) {
  const stmt = db.prepare(sql)
  try {
    stmt.bind(params)
    const rows = []
    while (stmt.step()) rows.push(stmt.getAsObject())
    return rows
  } finally {
    stmt.free()
  }
}

/**
 * Open the database:
 *  - try loading the persisted snapshot from IndexedDB
 *  - otherwise start fresh
 * Returns { db, replayFromSeq, snapshotValid }.
 */
export async function openDb() {
  const sql = await loadSqlJs()
  const snapshot = await kvGet(SNAPSHOT_KEY)
  let db

  if (snapshot && snapshot.length > 0) {
    try {
      db = new sql.Database(new Uint8Array(snapshot))
      ensureSchema(db)
      const row = query(db, `SELECT value FROM meta WHERE key = 'replayedSeq'`)
      const replayFromSeq = row.length ? Number(row[0].value) : 0
      return { db, replayFromSeq }
    } catch (err) {
      console.warn('SQLite snapshot unreadable, starting fresh:', err)
    }
  }

  db = new sql.Database()
  ensureSchema(db)
  return { db, replayFromSeq: 0 }
}

let saveTimer = null

/** Debounced persistence: export the whole DB and write it to IndexedDB. */
export function scheduleSave(db, opts = {}) {
  const delay = opts.delay ?? 250
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveNow(db)
  }, delay)
}

export async function saveNow(db) {
  const bytes = db.export()
  await kvSet(SNAPSHOT_KEY, Array.from(bytes)) // Array keeps it structured-clone friendly
}

export async function setReplayedSeq(db, seq) {
  run(db, `INSERT INTO meta(key, value) VALUES ('replayedSeq', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [String(seq)])
}

export function getReplayedSeq(db) {
  const rows = query(db, `SELECT value FROM meta WHERE key = 'replayedSeq'`)
  return rows.length ? Number(rows[0].value) : 0
}

/** Wipe derived tables (leaves meta untouched) — used for full replay. */
export function resetMaterialization(db) {
  db.run(`DROP TABLE IF EXISTS field_values;
          DROP TABLE IF EXISTS tags;
          DROP TABLE IF EXISTS notes;
          DROP TABLE IF EXISTS tracks;
          DROP TABLE IF EXISTS fields;`)
  ensureSchema(db)
}

export async function clearSnapshot() {
  await kvSet(SNAPSHOT_KEY, null)
}
