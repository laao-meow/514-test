import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { MultiCategoryPicker } from '../../components/MultiCategoryPicker'
import { uid } from '../../db'
import { START_EF, fdb, saveImage, type Card } from '../../lib/flashcards'
import { FlashImage } from './FlashImage'

type Side = { text: string; image?: string }

/** Add a new card (keeps the subject and topics for the next one) or edit one. */
export function CardEditor({ card, subjectId, subcategoryIds, onClose }: {
  card?: Card
  subjectId: string
  subcategoryIds: string[]
  onClose: () => void
}) {
  const [subject, setSubject] = useState(card?.subjectId ?? subjectId)
  const [topics, setTopics] = useState(card?.subcategoryIds ?? subcategoryIds)
  const [front, setFront] = useState<Side>({ text: card?.front ?? '', image: card?.frontImage })
  const [back, setBack] = useState<Side>({ text: card?.back ?? '', image: card?.backImage })
  const [saved, setSaved] = useState(0)
  const [busy, setBusy] = useState(false)

  const filled = (s: Side) => !!s.text.trim() || !!s.image
  const problem = !subject ? 'Choose a subject.' : !topics.length ? 'Pick at least one topic.'
    : !filled(front) ? 'Add a question (text or a picture).' : !filled(back) ? 'Add an answer (text or a picture).' : ''

  const save = async (another: boolean) => {
    if (problem || busy) return
    setBusy(true)
    const now = Date.now()
    const data = { subjectId: subject, subcategoryIds: topics, front: front.text.trim(), frontImage: front.image, back: back.text.trim(), backImage: back.image, updatedAt: now }
    if (card) {
      // Pictures taken off the card are deleted.
      const gone = [card.frontImage, card.backImage].filter((x) => x && x !== front.image && x !== back.image) as string[]
      await fdb.cards.update(card.id, data)
      if (gone.length) await fdb.images.bulkDelete(gone)
    } else {
      await fdb.cards.add({ id: uid(), ...data, ef: START_EF, reps: 0, interval: 0, due: 0, createdAt: now })
    }
    setBusy(false)
    if (another) {
      setFront({ text: '' })
      setBack({ text: '' })
      setSaved((n) => n + 1)
    } else onClose()
  }

  // Closing without saving: delete pictures that were added but never saved.
  const close = () => {
    const kept = new Set([card?.frontImage, card?.backImage])
    const orphans = [front.image, back.image].filter((x) => x && !kept.has(x)) as string[]
    if (orphans.length) void fdb.images.bulkDelete(orphans)
    onClose()
  }

  return (
    <Modal title={card ? 'Edit flashcard' : 'New flashcard'} onClose={close} wide>
      <div className="stack">
        <MultiCategoryPicker subjectId={subject} subcategoryIds={topics} allowCreate={false}
          onChange={(s, t) => { setSubject(s); setTopics(t) }} emptyHint="Pick the topic(s) this card tests." />
        <SideEditor label="Question" side={front} onChange={setFront} original={[card?.frontImage, card?.backImage]} />
        <SideEditor label="Answer" side={back} onChange={setBack} original={[card?.frontImage, card?.backImage]} />
        {problem && <p className="muted small">{problem}</p>}
        {saved > 0 && <p className="ok-text small">✓ Saved {saved} {saved === 1 ? 'card' : 'cards'}. Add the next one.</p>}
        <div className="row-buttons">
          <span className="spacer" />
          <button className="ghost" onClick={close}>{saved && !card ? 'Done' : 'Cancel'}</button>
          {!card && <button disabled={!!problem || busy} onClick={() => save(true)}>Save and add another</button>}
          <button className="primary" disabled={!!problem || busy} onClick={() => save(false)}>Save</button>
        </div>
      </div>
    </Modal>
  )
}

function SideEditor({ label, side, onChange, original }: { label: string; side: Side; onChange: (s: Side) => void; original: (string | undefined)[] }) {
  const pick = async (file?: File) => {
    if (!file) return
    const old = side.image
    onChange({ ...side, image: await saveImage(file) })
    // A replaced picture that was never saved on the card can go straight away.
    if (old && !original.includes(old)) void fdb.images.delete(old)
  }
  const removeImage = () => {
    if (side.image && !original.includes(side.image)) void fdb.images.delete(side.image)
    onChange({ ...side, image: undefined })
  }
  return (
    <div className="flash-side-edit">
      <label>
        <span>{label}</span>
        <textarea rows={3} value={side.text} placeholder={`${label} text (optional if you add a picture)`}
          onChange={(e) => onChange({ ...side, text: e.target.value })}
          onPaste={(e) => {
            const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'))
            if (file) { e.preventDefault(); void pick(file) }
          }} />
      </label>
      {side.image && (
        <div className="flash-img-wrap">
          <FlashImage id={side.image} alt={`${label} picture`} />
          <button className="ghost small" onClick={removeImage}>Remove picture</button>
        </div>
      )}
      <label className="btn small flash-pic-btn">
        🖼 {side.image ? 'Change picture' : 'Add picture'}
        <input type="file" accept="image/*" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
      </label>
    </div>
  )
}
