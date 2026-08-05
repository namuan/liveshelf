import { useState } from 'react'
import { useQuery, useStore } from '../store-context.jsx'
import { fieldDefine, fieldRemove } from '../core/events.js'
import { useToast } from '../ui/toast.jsx'

const FIELD_TYPES = [
  { key: 'text', label: 'Text' },
  { key: 'number', label: 'Number' },
  { key: 'rating', label: 'Rating ★ 1–5' },
  { key: 'boolean', label: 'Yes / No' },
]

export default function FieldsView() {
  const store = useStore()
  const toast = useToast()
  const fields = useQuery(`SELECT * FROM fields ORDER BY created_at`)
  const usage = useQuery(
    `SELECT f.id, COUNT(fv.track_id) AS used FROM fields f
     LEFT JOIN field_values fv ON fv.field_id = f.id
     GROUP BY f.id`,
  )
  const usageMap = new Map(usage.map((u) => [u.id, u.used]))

  const [name, setName] = useState('')
  const [type, setType] = useState('text')
  const [editing, setEditing] = useState(false)

  const create = () => {
    const clean = name.trim()
    if (!clean) return
    const id = `fld-${globalThis.crypto?.randomUUID?.().slice(0, 8) ?? Math.random().toString(36).slice(2, 10)}`
    store.commit(fieldDefine(id, clean, type))
    toast(`Defined field “${clean}” — it now exists as an event in your log`, 'success')
    setName('')
    setType('text')
    setEditing(false)
  }

  const remove = (f) => {
    if (!window.confirm(`Delete the “${f.name}” field and every value set on it? (A field.remove event is appended — history is never erased.)`)) return
    store.commit(fieldRemove(f.id))
    toast(`Deleted field “${f.name}”`, 'info')
  }

  return (
    <div className="page">
      <header className="page__head">
        <div>
          <h1 className="page__title">Meta-schema</h1>
          <p className="page__sub">
            The transcript’s “meta schema layer that’s expressed in the app by the end user and not by the developer.”
            Define a field, and it appears everywhere in the library instantly.
          </p>
        </div>
        <button className="btn btn--primary" onClick={() => setEditing(!editing)}>
          {editing ? 'Cancel' : 'New field'}
        </button>
      </header>

      {editing && (
        <div className="panel">
          <label className="field__name">Field name</label>
          <input
            className="input input--block"
            placeholder="e.g. BPM, Mood, Where I heard it…"
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') create() }}
          />
          <label className="field__name">Value type</label>
          <div className="type-picker">
            {FIELD_TYPES.map((t) => (
              <button
                key={t.key}
                className={`chip ${type === t.key ? 'chip--active' : ''}`}
                onClick={() => setType(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button className="btn btn--primary" onClick={create} disabled={!name.trim()}>
            Define field
          </button>
        </div>
      )}

      <div className="fields-list">
        {fields.length === 0 && (
          <div className="empty">
            <p>No fields yet. The developer didn’t decide your schema — you do.</p>
          </div>
        )}
        {fields.map((f) => (
          <div className="field-card" key={f.id}>
            <div className="field-card__body">
              <div className="field-card__name">{f.name}</div>
              <div className="field-card__meta">
                <span className="source" data-source={f.type}>{f.type}</span>
                <span>{usageMap.get(f.id) ?? 0} track{usageMap.get(f.id) === 1 ? '' : 's'} have a value</span>
                <span className="mono">{f.id}</span>
              </div>
            </div>
            <button className="btn btn--ghost" onClick={() => remove(f)}>Delete</button>
          </div>
        ))}
      </div>
    </div>
  )
}
