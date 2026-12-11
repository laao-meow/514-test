import { byName } from '../lib/format'
import { bySpecOrder } from '../lib/specPresets'
import { useLiveQuery } from 'dexie-react-hooks'
import { addSubcategory, addSubject, db, live } from '../db'

/** Subject + subcategory dropdowns, each with a "+ New…" option. */
export function CategoryPicker({ subjectId, subcategoryId, onChange, allowAll }: {
  subjectId: string
  subcategoryId: string
  onChange: (subjectId: string, subcategoryId: string) => void
  /** Show "All subjects"/"All subcategories" (empty string) options, for filters. */
  allowAll?: boolean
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
      const s = await addSubject(name)
      onChange(s.id, '')
    } else onChange(v, '')
  }
  const pickSubcat = async (v: string) => {
    if (v === '__new') {
      const name = prompt('New subcategory name (e.g. Electricity)')?.trim()
      if (!name) return
      const s = await addSubcategory(subjectId, name)
      onChange(subjectId, s.id)
    } else onChange(subjectId, v)
  }

  return (
    <div className="picker">
      <label>
        <span>Subject</span>
        <select value={subjectId} onChange={(e) => pickSubject(e.target.value)}>
          <option value="">{allowAll ? 'All subjects' : 'Choose…'}</option>
          {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          {!allowAll && <option value="__new">+ New subject…</option>}
        </select>
      </label>
      <label>
        <span>Subcategory</span>
        <select value={subcategoryId} disabled={!subjectId} onChange={(e) => pickSubcat(e.target.value)}>
          <option value="">{allowAll ? 'All subcategories' : 'Choose…'}</option>
          {subcats.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          {!allowAll && subjectId && <option value="__new">+ New subcategory…</option>}
        </select>
      </label>
    </div>
  )
}
