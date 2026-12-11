import { isValidMarks, plural } from '../lib/format'
import { useStoredFlag } from '../lib/storage'
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { SourceViewer, type ShownRegion } from '../components/SourceViewer'
import { db, deleteSource, live, stamp, type Question, type Region } from '../db'
import { cropRegions, forgetSource, importFile } from '../lib/sourceRender'
import { AddToolbar, type Mode } from './add/AddToolbar'
import { DetailsPanel } from './add/DetailsPanel'

const coarsePointer = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

/** The same empty list every render, so memos that depend on it don't recompute while loading. */
const NO_QUESTIONS: Question[] = []

export function AddQuestions() {
  const sources = useLiveQuery(() => db.sources.orderBy('createdAt').reverse().toArray(), []) ?? []
  const questions = useLiveQuery(async () => live(await db.questions.toArray()), []) ?? NO_QUESTIONS

  const [paperId, setPaperId] = useState('')
  const [schemeId, setSchemeId] = useState('')
  const [mode, setMode] = useState<Mode>('question')
  const [questionRegions, setQuestionRegions] = useState<Region[]>([])
  const [schemeRegions, setSchemeRegions] = useState<Region[]>([])
  const [drawOn, setDrawOn] = useState(!coarsePointer)

  const [prefix, setPrefix] = useState('')
  const [prefixTyped, setPrefixTyped] = useState(false)
  const [number, setNumber] = useState('1')
  const [marks, setMarks] = useState('')
  const [subjectId, setSubjectId] = useState('')
  const [subcategoryIds, setSubcategoryIds] = useState<string[]>([])
  // Exam / Non official: remembered between saves (and visits), so a run of questions from one source is quick.
  const [official, setOfficial] = useStoredFlag('qb.addOfficial', false)

  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string }>()

  const paper = sources.find((s) => s.id === paperId)
  const scheme = sources.find((s) => s.id === schemeId)
  const shownSource = mode === 'question' ? paper : scheme

  /** Switch question paper; the paper name follows it unless the user typed their own. */
  const choosePaper = (id: string, name?: string) => {
    setPaperId(id)
    if (name && !prefixTyped) {
      setPrefix(name)
      setNumber('1')
    }
  }

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    setMessage(undefined)
    const errors: string[] = []
    const added = []
    for (const f of Array.from(files)) {
      try {
        added.push(await importFile(f))
      } catch (e) {
        errors.push((e as Error).message)
      }
    }
    setBusy(false)
    // Guess which file is which: names like "…mark scheme…" or "…_ms" are mark schemes.
    const looksLikeScheme = (n: string) => /mark|scheme|(^|[^a-z])ms([^a-z]|$)/i.test(n)
    const schemes = added.filter((s) => looksLikeScheme(s.name))
    const papers = added.filter((s) => !looksLikeScheme(s.name))
    if (added.length === 1) {
      if (mode === 'question') choosePaper(added[0].id, added[0].name)
      else setSchemeId(added[0].id)
    } else {
      if (papers[0]) choosePaper(papers[0].id, papers[0].name)
      if (schemes[0]) setSchemeId(schemes[0].id)
    }
    if (errors.length) setMessage({ kind: 'error', text: errors.join('\n') })
  }

  // Boxes to draw on the currently shown source.
  const shownRegions: ShownRegion[] = useMemo(() => {
    if (!shownSource) return []
    const out: ShownRegion[] = []
    for (const q of questions) {
      const rs = mode === 'question' ? q.questionRegions : q.schemeRegions
      rs.filter((r) => r.sourceId === shownSource.id).forEach((r) => out.push({ ...r, tag: q.label, kind: 'saved' }))
    }
    const mine = mode === 'question' ? questionRegions : schemeRegions
    const setMine = mode === 'question' ? setQuestionRegions : setSchemeRegions
    mine.forEach((r, i) => {
      if (r.sourceId !== shownSource.id) return
      out.push({
        ...r,
        kind: mode,
        tag: `${mode === 'question' ? 'Question' : 'Mark scheme'} ${mine.length > 1 ? `part ${i + 1}` : ''}`.trim(),
        onRemove: () => setMine((list) => list.filter((_, j) => j !== i)),
      })
    })
    return out
  }, [shownSource, questions, mode, questionRegions, schemeRegions])

  const addRegion = (r: Region) => {
    if (mode === 'question') setQuestionRegions((l) => [...l, r])
    else setSchemeRegions((l) => [...l, r])
  }

  const label = [prefix.trim(), number.trim() && `Q${number.trim()}`].filter(Boolean).join(' ')
  const marksNum = Number(marks)
  const problems = [
    !questionRegions.length && 'draw at least one box around the question',
    !schemeRegions.length && 'draw at least one box around the mark scheme',
    official && !isValidMarks(marksNum) && 'enter the total marks',
    !subjectId && 'choose a subject',
    !subcategoryIds.length && 'choose at least one subcategory',
  ].filter(Boolean) as string[]

  const save = async () => {
    if (problems.length) return
    setBusy(true)
    setMessage(undefined)
    try {
      const questionImageIds = await cropRegions(questionRegions)
      const schemeImageIds = await cropRegions(schemeRegions)
      const q: Question = stamp({
        subjectId,
        subcategoryIds,
        label: label || 'Untitled question',
        // Non official questions have no marks (only correct / incorrect).
        marks: official ? marksNum : 0,
        questionImageIds,
        schemeImageIds,
        questionRegions,
        schemeRegions,
        official,
      })
      await db.questions.add(q)
      setQuestionRegions([])
      setSchemeRegions([])
      setMarks('')
      setMode('question')
      const n = Number(number)
      if (Number.isInteger(n)) setNumber(String(n + 1))
      setMessage({ kind: 'ok', text: `Saved “${q.label}” (${official ? plural(q.marks, 'mark') : 'Non official'}).` })
    } catch (e) {
      setMessage({ kind: 'error', text: `Could not save: ${(e as Error).message}` })
    } finally {
      setBusy(false)
    }
  }

  const removeSource = async (id: string) => {
    const s = sources.find((x) => x.id === id)
    if (!s || !confirm(`Remove “${s.name}” from this device? Questions already cropped from it are kept.`)) return
    await deleteSource(s)
    forgetSource(s.id)
    if (paperId === id) setPaperId('')
    if (schemeId === id) setSchemeId('')
    setQuestionRegions((l) => l.filter((r) => r.sourceId !== id))
    setSchemeRegions((l) => l.filter((r) => r.sourceId !== id))
  }

  return (
    <div className="add-layout">
      <section className="add-main">
        <p className="notice small bulk-offer">
          📦 Got a whole stack of papers? Email me at{' '}
          <a href="mailto:514support@gmail.com?subject=514%20bulk%20questions">514support@gmail.com</a>{' '}
          and I’ll happily add them for you in bulk, so you don’t have to crop them one question at a time.
        </p>
        <AddToolbar
          mode={mode}
          onMode={setMode}
          questionBoxes={questionRegions.length}
          schemeBoxes={schemeRegions.length}
          sources={sources}
          chosenFileId={mode === 'question' ? paperId : schemeId}
          onChooseFile={(id) => (mode === 'question' ? choosePaper(id, sources.find((x) => x.id === id)?.name) : setSchemeId(id))}
          busy={busy}
          onUpload={upload}
          canRemove={!!shownSource}
          onRemoveFile={() => shownSource && removeSource(shownSource.id)}
          drawOn={drawOn}
          onToggleDraw={() => setDrawOn((on) => !on)}
        />

        {shownSource ? (
          <SourceViewer
            key={shownSource.id}
            source={shownSource}
            regions={shownRegions}
            drawKind={mode}
            drawEnabled={drawOn}
            onDraw={addRegion}
          />
        ) : (
          <div className="card empty">
            <p>
              {mode === 'question'
                ? 'Upload a past paper or screenshots, then choose the question paper above.'
                : 'Choose the mark scheme file above (upload it if you haven’t yet).'}
            </p>
          </div>
        )}
      </section>

      <DetailsPanel
        prefix={prefix}
        onPrefix={(text) => { setPrefix(text); setPrefixTyped(text !== '') }}
        number={number}
        onNumber={setNumber}
        marks={marks}
        onMarks={setMarks}
        official={official}
        onOfficial={setOfficial}
        subjectId={subjectId}
        subcategoryIds={subcategoryIds}
        onTopics={(subject, subcats) => {
          setSubjectId(subject)
          setSubcategoryIds(subcats)
        }}
        label={label}
        problems={problems}
        busy={busy}
        onSave={save}
        hasBoxes={questionRegions.length > 0 || schemeRegions.length > 0}
        onClearBoxes={() => { setQuestionRegions([]); setSchemeRegions([]); setMode('question') }}
        message={message}
      />
    </div>
  )
}
