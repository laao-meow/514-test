import { plural } from '../lib/format'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { db, live, requestPersistentStorage } from '../db'
import { importPack, openPack, packStatus, type OpenPack } from '../lib/questionPack'
import { byName } from '../lib/format'
import { Modal } from './Modal'

/** Pick a question pack file and add its questions (with topics) to a subject. */
export function ImportPack({ onClose }: { onClose: () => void }) {
  const subjects = useLiveQuery(async () => live(await db.subjects.toArray()).sort(byName), []) ?? []
  const [pack, setPack] = useState<OpenPack>()
  const [already, setAlready] = useState(0)
  const [error, setError] = useState<string>()
  const [subjectId, setSubjectId] = useState('')
  const [progress, setProgress] = useState<{ done: number; total: number }>()
  const [result, setResult] = useState<string>()

  const matching = pack && subjects.find((s) => s.name.trim().toLowerCase() === pack.index.subject.toLowerCase())
  const target = subjectId || matching?.id || '__new'
  const busy = !!progress && !result

  useEffect(() => {
    if (!pack) return
    void packStatus(pack).then((s) => setAlready(s.already))
  }, [pack])

  const choose = async (file?: File) => {
    setError(undefined)
    setPack(undefined)
    if (!file) return
    try {
      setPack(await openPack(file))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const run = async () => {
    if (!pack) return
    setError(undefined)
    requestPersistentStorage()
    try {
      const r = await importPack(
        pack,
        target === '__new' ? { newSubjectName: pack.index.subject } : { subjectId: target },
        (done, total) => setProgress({ done, total }),
      )
      const name = subjects.find((s) => s.id === r.subjectId)?.name ?? pack.index.subject
      setResult(
        `Added ${plural(r.added, 'question')} to ${name}` +
          (r.skipped ? ` (${r.skipped} were already there, so they were skipped).` : '.') +
          (r.retagged ? ` Added missing topics to ${plural(r.retagged, 'question')} you already had.` : ''),
      )
    } catch (e) {
      setError(`The import stopped: ${(e as Error).message}. Everything added so far is saved; press Import again to carry on.`)
      setProgress(undefined)
    }
  }

  const total = pack?.index.questions.length ?? 0
  const toAdd = total - already

  return (
    <Modal title="Import a question pack" onClose={() => !busy && onClose()}>
      {result ? (
        <>
          <p className="success">{result}</p>
          <p className="muted small">If you're signed in, they'll sync to your other devices in the next few minutes. Keep the app open until the sync badge says it's done.</p>
          <button className="primary" onClick={onClose}>Done</button>
        </>
      ) : (
        <>
          <label>
            <span>Question pack file</span>
            <input type="file" accept=".qbpack" disabled={busy} onChange={(e) => choose(e.target.files?.[0])} />
          </label>
          {pack && (
            <>
              <div className="pack-info">
                <strong>{pack.index.name}</strong>
                <p className="muted small">
                  {total} {pack.index.official === false ? 'Non official' : 'Exam'} questions · {pack.index.topics.length} topics
                  {already > 0 && ` · ${already} already in your bank`}
                </p>
              </div>
              <label>
                <span>Add to subject</span>
                <select value={target} disabled={busy} onChange={(e) => setSubjectId(e.target.value)}>
                  {!matching && <option value="__new">New subject: {pack.index.subject}</option>}
                  {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              <p className="muted small">Topics are matched to this subject's subcategories by name or spec number; any that are missing are added. Questions you already have get any of the pack's topics they're missing (none are removed).</p>
              {progress && (
                <div className="stack tight">
                  <div className="progress"><span style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} /></div>
                  <p className="muted small">Imported {progress.done} of {progress.total}… keep this page open.</p>
                </div>
              )}
              <button className="primary" disabled={busy || total === 0} onClick={run}>
                {busy ? 'Importing…' : toAdd === 0 ? 'All imported: update their topics' : `Import ${plural(toAdd, 'question')}`}
              </button>
            </>
          )}
          {error && <p className="error">{error}</p>}
        </>
      )}
    </Modal>
  )
}
