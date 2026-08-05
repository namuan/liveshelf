// ---------------------------------------------------------------------------
// Materializer — event stream → SQL effects.
//
// Each event type knows how to fold itself into the SQLite materialized view.
// This is the key difference from CRDTs described in the transcript: instead
// of a library hiding merge logic inside a mutable object, the application
// logic *is* the materialization, and you can change it later and simply
// replay the whole history through the new logic.
//
// Conflict policy (an explicit, per-type choice — the event-sourcing trade-off
// vs CRDTs):
//   - catalog.import  → idempotent upsert, un-tombstones the track
//   - field.set       → last-writer-wins by event timestamp
//   - note.set        → last-writer-wins by event timestamp
//   - tag.add/remove  → set with tombstones, last-writer-wins per (track, tag)
//   - field.define    → INSERT OR IGNORE (first definition wins)
//   - field.remove    → delete field + its values
//   - catalog.tombstone → marks the row, never deletes it → your tags survive
//
// The return value includes the set of SQLite tables touched, which drives
// the reactive-query invalidation in the store.
// ---------------------------------------------------------------------------

import { EVENT_TYPES } from './events.js'
import { run } from './db.js'

const TABLE_FIELDS = ['fields']
const TABLE_FIELD_VALUES = ['field_values']
const TABLE_TRACKS = ['tracks']
const TABLE_TAGS = ['tags']
const TABLE_NOTES = ['notes']

/**
 * Apply one event to the DB. Returns affected tables (or null if nothing).
 */
export function applyEvent(db, ev) {
  switch (ev.type) {
    case EVENT_TYPES.CATALOG_IMPORT: {
      const tracks = ev.payload.tracks ?? []
      for (const t of tracks) {
        run(
          db,
          `INSERT INTO tracks
             (id, title, artist, album, duration_ms, source, source_id, isrc, cover_url, tombstoned, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             title       = excluded.title,
             artist      = excluded.artist,
             album       = excluded.album,
             duration_ms = excluded.duration_ms,
             source      = excluded.source,
             source_id   = excluded.source_id,
             isrc        = excluded.isrc,
             cover_url   = excluded.cover_url,
             tombstoned  = 0,                    -- re-availability un-tombstones
             updated_at  = excluded.updated_at`,
          [t.id, t.title, t.artist, t.album ?? null, t.durationMs ?? null,
           t.source ?? 'external', t.sourceId ?? null, t.isrc ?? null, t.coverUrl ?? null,
           ev.ts, ev.ts]
        )
      }
      return TABLE_TRACKS
    }

    case EVENT_TYPES.CATALOG_TOMBSTONE: {
      // The source dropped this track. We never delete the row or any user
      // metadata — that's the whole point of the tombstone.
      run(
        db,
        `UPDATE tracks SET tombstoned = 1, updated_at = ? WHERE id = ?`,
        [ev.ts, ev.payload.trackId]
      )
      return TABLE_TRACKS
    }

    case EVENT_TYPES.FIELD_DEFINE: {
      run(
        db,
        `INSERT INTO fields (id, name, type, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`,
        [ev.payload.id, ev.payload.name, ev.payload.type, ev.ts]
      )
      return TABLE_FIELDS
    }

    case EVENT_TYPES.FIELD_REMOVE: {
      run(db, `DELETE FROM field_values WHERE field_id = ?`, [ev.payload.id])
      run(db, `DELETE FROM fields WHERE id = ?`, [ev.payload.id])
      return [...TABLE_FIELDS, ...TABLE_FIELD_VALUES]
    }

    case EVENT_TYPES.FIELD_SET: {
      // LWW: the write wins only if it's newer than what's already stored.
      run(
        db,
        `INSERT INTO field_values (track_id, field_id, value, created_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(track_id, field_id) DO UPDATE SET
           value      = excluded.value,
           created_at = excluded.created_at
         WHERE excluded.created_at >= field_values.created_at`,
        [ev.payload.trackId, ev.payload.fieldId, String(ev.payload.value), ev.ts]
      )
      return TABLE_FIELD_VALUES
    }

    case EVENT_TYPES.TAG_ADD: {
      // Compare against the latest add or remove. A delayed add must not
      // revive a newer tombstone.
      run(
        db,
        `INSERT INTO tags (track_id, tag, added_ts, removed_ts)
         VALUES (?, ?, ?, NULL)
         ON CONFLICT(track_id, tag) DO UPDATE SET
           added_ts   = excluded.added_ts,
           removed_ts = NULL
         WHERE excluded.added_ts >= MAX(tags.added_ts, COALESCE(tags.removed_ts, tags.added_ts))`,
        [ev.payload.trackId, ev.payload.tag, ev.ts]
      )
      return TABLE_TAGS
    }

    case EVENT_TYPES.TAG_REMOVE: {
      // The same comparison protects a newer add from a delayed removal.
      run(
        db,
        `INSERT INTO tags (track_id, tag, added_ts, removed_ts)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(track_id, tag) DO UPDATE SET
           removed_ts = excluded.removed_ts
         WHERE excluded.removed_ts >= MAX(tags.added_ts, COALESCE(tags.removed_ts, tags.added_ts))`,
        [ev.payload.trackId, ev.payload.tag, ev.ts, ev.ts]
      )
      return TABLE_TAGS
    }

    case EVENT_TYPES.NOTE_SET: {
      run(
        db,
        `INSERT INTO notes (track_id, content, created_at) VALUES (?, ?, ?)
         ON CONFLICT(track_id) DO UPDATE SET
           content    = excluded.content,
           created_at = excluded.created_at
         WHERE excluded.created_at >= notes.created_at`,
        [ev.payload.trackId, ev.payload.content, ev.ts]
      )
      return TABLE_NOTES
    }

    default:
      return null
  }
}
