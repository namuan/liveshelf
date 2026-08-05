import { useMemo, useState } from 'react'
import { useQuery, useEvents, useStore } from '../store-context.jsx'
import { catalogImport, catalogTombstone } from '../core/events.js'
import { coverStyle } from '../data/catalog.js'
import { useToast } from '../ui/toast.jsx'
import TrackDetail from './TrackDetail.jsx'

const fmtDur = (ms) => {
  if (!ms) return '—'
  const s = Math.round(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const fmtDate = (ts) => new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

function buildLibraryQuery({ search, tag, showTombstones }) {
  const conds = []
  const params = []
  if (tag) {
    conds.push(`EXISTS (SELECT 1 FROM tags g WHERE g.track_id = t.id AND g.tag = ? AND g.removed_ts IS NULL)`)
    params.push(tag)
  }
  if (search.trim()) {
    const q = `%${search.trim()}%`
    conds.push(`(t.title LIKE ? COLLATE NOCASE OR t.artist LIKE ? COLLATE NOCASE OR t.album LIKE ? COLLATE NOCASE)`)
    params.push(q, q, q)
  }
  if (!showTombstones) conds.push(`t.tombstoned = 0`)
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : ''
  const sql = `
    SELECT t.id, t.title, t.artist, t.album, t.duration_ms, t.source, t.tombstoned,
           (SELECT COUNT(*) FROM tags g WHERE g.track_id = t.id AND g.removed_ts IS NULL) AS tag_count,
           (SELECT group_concat(g.tag, ' · ') FROM tags g WHERE g.track_id = t.id AND g.removed_ts IS NULL) AS tags
    FROM tracks t
    ${where}
    ORDER BY t.artist COLLATE NOCASE, t.album COLLATE NOCASE, t.title COLLATE NOCASE`
  return { sql, params }
}

export default function LibraryView() {
  const store = useStore()
  const toast = useToast()
  const { events } = useEvents()
  const [search, setSearch] = useState('')
  const [tag, setTag] = useState('')
  const [showTombstones, setShowTombstones] = useState(false)
  const [openId, setOpenId] = useState(null)
  const [importing, setImporting] = useState(false)
  const [preview, setPreview] = useState(null)

  const { sql, params } = useMemo(
    () => buildLibraryQuery({ search, tag, showTombstones }),
    [search, tag, showTombstones],
  )
  const rows = useQuery(sql, params)

  const allTags = useQuery(`SELECT tag, COUNT(*) AS c FROM tags WHERE removed_ts IS NULL GROUP BY tag ORDER BY c DESC, tag COLLATE NOCASE`)

  // Track ids that have been touched by events not yet pushed to the server.
  const pendingTrackIds = useMemo(() => {
    const s = new Set()
    for (const ev of events) {
      if (ev.serverSeq) continue
      const p = ev.payload
      if (ev.type === 'field.set' || ev.type === 'tag.add' || ev.type === 'tag.remove' || ev.type === 'note.set') s.add(p.trackId)
      if (ev.type === 'catalog.import') for (const t of p.tracks ?? []) s.add(t.id)
      if (ev.type === 'catalog.tombstone') s.add(p.trackId)
    }
    return s
  }, [events])

  const openImport = async () => {
    setImporting(true)
    try {
      const res = await fetch('/api/catalog?n=3')
      const data = await res.json()
      setPreview(data.tracks)
    } catch {
      toast('Could not reach the Spotify stand-in catalog', 'error')
    } finally {
      setImporting(false)
    }
  }

  const confirmImport = () => {
    if (!preview?.length) return
    store.commit(catalogImport(preview))
    toast(`Imported ${preview.length} external track${preview.length === 1 ? '' : 's'} as events`, 'success')
    setPreview(null)
  }

  const simulateDelist = () => {
    const spotifyTracks = rows.filter((r) => r.source === 'spotify')
    if (spotifyTracks.length === 0) {
      toast('Import some Spotify tracks first, then try a delist', 'info')
      return
    }
    const pick = spotifyTracks[Math.floor(Math.random() * spotifyTracks.length)]
    store.commit(catalogTombstone(pick.id, 'spotify'))
    toast(`Spotify delisted “${pick.title}” — the row is tombstoned, but every tag, field and note you added survives`, 'info')
  }

  return (
    <div className="page">
      <header className="page__head">
        <div>
          <h1 className="page__title">Library</h1>
          <p className="page__sub">Every row here is materialized by replaying the event log through SQLite. Edit offline, sync later.</p>
        </div>
        <div className="page__actions">
          <button className="btn btn--ghost" onClick={simulateDelist}>Simulate a Spotify delist</button>
          <button className="btn btn--primary" onClick={openImport} disabled={importing}>
            {importing ? 'Fetching catalog…' : 'Import from Spotify'}
          </button>
        </div>
      </header>

      {preview && (
        <div className="preview">
          <div className="preview__head">
            <span>External catalog response — the app turns this into events</span>
            <button className="preview__close" onClick={() => setPreview(null)} aria-label="close">×</button>
          </div>
          <ul className="preview__list">
            {preview.map((t) => (
              <li key={t.id}>
                <span className="preview__cover" style={coverStyle(t.id)} />
                <div className="preview__meta">
                  <strong>{t.title}</strong>
                  <span>{t.artist} · {t.album}</span>
                </div>
                <span className="source source--spotify">spotify</span>
              </li>
            ))}
          </ul>
          <div className="preview__foot">
            <span className="preview__hint">Importing appends <em>catalog.import</em> events. Nothing is mutated — only appended.</span>
            <button className="btn btn--primary" onClick={confirmImport}>Import {preview.length} track{preview.length === 1 ? '' : 's'}</button>
          </div>
        </div>
      )}

      <div className="filters">
        <input
          className="search"
          type="search"
          placeholder="Search title, artist, album…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="tag-filters">
          {allTags.map((t) => (
            <button
              key={t.tag}
              className={`chip ${tag === t.tag ? 'chip--active' : ''}`}
              onClick={() => setTag(tag === t.tag ? '' : t.tag)}
            >
              {t.tag} <span className="chip__count">{t.c}</span>
            </button>
          ))}
        </div>
        <label className="mini-toggle">
          <input type="checkbox" checked={showTombstones} onChange={(e) => setShowTombstones(e.target.checked)} />
          show tombstoned
        </label>
      </div>

      <div className="list">
        {rows.length === 0 && (
          <div className="empty">
            <p>Nothing here.</p>
            <p>Import some tracks from Spotify, or check the “show tombstoned” box.</p>
          </div>
        )}
        {rows.map((t) => {
          const pending = pendingTrackIds.has(t.id)
          return (
            <div key={t.id} className={`track ${openId === t.id ? 'track--open' : ''}`}>
              <button className="track__row" onClick={() => setOpenId(openId === t.id ? null : t.id)}>
                <span className="track__cover" style={coverStyle(t.id)}>
                  {t.tombstoned ? <span className="track__delisted">delisted</span> : null}
                </span>
                <span className="track__title">
                  {t.title}
                  {pending && <span className="pending-dot" title="has edits not yet pushed" />}
                </span>
                <span className="track__artist">{t.artist}</span>
                <span className="track__album">{t.album ?? '—'}</span>
                <span className="track__tags">{t.tag_count ? t.tags : <span className="muted">no tags</span>}</span>
                <span className="source" data-source={t.source}>{t.source}</span>
                <span className="track__dur">{fmtDur(t.duration_ms)}</span>
                <span className="track__chevron">{openId === t.id ? '−' : '+'}</span>
              </button>
              {openId === t.id && (
                <TrackDetail track={t} onClose={() => setOpenId(null)} fmtDate={fmtDate} />
              )}
            </div>
          )
        })}
      </div>

      <footer className="page__foot">
        <span>{rows.length} track{rows.length === 1 ? '' : 's'} · queries run against the SQLite materialized view</span>
      </footer>
    </div>
  )
}
