import {
  createContext, useContext, useEffect, useRef, useState,
} from 'react'
import { inferTables } from './core/store.js'
import * as idb from './core/idb.js'

const StoreContext = createContext(null)

export const StoreProvider = StoreContext.Provider

export function useStore() {
  return useContext(StoreContext)
}

/**
 * Reactive SQLite query. Re-runs only when a commit touches one of the
 * tables this query reads. `tables` is inferred from the SQL by default.
 */
export function useQuery(sql, params = [], tables = inferTables(sql)) {
  const store = useStore()
  const paramsRef = useRef(params)
  paramsRef.current = params
  const [result, setResult] = useState(() => store.query(sql, params))
  const tablesKey = tables.join('|')

  useEffect(() => {
    setResult(store.query(sql, paramsRef.current))
    const unsub = store.subscribe((affected) => {
      if (affected && !affected.some((t) => tables.includes(t))) return
      setResult(store.query(sql, paramsRef.current))
    })
    return unsub
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, sql, tablesKey])

  return result
}

/**
 * Load the raw event log (IndexedDB) whenever the store version bumps.
 * Returns events newest-first plus a few derived counts.
 */
export function useEvents() {
  const store = useStore()
  const [state, setState] = useState({ events: [], pending: 0 })

  useEffect(() => {
    let alive = true
    const load = async () => {
      const all = await idb.getAllEvents()
      if (!alive) return
      all.sort((a, b) => b.seq - a.seq)
      setState({ events: all, pending: all.filter((e) => !e.serverSeq).length })
    }
    load()
    const unsub = store.subscribe(() => load())
    return () => {
      alive = false
      unsub()
    }
  }, [store])

  return state
}
