import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { levels, signs } from '../data/curriculum.js'

export const SIGN_XP = 10
export const FIRST_TRY_XP = 5
export const LEVEL_XP = 20
export const CHECKPOINT_XP = 50
export const TWO_STAR_ACCURACY = 0.75
export const THREE_STAR_ACCURACY = 0.90
export const DAILY_GOAL_XP = 30
const ACCURACY_WINDOW = 10

const newLevel = status => ({ status, bestStars: 0, bestAccuracy: 0 })
const initial = () => ({
  levels: Object.fromEntries(levels.map(({ id }) => [id, newLevel(id.startsWith('say-hello-') ? 'available' : 'locked')])),
  signs: {},
  totalXP: 0, playerLevel: 1, streakDays: 0, lastActiveDate: null,
  dailyGoalXP: DAILY_GOAL_XP, todayXP: 0, xpDate: null,
})

function restoreLevels(saved = {}, current) {
  if (!saved['say-hello-3']) {
    const completed = id => saved[id]?.status === 'completed' ? saved[id] : undefined
    saved = {
      ...saved,
      'say-hello-2': completed('say-hello-1'),
      'say-hello-3': completed('say-hello-2'),
      'family-1': completed('include-family-3'),
      'family-2': completed('include-family-3'),
      'family-3': completed('include-family-4'),
      'family-checkpoint': completed('include-family-4'),
    }
  }
  return Object.fromEntries(Object.entries(current).map(([id, fallback]) => [
    id, saved[id] && saved[id].status !== 'locked' ? saved[id] : fallback,
  ]))
}

export function localDay(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, i) => String(part).padStart(i === 0 ? 4 : 2, '0')).join('-')
}

function yesterday(date) {
  return localDay(new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1))
}

function refreshDay(state, date) {
  const today = localDay(date)
  return {
    todayXP: state.xpDate === today ? state.todayXP : 0, xpDate: today,
    streakDays: state.lastActiveDate === today || state.lastActiveDate === yesterday(date) ? state.streakDays : 0,
  }
}

export function xpThreshold(level) {
  return Math.floor(100 * level ** 1.3)
}

export function starsFor(accuracy) {
  return accuracy >= THREE_STAR_ACCURACY ? 3 : accuracy >= TWO_STAR_ACCURACY ? 2 : 1
}

function withXP(state, amount, date) {
  const day = refreshDay(state, date)
  const totalXP = state.totalXP + amount
  let playerLevel = state.playerLevel
  while (totalXP >= xpThreshold(playerLevel + 1)) playerLevel++
  return { ...day, totalXP, playerLevel, todayXP: day.todayXP + amount }
}

export const useProgress = create(persist((set, get) => ({
  ...initial(),
  syncDay: (date = new Date()) => set(refreshDay(get(), date)),
  recordAttempt(signId, passed, firstTry, date = new Date()) {
    if (!signs[signId]) return 0
    const state = get()
    const old = state.signs[signId] ?? { attempts: 0, passes: 0, recent: [] }
    const recent = [...old.recent, Boolean(passed)].slice(-ACCURACY_WINDOW)
    const xp = passed ? SIGN_XP + (firstTry ? FIRST_TRY_XP : 0) : 0
    set({
      ...withXP(state, xp, date),
      signs: { ...state.signs, [signId]: {
        attempts: old.attempts + 1, passes: old.passes + Number(passed),
        rollingAccuracy: recent.filter(Boolean).length / recent.length,
        recent, lastPracticed: date.toISOString(),
      } },
    })
    return xp
  },
  finishLevel(id, accuracy, date = new Date()) {
    const state = get()
    const index = levels.findIndex(level => level.id === id)
    const previous = state.levels[id]
    if (index < 0 || !previous || previous.status === 'locked') return null
    const stars = starsFor(accuracy)
    const bonus = LEVEL_XP + (levels[index].type === 'checkpoint' ? CHECKPOINT_XP : 0)
    const day = localDay(date)
    const xp = withXP(state, bonus, date)
    const streakDays = state.lastActiveDate === day ? state.streakDays
      : state.lastActiveDate === yesterday(date) ? state.streakDays + 1 : 1
    const next = levels[index + 1]?.id
    const updated = { ...state.levels, [id]: { status: 'completed',
      bestStars: Math.max(stars, previous.bestStars), bestAccuracy: Math.max(accuracy, previous.bestAccuracy) } }
    if (next && updated[next].status === 'locked') updated[next] = newLevel('available')
    set({ ...xp, streakDays, lastActiveDate: day, levels: updated })
    return { accuracy, stars, bonus, streakDays, streakChanged: state.lastActiveDate !== day }
  },
  reset: () => set(initial()),
  addXP: (amount) => set(withXP(get(), amount, new Date())),
  unlockAll: () => set({ levels: Object.fromEntries(Object.entries(get().levels).map(([id, info]) =>
    [id, { ...info, status: info.status === 'completed' ? 'completed' : 'available' }])) }),
}), {
  name: 'hand-mirror:curriculum',
  storage: createJSONStorage(() => localStorage),
  merge: (saved, current) => ({
    ...current, ...saved,
    levels: restoreLevels(saved?.levels, current.levels),
  }),
}))
