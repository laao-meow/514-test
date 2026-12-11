import { bySpecOrder } from '../lib/specPresets'
import { useLiveQuery } from 'dexie-react-hooks'
import { addSubcategory, addSubject, db, live } from '../db'
import { byName } from '../lib/format'

/** A subject dropdown plus toggleable chips for any number of its subcategories. */
export function MultiCategoryPicker({ subjectId, subcategoryIds, onChange, allowCreate = true, emptyHint, optional }: {
  subjectId: string
  subcategoryIds: string[]
  onChange: (subjectId: string, subcategoryIds: string[]) => void
  allowCreate?: boolean
  /** Shown when no subcategory is selected. */
  emptyHint?: string
  /** No subject is fine (e.g. calendar events): the empty choice reads "None". */
  optional?: boolean
}) {
  const subjects = useLiveQuery(async () => live(await db.subjects.toArray()).sort(byName), []) ?? []
  const subcats = useLiveQuery(
    async () => (subjectId ? live(await db.subcategories.where('subjectId').equals(subjectId).toArray()).sort(bySpecOrder) : []),
    [subjectId],
  ) ?? []

  const pickSubject = async (v: string) => {
    if (v === '__new') {
      const name = prompt('New subject name (e.g. Physics)')?.trim()
      if (!name) return
      onChange((await addSubject(name)).id, [])
    } else onChange(v, [])
  }
  const toggle = (id: string) =>
    onChange(subjectId, subcategoryIds.includes(id) ? subcategoryIds.filter((x) => x !== id) : [...subcategoryIds, id])
  const newSubcat = async () => {
    const name = prompt('New subcategory name (e.g. Electricity)')?.trim()
    if (!name) return
    const s = await addSubcategory(subjectId, name)
    onChange(subjectId, [...subcategoryIds, s.id])
  }

  return (
    <div className="stack tight">
      <label>
        <span>Subject{optional ? ' (optional)' : ''}</span>
        <select value={subjectId} onChange={(e) => pickSubject(e.target.value)}>
          <option value="">{optional ? 'None' : 'Choose…'}</option>
          {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          {allowCreate && <option value="__new">+ New subject…</option>}
        </select>
      </label>
      {subjectId && (
        <div className="label-like">
          <span>Subcategories {subcategoryIds.length > 0 && <em>({subcategoryIds.length} selected)</em>}</span>
          <div className="chips">
            {subcats.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`chip-toggle ${subcategoryIds.includes(c.id) ? 'on' : ''}`}
                aria-pressed={subcategoryIds.includes(c.id)}
                onClick={() => toggle(c.id)}
              >
                {subcategoryIds.includes(c.id) ? '✓ ' : ''}{c.name}
              </button>
            ))}
            {allowCreate && <button type="button" className="chip-toggle add" onClick={newSubcat}>+ New</button>}
          </div>
          {!subcats.length && !allowCreate && <p className="muted small">This subject has no subcategories yet.</p>}
          {emptyHint && !subcategoryIds.length && <p className="muted small">{emptyHint}</p>}
        </div>
      )}
    </div>
  )
}
