import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

const LINES = {
  wave: "Hi, I'm Mira! Let's learn to sign.",
  celebrate: 'You did it!',
  think: 'This unlocks after the checkpoint.',
}
let sequence = 0

export const useMira = create(persist((set, get) => ({
  enabled: true,
  event: null,
  toggle() {
    set(state => ({ enabled: !state.enabled, event: null }))
  },
  show(gesture, route, message = LINES[gesture]) {
    if (get().enabled && message) set({ event: { id: ++sequence, gesture, route, message } })
  },
  dismiss(event) {
    if (!event || event === get().event) set({ event: null })
  },
}), {
  name: 'hand-mirror:mira',
  storage: createJSONStorage(() => localStorage),
  partialize: ({ enabled }) => ({ enabled }),
}))

const misses = new Map()

export function recordMiraAttempt(signId, passed, tip, path = '/practice') {
  if (passed) {
    misses.delete(signId)
    return
  }
  const count = (misses.get(signId) ?? 0) + 1
  misses.set(signId, count)
  if (count === 2) useMira.getState().show('encourage', path, tip)
}
