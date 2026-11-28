export const LESSONS = [
  { id: 'open-palm', title: 'Open palm', steps: ['open'] },
  { id: 'open-to-fist', title: 'Open to fist', steps: ['open', 'fist'] },
  { id: 'pinch', title: 'Thumb–index pinch', steps: ['pinch'] },
  { id: 'palm-turn', title: 'Palm turn', steps: ['open', 'turn'] },
  { id: 'checkpoint', title: 'Checkpoint', steps: ['open', 'fist', 'pinch', 'open', 'turn'] },
]
const KEY = 'hand-mirror:checkpoints'

export function readProgress() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY))
    if (value?.version === 1 && Array.isArray(value.completed)) {
      const missing = LESSONS.findIndex(lesson => !value.completed.includes(lesson.id))
      return LESSONS.slice(0, missing < 0 ? LESSONS.length : missing).map(lesson => lesson.id)
    }
  } catch {
    // Practice can continue without storage.
  }
  return []
}

export function recordPass(previous, index) {
  if (index !== previous.length || !LESSONS[index]) return previous
  const completed = [...previous, LESSONS[index].id]
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, completed }))
  } catch {
    // Keep the current session's progress.
  }
  return completed
}
