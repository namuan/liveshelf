import { afterEach, describe, expect, it, vi } from 'vitest'
import { getState, setOffline, subscribe } from '../src/core/sync.js'

afterEach(() => {
  setOffline(false)
})

describe('sync state subscriptions', () => {
  it('publishes a new snapshot when the offline state changes', () => {
    const before = getState()
    const snapshots = []
    const unsubscribe = subscribe(() => snapshots.push(getState()))

    setOffline(true)
    unsubscribe()

    expect(snapshots).toHaveLength(1)
    expect(snapshots[0]).toMatchObject({ offline: true, error: null })
    expect(snapshots[0]).not.toBe(before)
    expect(getState()).toBe(snapshots[0])
  })

  it('stops notifying listeners after unsubscribe', () => {
    const listener = vi.fn()
    const unsubscribe = subscribe(listener)

    unsubscribe()
    setOffline(true)

    expect(listener).not.toHaveBeenCalled()
  })
})
