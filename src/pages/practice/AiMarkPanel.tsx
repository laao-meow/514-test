import { useEffect, useRef, useState } from 'react'
import type { ScratchHandle } from '../../components/Scratchpad'
import { db, type Question } from '../../db'
import { PROVIDERS, loadAiSettings, markWithAi, readyProviders, type MarkResult } from '../../lib/aiMarking'

/**
 * Optional AI marking after "Show answer": sends the user's writing (on the question) and the mark scheme
 * to their chosen AI. Never required; hidden when AI marking is Off in Settings.
 */
export function AiMarkPanel({ question, exam, scratch, onScore, onNote }: {
  question: Question
  exam: boolean
  scratch: { current: ScratchHandle | null }
  onScore: (score: number) => void
  /** A one-line summary for the marking card (which stays on screen on phones). */
  onNote: (note: string | undefined) => void
}) {
  const [settings] = useState(loadAiSettings)
  const [state, setState] = useState<{ busy?: boolean; result?: MarkResult; error?: string }>({})
  const started = useRef(false)
  const ready = readyProviders(settings).length > 0
  const noScheme = !question.schemeImageIds.length

  async function run() {
    setState({ busy: true })
    onNote('✨ AI is marking…')
    try {
      if (!scratch.current?.hasWriting()) throw new Error('Write your answer with ✏️ Write first: the AI marks your writing.')
      const work = await scratch.current.exportImage()
      if (!work) throw new Error('Could not read your writing.')
      const scheme = (await db.blobs.bulkGet(question.schemeImageIds)).filter((b) => !!b).map((b) => b!.blob)
      const result = await markWithAi(settings, { work, scheme, exam, marks: question.marks })
      setState({ result })
      if (settings.autoFill) onScore(result.score)
      const mark = exam ? `${result.score}/${question.marks}` : result.score ? 'Correct' : 'Incorrect'
      onNote(`✨ AI: ${mark}. ${result.reason}`)
    } catch (e) {
      setState({ error: (e as Error).message })
      onNote('✨ AI marking failed: see the AI marking box above.')
    }
  }

  // "Always": mark straight away when the answer is shown (only if something was written).
  useEffect(() => {
    if (settings.mode !== 'always' || !ready || noScheme || started.current) return
    started.current = true
    // Started just after this effect so the busy state is set from outside it.
    if (scratch.current?.hasWriting()) queueMicrotask(() => void run())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (settings.mode === 'off' || (exam && question.marks < 1)) return null
  if (!ready) {
    return <p className="muted small center">AI marking is on but no AI is set up yet: add a key in Settings → AI marking.</p>
  }

  const { busy, result, error } = state
  const providerName = result && PROVIDERS.find((p) => p.id === result.provider)!.name
  return (
    <div className="card stack tight ai-mark">
      <div className="row-buttons">
        <h2>AI marking</h2>
        <span className="spacer" />
        {!noScheme && (
          <button className="small" disabled={busy} onClick={run}>
            {busy ? 'Marking…' : result || error ? 'Mark again' : '✨ Mark with AI'}
          </button>
        )}
      </div>
      {noScheme && <p className="muted small">This question has no mark scheme, so it can’t be marked by AI.</p>}
      {result && (
        <div className="stack tight">
          <p>
            <strong>{exam ? `${result.score} / ${question.marks} marks` : result.score ? '✓ Correct' : '✗ Incorrect'}</strong>
            {settings.autoFill ? ' (selected below; change it if you disagree)' : ''}
          </p>
          {result.reason && <p className="small">{result.reason}</p>}
          <p className="muted small">{providerName} · {result.model}. AI can make mistakes: check it against the mark scheme.</p>
        </div>
      )}
      {error && <p className="error small" style={{ whiteSpace: 'pre-line' }}>{error}</p>}
    </div>
  )
}
