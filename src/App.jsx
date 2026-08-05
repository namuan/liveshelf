import { useEffect, useState } from 'react'
import { EventSourcedStore } from './core/store.js'
import { seedEvents } from './data/catalog.js'
import { StoreProvider } from './store-context.jsx'
import { ToastProvider } from './ui/toast.jsx'
import Sidebar from './components/Sidebar.jsx'
import LibraryView from './components/LibraryView.jsx'
import FieldsView from './components/FieldsView.jsx'
import EventLogView from './components/EventLogView.jsx'

export default function App() {
  const [store] = useState(() => new EventSourcedStore())
  const [booted, setBooted] = useState(false)
  const [view, setView] = useState('library')

  useEffect(() => {
    let alive = true
    store.boot({ seed: seedEvents }).then(() => alive && setBooted(true))
    return () => { alive = false }
  }, [store])

  if (!booted) {
    return (
      <div className="boot">
        <div className="boot__disc" aria-hidden="true" />
        <div className="boot__name">LIVESHELF</div>
        <div className="boot__tag">unspooling the event log</div>
      </div>
    )
  }

  if (store.bootError) {
    return (
      <div className="boot">
        <div className="boot__name">LIVESHELF</div>
        <div className="boot__tag">couldn't open the local database</div>
        <pre className="boot__error">{String(store.bootError?.message ?? store.bootError)}</pre>
        <button className="btn btn--primary" onClick={() => window.location.reload()}>Reload</button>
      </div>
    )
  }

  return (
    <StoreProvider value={store}>
      <ToastProvider>
        <div className="app">
          <Sidebar view={view} setView={setView} />
          <main className="main" key={view}>
            {view === 'library' && <LibraryView />}
            {view === 'fields' && <FieldsView />}
            {view === 'events' && <EventLogView />}
          </main>
        </div>
      </ToastProvider>
    </StoreProvider>
  )
}
