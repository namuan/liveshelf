// ---------------------------------------------------------------------------
// Mock external catalog — stands in for "wherever your music lives"
// (Spotify, Bandcamp, Amazon Music). The app imports these as *external*
// data, exactly like the transcript's Overtone example: the user didn't
// create these rows, they came from outside and can change or disappear
// in unexpected ways.
// ---------------------------------------------------------------------------

import { makeEvent, EVENT_TYPES } from '../core/events.js'

export const CATALOG = [
  { id: 'loc-001', title: 'Night Bus to Kreuzberg', artist: 'Modus Operandi', album: 'U-Bahn Diaries', durationMs: 248000, source: 'local', sourceId: 'mo-001', isrc: 'US-LOC-24-00001' },
  { id: 'loc-002', title: 'Analog Sunday', artist: 'Cedar & Pine', album: 'Weekend Tapes', durationMs: 195000, source: 'local', sourceId: 'cp-002', isrc: 'US-LOC-24-00002' },
  { id: 'loc-003', title: 'Signal Lost', artist: 'Noori', album: 'Transmission', durationMs: 302000, source: 'local', sourceId: 'no-003', isrc: 'US-LOC-24-00003' },
  { id: 'loc-004', title: 'Ferry Light', artist: 'Harbor Claim', album: 'Grey Water', durationMs: 221000, source: 'local', sourceId: 'hc-004', isrc: 'US-LOC-24-00004' },
  { id: 'loc-005', title: 'Glass Elevator', artist: 'Isometric', album: 'High Rise', durationMs: 264000, source: 'local', sourceId: 'iso-005', isrc: 'US-LOC-24-00005' },
  { id: 'loc-006', title: 'Paper Lanterns', artist: 'Mimosa Club', album: 'Courtyard', durationMs: 187000, source: 'local', sourceId: 'mc-006', isrc: 'US-LOC-24-00006' },
  { id: 'loc-007', title: 'Last Train West', artist: 'Marlowe Fields', album: 'Platform 9', durationMs: 276000, source: 'local', sourceId: 'mf-007', isrc: 'US-LOC-24-00007' },
  { id: 'loc-008', title: 'Static Bloom', artist: 'Foliage', album: 'Greenhouse', durationMs: 233000, source: 'local', sourceId: 'fol-008', isrc: 'US-LOC-24-00008' },

  // "Spotify" additions — these come through the import flow
  { id: 'spo-101', title: 'Midnight Baker', artist: 'Basil & Sage', album: 'Open Early', durationMs: 214000, source: 'spotify', sourceId: 'spotify:track:101', isrc: 'US-SPO-25-00101' },
  { id: 'spo-102', title: 'Concrete Orchard', artist: 'The Structuralists', album: 'Urban Renewal', durationMs: 289000, source: 'spotify', sourceId: 'spotify:track:102', isrc: 'US-SPO-25-00102' },
  { id: 'spo-103', title: 'Weather Vane', artist: 'Amber Almanac', album: 'Forecast', durationMs: 198000, source: 'spotify', sourceId: 'spotify:track:103', isrc: 'US-SPO-25-00103' },
  { id: 'spo-104', title: 'Slow Drip Espresso', artist: 'Cafe Con Leche', album: 'Counter Culture', durationMs: 242000, source: 'spotify', sourceId: 'spotify:track:104', isrc: 'US-SPO-25-00104' },
  { id: 'spo-105', title: 'Echo Park, 4am', artist: 'Solar Dogs', album: 'Streetlights', durationMs: 256000, source: 'spotify', sourceId: 'spotify:track:105', isrc: 'US-SPO-25-00105' },
  { id: 'spo-106', title: 'Pocket Watch', artist: 'Timekeeper', album: 'Keeping Hours', durationMs: 231000, source: 'spotify', sourceId: 'spotify:track:106', isrc: 'US-SPO-25-00106' },
  { id: 'spo-107', title: 'Neon Fog', artist: 'Vapor District', album: 'Late Sessions', durationMs: 275000, source: 'spotify', sourceId: 'spotify:track:107', isrc: 'US-SPO-25-00107' },
  { id: 'spo-108', title: 'Bicycle Mechanics', artist: 'Chain & Sprocket', album: 'Commuter', durationMs: 205000, source: 'spotify', sourceId: 'spotify:track:108', isrc: 'US-SPO-25-00108' },
]

/** The server serves the same pool (so the import flow hits a real endpoint). */
export function pickCatalogBatch(n = 3) {
  const pool = CATALOG.filter((t) => t.source !== 'local')
  const shuffled = [...pool].sort(() => Math.random() - 0.5)
  return shuffled.slice(0, Math.min(n, shuffled.length))
}

/**
 * First-run seed: a small hand-picked library of locally-owned tracks plus a
 * couple of custom fields, delivered as events. Everything the user does from
 * here on is also just events.
 */
export function seedEvents() {
  const trackImports = CATALOG
    .filter((t) => t.source === 'local')
    .map((t) => makeEvent(EVENT_TYPES.CATALOG_IMPORT, { tracks: [t] }))

  return [
    ...trackImports,
    makeEvent(EVENT_TYPES.FIELD_DEFINE, { id: 'fld-mood', name: 'Mood', type: 'text' }),
    makeEvent(EVENT_TYPES.FIELD_DEFINE, { id: 'fld-rating', name: 'Rating', type: 'rating' }),
    makeEvent(EVENT_TYPES.FIELD_DEFINE, { id: 'fld-year', name: 'Release Year', type: 'number' }),
    makeEvent(EVENT_TYPES.FIELD_SET, { trackId: 'loc-001', fieldId: 'fld-mood', value: 'restless' }),
    makeEvent(EVENT_TYPES.TAG_ADD, { trackId: 'loc-001', tag: 'commute' }),
    makeEvent(EVENT_TYPES.TAG_ADD, { trackId: 'loc-003', tag: 'favorites' }),
    makeEvent(EVENT_TYPES.NOTE_SET, { trackId: 'loc-001', content: 'The intro builds forever — great for late night mixing.' }),
  ]
}

/** Deterministic cover gradient from a track id — no external images needed. */
export function coverStyle(trackId) {
  let h = 0
  for (let i = 0; i < trackId.length; i++) h = (h * 31 + trackId.charCodeAt(i)) % 360
  return {
    background: `linear-gradient(135deg, hsl(${h}, 55%, 42%), hsl(${(h + 60) % 360}, 60%, 26%))`,
  }
}
