import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { addSubcategory, addSubject, db, live } from '../db'
import { SPEC_PRESETS } from '../lib/specPresets'
import { byName } from '../lib/format'
import { Modal } from './Modal'

/** Add many subcategories at once: from a built-in exam spec, or a pasted list (one per line). */
export function BulkAddSubcats({ onClose }: { onClose: () => void }) {
  const subjects = useLiveQuery(async () => live(await db.subjects.toArray()).sort(byName), []) ?? []
  const [source, setSource] = useState<string>(SPEC_PRESETS[0].id)
  const [text, setText] = useState('')
  const preset = SPEC_PRESETS.find((p) => p.id === source)
  const matching = preset && subjects.find((s) => s.name.trim().toLowerCase() === preset.subject.toLowerCase())
  const [subjectId, setSubjectId] = useState<string>('')
  const target = subjectId || matching?.id || (preset ? '__new' : '')
  const [done, setDone] = useState<string>()
  const [busy, setBusy] = useState(false)

  const lines = preset
    ? preset.topics
    : text.split('\n').map((l) => l.replace(/^[\s•\-*]+/, '').trim()).filter(Boolean)

  const existing = useLiveQuery(
    async () => (target && target !== '__new' ? live(await db.subcategories.where('subjectId').equals(target).toArray()) : []),
    [target],
  ) ?? []
  const have = new Set(existing.map((c) => c.name.trim().toLowerCase()))
  const toAdd = [...new Set(lines)].filter((l) => !have.has(l.toLowerCase()))

  const add = async () => {
    setBusy(true)
    let sid = target
    if (sid === '__new') sid = (await addSubject(preset?.subject ?? 'New subject')).id
    for (const name of toAdd) await addSubcategory(sid, name)
    setBusy(false)
    const subjectName = subjects.find((s) => s.id === sid)?.name ?? preset?.subject
    setDone(`Added ${toAdd.length} subcategor${toAdd.length === 1 ? 'y' : 'ies'} to ${subjectName}.`)
  }

  return (
    <Modal title="Add many subcategories" onClose={onClose}>
      {done ? (
        <>
          <p className="success">{done}</p>
          <button className="primary" onClick={onClose}>Done</button>
        </>
      ) : (
        <>
          <label>
            <span>From</span>
            <select value={source} onChange={(e) => { setSource(e.target.value); setSubjectId('') }}>
              {SPEC_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name}: {p.topics.length} topics</option>)}
              <option value="paste">Paste my own list…</option>
            </select>
          </label>
          {!preset && (
            <label>
              <span>One subcategory per line</span>
              <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={'3.1.1 Particles\n3.1.2 Waves'} />
            </label>
          )}
          <label>
            <span>Add to subject</span>
            <select value={target} onChange={(e) => setSubjectId(e.target.value)}>
              {!preset && <option value="">Choose…</option>}
              {preset && !matching && <option value="__new">New subject: {preset.subject}</option>}
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          {lines.length > 0 && (
            <div className="bulk-preview">
              <p className="muted small">
                {toAdd.length} to add{lines.length - toAdd.length > 0 ? ` · ${lines.length - toAdd.length} already there (skipped)` : ''}
              </p>
              <ul>{toAdd.map((l) => <li key={l}>{l}</li>)}</ul>
            </div>
          )}
          <button className="primary" disabled={busy || !target || !toAdd.length} onClick={add}>
            {busy ? 'Adding…' : `Add ${toAdd.length} subcategor${toAdd.length === 1 ? 'y' : 'ies'}`}
          </button>
        </>
      )}
    </Modal>
  )
}
