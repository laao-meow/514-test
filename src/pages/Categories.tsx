import { plural } from '../lib/format'
import { bySpecOrder } from '../lib/specPresets'
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { BulkAddSubcats } from '../components/BulkAddSubcats'
import { ImportPack } from '../components/ImportPack'
import { byName } from '../lib/format'
import { SUBJECT_COLORS, addSubcategory, addSubject, countQuestions, db, live, updateRecord, type Subject } from '../db'

export function Categories() {
  const [bulk, setBulk] = useState(false)
  const [importing, setImporting] = useState(false)
  // Subjects start collapsed each visit; tap a name to open it.
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggle = (id: string) => setOpen((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next })
  const subjects = useLiveQuery(async () => live(await db.subjects.toArray()).sort(byName), [])
  const subcats = useLiveQuery(async () => live(await db.subcategories.toArray()).sort(bySpecOrder), []) ?? []
  const counts = useLiveQuery(async () => {
    // Question count per subject and per topic id.
    const countById = new Map<string, number>()
    for (const q of live(await db.questions.toArray())) {
      countById.set(q.subjectId, (countById.get(q.subjectId) ?? 0) + 1)
      for (const topicId of q.subcategoryIds) countById.set(topicId, (countById.get(topicId) ?? 0) + 1)
    }
    return countById
  }, []) ?? new Map<string, number>()

  const newSubject = async () => {
    const name = prompt('New subject name (e.g. Chemistry)')?.trim()
    if (name) await addSubject(name)
  }
  const rename = async (table: 'subjects' | 'subcategories', id: string, old: string) => {
    const name = prompt('Rename to', old)?.trim()
    if (name && name !== old) await updateRecord(table, id, { name })
  }
  const removeSubject = async (s: Subject) => {
    const n = await countQuestions({ subjectId: s.id })
    if (n) return alert(`“${s.name}” still has ${plural(n, 'question')}. Move or delete them in the Library first.`)
    if (!confirm(`Delete the subject “${s.name}” and its subcategories?`)) return
    await updateRecord('subjects', s.id, { deleted: 1 })
    for (const c of subcats.filter((c) => c.subjectId === s.id)) await updateRecord('subcategories', c.id, { deleted: 1 })
  }
  const removeSubcat = async (id: string, name: string) => {
    const tagged = live(await db.questions.where('subcategoryIds').equals(id).toArray())
    const onlyTag = tagged.filter((q) => q.subcategoryIds.length === 1).length
    if (onlyTag)
      return alert(`${onlyTag} question${onlyTag === 1 ? ' has' : 's have'} “${name}” as their only subcategory. Re-tag or delete them in the Library first.`)
    const extra = tagged.length ? ` It will be removed from ${plural(tagged.length, 'question')} that also have other subcategories.` : ''
    if (!confirm(`Delete the subcategory “${name}”?${extra}`)) return
    for (const q of tagged) await updateRecord('questions', q.id, { subcategoryIds: q.subcategoryIds.filter((x) => x !== id) })
    await updateRecord('subcategories', id, { deleted: 1 })
  }

  return (
    <div className="stack">
      <div className="row-buttons">
        <h1>Subjects</h1>
        <span className="spacer" />
        <button onClick={() => setImporting(true)}>Import question pack</button>
        <button onClick={() => setBulk(true)}>Add from exam spec / list</button>
        <button className="primary" onClick={newSubject}>+ New subject</button>
      </div>
      {bulk && <BulkAddSubcats onClose={() => setBulk(false)} />}
      {importing && <ImportPack onClose={() => setImporting(false)} />}
      {subjects && !subjects.length && <div className="card empty"><p>Create a subject (e.g. Physics), then add subcategories inside it (e.g. Electricity).</p></div>}
      {subjects?.map((s) => {
        const mine = subcats.filter((c) => c.subjectId === s.id)
        const isOpen = open.has(s.id)
        return (
        <div key={s.id} className={`card subject-card ${isOpen ? 'open' : 'collapsed'}`} style={{ '--c': s.color } as React.CSSProperties}>
          <div className="row-buttons">
            <button className="subject-toggle" aria-expanded={isOpen} onClick={() => toggle(s.id)}>
              <span className="caret" aria-hidden>{isOpen ? '▾' : '▸'}</span>
              <span className="dot" />
              <h2>{s.name}</h2>
              <span className="muted small">{counts.get(s.id) ?? 0} questions · {mine.length} subcategories</span>
            </button>
            <span className="spacer" />
            <select
              aria-label="Colour"
              className="color-select"
              value={s.color}
              onChange={(e) => updateRecord('subjects', s.id, { color: e.target.value })}
              style={{ background: s.color }}
            >
              {SUBJECT_COLORS.map((c) => <option key={c} value={c} style={{ background: c }}>■</option>)}
            </select>
            <button className="ghost small" onClick={() => rename('subjects', s.id, s.name)}>Rename</button>
            <button className="ghost small danger" onClick={() => removeSubject(s)}>Delete</button>
          </div>
          {isOpen && <>
          <ul className="subcats">
            {mine.map((c) => (
              <li key={c.id}>
                <span>{c.name}</span>
                <span className="muted small">{counts.get(c.id) ?? 0}</span>
                <span className="spacer" />
                <button className="ghost small" onClick={() => rename('subcategories', c.id, c.name)}>Rename</button>
                <button className="ghost small danger" onClick={() => removeSubcat(c.id, c.name)}>Delete</button>
              </li>
            ))}
          </ul>
          <button className="small" onClick={async () => {
            const name = prompt(`New subcategory in ${s.name}`)?.trim()
            if (name) await addSubcategory(s.id, name)
          }}>+ Add subcategory</button>
          </>}
        </div>
        )
      })}
    </div>
  )
}
