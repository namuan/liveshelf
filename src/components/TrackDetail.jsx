import { useState } from 'react'
import { useQuery, useEvents, useStore } from '../store-context.jsx'
import { fieldSet, tagAdd, tagRemove, noteSet } from '../core/events.js'

const RATING_MAX = 5

export default function TrackDetail({ track, onClose, fmtDate }) {
  const store = useStore()
  const fields = useQuery(`SELECT * FROM fields ORDER BY created_at`)
  const values = useQuery(
    `SELECT fv.field_id, fv.value, f.name, f.type FROM field_values fv
     JOIN fields f ON f.id = fv.field_id
     WHERE fv.track_id = ?`,
    [track.id],
  )
  const tags = useQuery(`SELECT tag FROM tags WHERE track_id = ? AND removed_ts IS NULL ORDER BY tag COLLATE NOCASE`, [track.id])
  const note = useQuery(`SELECT content, created_at FROM notes WHERE track_id = ?`, [track.id])
  const { events } = useEvents()

  const valueMap = new Map(values.map((v) => [v.field_id, v]))
  const [newTag, setNewTag] = useState('')

  const trackEvents = events.filter((e) => {
    const p = e.payload
    if (e.type === 'catalog.import') return (p.tracks ?? []).some((t) => t.id === track.id)
    return p.trackId === track.id
  })

  const setValue = (fieldId, value) => {
    const existing = valueMap.get(fieldId)
    if (existing && existing.value === String(value)) return
    store.commit(fieldSet(track.id, fieldId, value))
  }

  const addTag = () => {
    const t = newTag.trim()
    if (!t) return
    store.commit(tagAdd(track.id, t))
    setNewTag('')
  }

  return (
    <div className="detail">
      <div className="detail__grid">
        <section className="detail__col">
          <h3 className="detail__h">Your fields</h3>
          <p className="detail__note">This schema is defined by <em>you</em> in the meta-schema view — the app renders each field by its type.</p>

          <div className="detail__fields">
            {fields.length === 0 && <p className="muted">No fields yet. Define some in the meta-schema view.</p>}

            {fields.map((f) => {
              const current = valueMap.get(f.id)
              const v = current?.value ?? ''
              return (
                <div className="field" key={f.id}>
                  <span className="field__name">{f.name}<span className="field__type">· {f.type}</span></span>

                  {f.type === 'rating' ? (
                    <div className="stars" role="radiogroup" aria-label={f.name}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          role="radio"
                          aria-checked={Number(v) >= n}
                          className={`star ${Number(v) >= n ? 'star--on' : ''}`}
                          onClick={() => setValue(f.id, String(n))}
                        >
                          ★
                        </button>
                      ))}
                      {v ? <span className="field__saved">{Number(v)}/5</span> : <span className="field__saved muted">unrated</span>}
                    </div>
                  ) : f.type === 'boolean' ? (
                    <label className="mini-toggle">
                      <input type="checkbox" checked={v === 'true'} onChange={(e) => setValue(f.id, String(e.target.checked))} />
                      {v === 'true' ? 'yes' : 'no'}
                    </label>
                  ) : f.type === 'number' ? (
                    <input
                      className="input input--inline"
                      type="number"
                      defaultValue={v}
                      placeholder="—"
                      onBlur={(e) => e.target.value !== '' && setValue(f.id, e.target.value)}
                    />
                  ) : (
                    <input
                      className="input input--inline"
                      defaultValue={v}
                      placeholder="—"
                      onBlur={(e) => e.target.value !== '' && setValue(f.id, e.target.value)}
                    />
                  )}
                </div>
              )
            })}
          </div>

          <h3 className="detail__h">Tags</h3>
          <div className="tag-editor">
            {tags.map((t) => (
              <span key={t.tag} className="tag">
                {t.tag}
                <button className="tag__x" onClick={() => store.commit(tagRemove(track.id, t.tag))} aria-label={`remove ${t.tag}`}>×</button>
              </span>
            ))}
            {tags.length === 0 && <span className="muted">no tags yet</span>}
            <input
              className="input tag-editor__input"
              placeholder="add a tag, Enter to commit"
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') addTag() }}
            />
          </div>

          <h3 className="detail__h">Note</h3>
          <textarea
            className="input textarea"
            rows={3}
            defaultValue={note[0]?.content ?? ''}
            placeholder="Free-form thoughts about this track…"
            onBlur={(e) => {
              if (e.target.value.trim() === (note[0]?.content ?? '').trim()) return
              store.commit(noteSet(track.id, e.target.value))
            }}
          />
        </section>

        <section className="detail__col">
          <h3 className="detail__h">Paper trail for this track</h3>
          <p className="detail__note">Every change is an append-only event. This list is the raw log filtered to this track.</p>
          <ul className="trail">
            {trackEvents.slice(0, 12).map((e) => (
              <li key={e.id} className="trail__item">
                <span className={`type-dot type-dot--${e.type.replace(/\./g, '-')}`} />
                <span className="trail__type">{e.type}</span>
                <span className="trail__meta">seq {e.seq}{e.serverSeq ? ` · server ${e.serverSeq}` : ' · unsynced'}</span>
                <span className="trail__when">{fmtDate(e.ts)}</span>
              </li>
            ))}
            {trackEvents.length === 0 && <li className="muted">no events yet — imported tracks get one <em>catalog.import</em> event.</li>}
          </ul>

          <h3 className="detail__h">Source record</h3>
          <dl className="meta-list">
            <dt>source</dt><dd>{track.source}</dd>
            <dt>source id</dt><dd className="mono">{track.source === 'local' ? '—' : track.source}:{track.source === 'local' ? '' : track.id}</dd>
            <dt>album</dt><dd>{track.album ?? '—'}</dd>
            <dt>duration</dt><dd>{Math.round((track.duration_ms ?? 0) / 1000)}s</dd>
            <dt>status</dt><dd>{track.tombstoned ? 'tombstoned — source delisted, your data survives' : 'active'}</dd>
          </dl>

          <button className="btn btn--ghost btn--block" onClick={onClose}>Close</button>
        </section>
      </div>
    </div>
  )
}
