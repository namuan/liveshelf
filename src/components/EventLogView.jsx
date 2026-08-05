import { useMemo, useState } from 'react'
import { useEvents, useStore } from '../store-context.jsx'
import { useToast } from '../ui/toast.jsx'

const fmtTime = (ts) => new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

export default function EventLogView() {
  const store = useStore()
  const toast = useToast()
  const { events } = useEvents()
  const [openId, setOpenId] = useState(null)
  const [replaying, setReplaying] = useState(false)

  const counts = useMemo(() => {
    const m = new Map()
    for (const e of events) m.set(e.type, (m.get(e.type) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [events])

  const exportLog = async () => {
    const blob = new Blob([JSON.stringify(events, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `liveshelf-event-log.json`
    a.click()
    URL.revokeObjectURL(url)
    toast('Event log exported — a credible source of truth you can take anywhere', 'success')
  }

  const replay = async () => {
    setReplaying(true)
    const n = await store.replayAll()
    setReplaying(false)
    toast(`Rebuilt the materialized view from scratch: replayed ${n} events`, 'success')
  }

  return (
    <div className="page">
      <header className="page__head">
        <div>
          <h1 className="page__title">Paper trail</h1>
          <p className="page__sub">
            The entire app is this append-only log. SQLite is just a materialized read model of it —
            which is why we can wipe it and rebuild everything by replaying, and why your data is portable.
          </p>
        </div>
        <div className="page__actions">
          <button className="btn" onClick={exportLog}>Export event log</button>
          <button className="btn btn--danger" onClick={replay} disabled={replaying}>
            {replaying ? 'Replaying…' : 'Replay from scratch'}
          </button>
        </div>
      </header>

      <div className="ledger">
        <div className="ledger__stat">
          <span className="ledger__num">{events.length}</span>
          <span className="ledger__label">events</span>
        </div>
        <div className="ledger__types">
          {counts.map(([type, n]) => (
            <span key={type} className="type-chip">
              <span className={`type-dot type-dot--${type.replace(/\./g, '-')}`} />
              {type} <em>{n}</em>
            </span>
          ))}
        </div>
      </div>

      <div className="trail trail--full">
        {events.length === 0 && (
          <div className="empty">
            <p>The log is empty. Import a track or edit anything to grow it.</p>
          </div>
        )}
        {events.map((e) => {
          const open = openId === e.id
          return (
            <div key={e.id} className={`trail__row ${open ? 'trail__row--open' : ''}`}>
              <button className="trail__rowmain" onClick={() => setOpenId(open ? null : e.id)}>
                <span className={`type-dot type-dot--${e.type.replace(/\./g, '-')}`} />
                <span className="trail__type">{e.type}</span>
                <span className="trail__payload">{payloadSummary(e)}</span>
                <span className="trail__seq">
                  {e.serverSeq ? `server ${e.serverSeq}` : 'unsynced'}
                  <span className="muted"> · seq {e.seq}</span>
                </span>
                <span className="trail__when">{fmtTime(e.ts)}</span>
                <span className="trail__chevron">{open ? '−' : '+'}</span>
              </button>
              {open && (
                <pre className="trail__json">{JSON.stringify({ id: e.id, deviceId: e.deviceId, ts: e.ts, type: e.type, payload: e.payload }, null, 2)}</pre>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function payloadSummary(e) {
  const p = e.payload
  switch (e.type) {
    case 'catalog.import':
      return `${p.tracks?.length ?? 0} track${p.tracks?.length === 1 ? '' : 's'}`
    case 'catalog.tombstone':
      return p.trackId
    case 'field.define':
      return `“${p.name}” (${p.type})`
    case 'field.remove':
      return p.id
    case 'field.set':
      return `${p.trackId.slice(0, 12)}… · ${p.fieldId} = ${JSON.stringify(p.value)}`
    case 'tag.add':
      return `${p.trackId.slice(0, 12)}… · +${p.tag}`
    case 'tag.remove':
      return `${p.trackId.slice(0, 12)}… · −${p.tag}`
    case 'note.set':
      return `${p.trackId.slice(0, 12)}…`
    default:
      return JSON.stringify(p).slice(0, 48)
  }
}
