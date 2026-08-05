import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useQuery, useEvents, useStore } from '../store-context.jsx'
import * as sync from '../core/sync.js'
import { newDeviceId } from '../core/events.js'
import { useToast } from '../ui/toast.jsx'

const NAV = [
  { key: 'library', label: 'Library', hint: 'your collection' },
  { key: 'fields', label: 'Meta-schema', hint: 'fields you invented' },
  { key: 'events', label: 'Paper trail', hint: 'the event log' },
]

const BACKGROUND_PULL_INTERVAL = 60_000

export default function Sidebar({ view, setView }) {
  const store = useStore()
  const { events, pending } = useEvents()
  const tracks = useQuery(`SELECT COUNT(*) AS c FROM tracks`)
  const tombstones = useQuery(`SELECT COUNT(*) AS c FROM tracks WHERE tombstoned = 1`)
  const deviceId = localStorage.getItem('liveshelf.deviceId') ?? '?'

  const shortDevice = deviceId.slice(0, 8)
  return (
    <aside className="sidebar">
      <div className="wordmark">
        <div className="wordmark__disc" aria-hidden="true">
          <span />
        </div>
        <div>
          <div className="wordmark__name">LIVESHELF</div>
          <div className="wordmark__tag">your music, on your machine</div>
        </div>
      </div>

      <nav className="nav">
        {NAV.map((n) => (
          <button
            key={n.key}
            className={`nav__item ${view === n.key ? 'nav__item--active' : ''}`}
            onClick={() => setView(n.key)}
          >
            <span className="nav__label">{n.label}</span>
            <span className="nav__hint">{n.hint}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar__stats">
        <Stat label="events" value={events.length} />
        <Stat label="tracks" value={tracks[0]?.c ?? 0} />
        <Stat label="pending push" value={pending} accent={pending > 0} />
        <Stat label="tombstoned" value={tombstones[0]?.c ?? 0} />
      </div>

      <div className="sidebar__spacer" />

      <SyncConsole store={store} deviceId={shortDevice} />
    </aside>
  )
}

function Stat({ label, value, accent }) {
  return (
    <div className={`stat ${accent ? 'stat--accent' : ''}`}>
      <span className="stat__value">{value}</span>
      <span className="stat__label">{label}</span>
    </div>
  )
}

function SyncConsole({ store, deviceId }) {
  const toast = useToast()
  const [server, setServer] = useState(null)
  const [busy, setBusy] = useState(false)
  const syncState = useSyncExternalStore(sync.subscribe, sync.getState, sync.getState)

  const refreshServer = useCallback(async () => {
    const s = await sync.fetchServerStatus().catch(() => null)
    setServer(s)
  }, [syncState.offline])

  useEffect(() => {
    refreshServer()
  }, [refreshServer])

  useEffect(() => {
    if (syncState.offline) return undefined

    let disposed = false
    const pullInBackground = async () => {
      const state = sync.getState()
      if (
        disposed
        || document.visibilityState === 'hidden'
        || state.offline
        || state.pushing
        || state.pulling
      ) return

      try {
        const result = await sync.pull(store)
        if (result && !disposed) await refreshServer()
      } catch {
        // sync.pull records the error in sync state; background sync stays quiet.
      }
    }

    const pullWhenVisible = () => {
      if (document.visibilityState === 'visible') void pullInBackground()
    }

    void pullInBackground()
    const interval = window.setInterval(pullInBackground, BACKGROUND_PULL_INTERVAL)
    window.addEventListener('focus', pullInBackground)
    window.addEventListener('online', pullInBackground)
    document.addEventListener('visibilitychange', pullWhenVisible)

    return () => {
      disposed = true
      window.clearInterval(interval)
      window.removeEventListener('focus', pullInBackground)
      window.removeEventListener('online', pullInBackground)
      document.removeEventListener('visibilitychange', pullWhenVisible)
    }
  }, [store, syncState.offline, refreshServer])

  const doSync = async (fn, okMsg) => {
    setBusy(true)
    try {
      const res = await fn(store)
      toast(okMsg(res), 'success')
      refreshServer()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const onNewDevice = async () => {
    if (!window.confirm('Simulate a new device?\n\nThis wipes the local database and event log (like buying a new computer), assigns a fresh device id, and reloads. Then hit Pull to restore everything from the sync server.')) return
    await store.factoryReset()
    newDeviceId()
    window.location.reload()
  }

  const offline = syncState.offline

  return (
    <div className="console">
      <div className="console__head">
        <span className="console__title">Sync origin</span>
        <span className={`console__light ${offline ? 'console__light--off' : server ? 'console__light--on' : ''}`} />
      </div>

      <div className="console__row">
        <span className="console__label">device</span>
        <span className="console__mono">{deviceId}…</span>
      </div>
      <div className="console__row">
        <span className="console__label">server</span>
        <span className="console__mono">
          {offline ? '— unreachable —' : server ? `${server.eventCount} events · seq ${server.serverSeq}` : '…'}
        </span>
      </div>

      <div className="console__actions">
        <button className="btn btn--primary" disabled={busy || offline || syncState.pushing || syncState.pulling} onClick={() => doSync(sync.push, (r) => `Pushed ${r.pushed} event${r.pushed === 1 ? '' : 's'} to the server`)}>
          {syncState.pushing ? 'Pushing…' : 'Push'}
        </button>
        <button className="btn" disabled={busy || offline || syncState.pushing || syncState.pulling} onClick={() => doSync(sync.pull, (r) => `Pulled ${r.pulled} event${r.pulled === 1 ? '' : 's'} from other devices`)}>
          {syncState.pulling ? 'Pulling…' : 'Pull'}
        </button>
      </div>

      {syncState.error && !offline && (
        <div className="console__error" role="status">{syncState.error}</div>
      )}

      <label className="switch">
        <input
          type="checkbox"
          checked={offline}
          onChange={(e) => { sync.setOffline(e.target.checked); toast(offline ? 'Back online — you can sync again' : 'Offline — edits keep working locally, sync waits', offline ? 'success' : 'info') }}
        />
        <span className="switch__track"><span className="switch__thumb" /></span>
        <span className="switch__label">{offline ? 'Offline (airplane mode)' : 'Online'}</span>
      </label>

      <button className="console__ghost" onClick={onNewDevice}>Simulate a new device…</button>
    </div>
  )
}
