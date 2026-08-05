// ---------------------------------------------------------------------------
// Liveshelf sync server.
//
// Deliberately tiny: it stores one append-only event log per library and
// hands out global sequence numbers on push — the "origin" for the Git-like
// push/pull model. It also serves the mock external music catalog that the
// app "integrates" with (the Spotify stand-in).
//
// This is NOT the source of truth for the user's data. The client is. The
// server is a backup + multi-device relay, exactly as the transcript
// describes: "the source of truth has been the client. It's just that now a
// sync server helps facilitate to propagate and back up that data."
// ---------------------------------------------------------------------------

import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = path.join(__dirname, 'data')
fs.mkdirSync(DATA_DIR, { recursive: true })

const app = express()
app.use(express.json({ limit: '10mb' }))

// --- event log storage ------------------------------------------------------

function logPath(logId) {
  const safe = String(logId).replace(/[^a-zA-Z0-9_-]/g, '')
  return path.join(DATA_DIR, `${safe}.json`)
}

function loadLog(logId) {
  try {
    const raw = fs.readFileSync(logPath(logId), 'utf8')
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveLog(logId, events) {
  fs.writeFileSync(logPath(logId), JSON.stringify(events, null, 2))
}

// --- mock external catalog ---------------------------------------------------

const CATALOG = [
  { id: 'spo-101', title: 'Midnight Baker', artist: 'Basil & Sage', album: 'Open Early', durationMs: 214000, source: 'spotify', sourceId: 'spotify:track:101', isrc: 'US-SPO-25-00101' },
  { id: 'spo-102', title: 'Concrete Orchard', artist: 'The Structuralists', album: 'Urban Renewal', durationMs: 289000, source: 'spotify', sourceId: 'spotify:track:102', isrc: 'US-SPO-25-00102' },
  { id: 'spo-103', title: 'Weather Vane', artist: 'Amber Almanac', album: 'Forecast', durationMs: 198000, source: 'spotify', sourceId: 'spotify:track:103', isrc: 'US-SPO-25-00103' },
  { id: 'spo-104', title: 'Slow Drip Espresso', artist: 'Cafe Con Leche', album: 'Counter Culture', durationMs: 242000, source: 'spotify', sourceId: 'spotify:track:104', isrc: 'US-SPO-25-00104' },
  { id: 'spo-105', title: 'Echo Park, 4am', artist: 'Solar Dogs', album: 'Streetlights', durationMs: 256000, source: 'spotify', sourceId: 'spotify:track:105', isrc: 'US-SPO-25-00105' },
  { id: 'spo-106', title: 'Pocket Watch', artist: 'Timekeeper', album: 'Keeping Hours', durationMs: 231000, source: 'spotify', sourceId: 'spotify:track:106', isrc: 'US-SPO-25-00106' },
  { id: 'spo-107', title: 'Neon Fog', artist: 'Vapor District', album: 'Late Sessions', durationMs: 275000, source: 'spotify', sourceId: 'spotify:track:107', isrc: 'US-SPO-25-00107' },
  { id: 'spo-108', title: 'Bicycle Mechanics', artist: 'Chain & Sprocket', album: 'Commuter', durationMs: 205000, source: 'spotify', sourceId: 'spotify:track:108', isrc: 'US-SPO-25-00108' },
]

app.get('/api/catalog', (req, res) => {
  const n = Math.min(Number(req.query.n) || 3, 8)
  const shuffled = [...CATALOG].sort(() => Math.random() - 0.5)
  res.json({ tracks: shuffled.slice(0, n), generatedAt: Date.now() })
})

// --- sync API ----------------------------------------------------------------

app.get('/api/sync/:logId/status', (req, res) => {
  const events = loadLog(req.params.logId)
  res.json({
    logId: req.params.logId,
    eventCount: events.length,
    serverSeq: events.length, // sequential from 1
  })
})

app.get('/api/sync/:logId/events', (req, res) => {
  const since = Number(req.query.since) || 0
  const deviceId = req.query.deviceId || ''
  const events = loadLog(req.params.logId)
  const filtered = events.filter((e) => e.serverSeq > since && e.deviceId !== deviceId)
  res.json({ events: filtered, serverSeq: events.length })
})

app.post('/api/sync/:logId/events', (req, res) => {
  const incoming = Array.isArray(req.body?.events) ? req.body.events : []
  const log = loadLog(req.params.logId)
  const known = new Set(log.map((e) => e.id))
  const assigned = []

  for (const ev of incoming) {
    if (!known.has(ev.id)) {
      const stamped = { ...ev, serverSeq: log.length + 1 }
      log.push(stamped)
      known.add(ev.id)
      assigned.push({ id: ev.id, serverSeq: stamped.serverSeq })
    }
  }

  saveLog(req.params.logId, log)
  res.json({ pushed: assigned.length, assigned, serverSeq: log.length })
})

// --- boot --------------------------------------------------------------------

const PORT = process.env.PORT || 4000
app.listen(PORT, () => {
  console.log(`Liveshelf sync server listening on http://localhost:${PORT}`)
})
