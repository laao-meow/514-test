import { db, type CalEvent } from '../db'
import { scheduleGoogleSync } from './google'

/** Star or unstar an event (from the day view). */
export async function toggleImportant(e: CalEvent) {
  await db.events.update(e.id, { important: !e.important, gDirty: 1, updatedAt: Date.now() })
  scheduleGoogleSync()
}
