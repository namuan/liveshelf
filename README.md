# Liveshelf

A prototype that turns the ideas from the _"Rethinking Data: Moving from the
Traditional Three-Tier Web Stack to Client-Side Event Sourcing"_ conversation
(Johannes Schickling on Local-First, LiveStore and Overtone) into a working
app — an Overtone-like music library.

## Screenshots

### Materialized music library

![The Liveshelf library with local and Spotify tracks](docs/screenshots/library.webp)

### Track detail and user-defined fields

![A Liveshelf track detail view with fields, tags and its event history](docs/screenshots/track-detail.webp)

### Append-only event log

![The Liveshelf paper trail showing the event log and event types](docs/screenshots/paper-trail.webp)

## The ideas it demonstrates

| Idea from the transcript                  | How Liveshelf does it                                                                                                                                                      |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Client-side event sourcing**            | The source of truth is an append-only JSON event log in IndexedDB. Nothing is ever mutated — every action appends an event.                                                |
| **SQLite as a materialized view**         | A real SQLite database (compiled to WASM via [sql.js](https://sql.js.org/)) runs on the main thread and is _derived from_ the event log. The UI queries it with plain SQL. |
| **Reactivity**                            | The store folds each committed event into SQLite and only re-runs the queries that touch affected tables. No refetching, no loading spinners.                              |
| **Replay instead of mutation**            | "Replay from scratch" drops the derived tables and rebuilds every row by replaying the whole log — changing app logic later is just changing the materializer.             |
| **Meta-schema expressed by the end user** | Users define custom fields (text/number/rating/boolean) at runtime. The schema lives in the event log as `field.define` events, and the UI renders each field by its type. |
| **Messy external data & tombstones**      | Tracks are imported from a mock "Spotify" catalog. If the source delists a track, the row is _tombstoned_ (never deleted) — your tags, fields and notes survive.           |
| **Git-like sync**                         | A tiny server assigns global sequence numbers on push and serves other devices' events on pull. The client remains the source of truth; the server is backup + relay.      |
| **Data ownership**                        | Export the event log as JSON — a credible source of truth you can take anywhere, or hand to an AI to re-import.                                                            |

## Architecture

```
 append event ──► IndexedDB event log   ←── the source of truth
                    │
                    ▼  fold (materialize)
              SQLite (WASM)             ←── the derived read model
                    │
                    ▼  bump version + invalidate affected tables
              Reactive UI queries
                    │
              ┌─────┴────────┐
         Push / pull      Export / replay
              │
        Sync server        (backup + multi-device relay)
```

The total order is defined by each event's local `seq` (IndexedDB auto-increment);
events that reach the server also carry a global `serverSeq`. Conflict resolution
is an explicit, per-event-type choice in [`src/core/materializer.js`](src/core/materializer.js):

- `field.set` / `note.set` → **last-writer-wins** by event timestamp
- `tag.add` / `tag.remove` → set semantics with tombstones
- `catalog.import` → idempotent upsert
- `catalog.tombstone` → marks the row, never deletes

This is the event-sourcing trade-off vs CRDTs the transcript talks about: you own
the merge policy and you can change it later, because state is always re-derivable.

## Run it

```bash
npm install
npm run dev
```

- Web app: http://localhost:5173
- Sync server: http://localhost:4000 (`/api/sync/main/status`, `/api/catalog`)

The sync server stores one append-only JSON log per library in `server/data/`.

## Try the demo loop

1. **Edit offline** — toggle _airplane mode_ in the sidebar, then tag tracks, set
   ratings, write notes. Everything is instant and local; rows show a pulsing
   red dot for unsynced changes.
2. **Sync** — turn the network back on. Liveshelf pulls updates on startup,
   focus and every minute while the app is visible; use _Push_ to explicitly
   send your local events and assign them global sequence numbers.
3. **Tombstones** — import Spotify tracks, then _Simulate a Spotify delist_.
   The row is delisted but its tags survive.
4. **Meta-schema** — define a field like _BPM_ in the meta-schema view; it appears
   on every track detail instantly.
5. **Replay** — in the paper trail view hit _Replay from scratch_ and watch the
   whole library rebuild itself from the log.
6. **New device** — _Simulate a new device_ wipes local storage (like buying a new
   computer), then _Pull_ restores everything from the server.
7. **Own your data** — _Export event log_ downloads the full JSON blob.

## Tech

- **Vite + React 18** (plain JS)
- **sql.js** — SQLite compiled to WASM, persisted as snapshots in IndexedDB
- **Express** — the minimal sync server
- No build-time magic beyond Vite; the whole engine is a few hundred lines in
  [`src/core/`](src/core).
