const definitions = [
  { id: 'hello', title: 'Hello!', subtitle: 'Greetings', accent: '#3fae5a', icon: 'wave',
    groups: [['Hello', 'Goodbye', 'Please'], ['Thank you', 'Sorry', 'Nice to meet you']] },
  { id: 'numbers', title: 'Numbers 1–10', subtitle: 'Counting', accent: '#408fa7', icon: 'numbers',
    groups: [['One', 'Two', 'Three'], ['Four', 'Five', 'Six'], ['Seven', 'Eight', 'Nine', 'Ten']] },
  { id: 'family', title: 'Family', subtitle: 'People close to you', accent: '#9274b2', icon: 'people',
    groups: [['Mother', 'Father', 'Sibling'], ['Grandmother', 'Grandfather', 'Friend']] },
  { id: 'feelings', title: 'Feelings', subtitle: 'How you feel', accent: '#b77936', icon: 'heart',
    groups: [['Happy', 'Sad', 'Tired'], ['Excited', 'Worried', 'Calm']] },
]

const slug = name => name.toLowerCase().replace(/\s+/g, '-')
export const signs = Object.fromEntries(definitions.flatMap(({ id, groups }) =>
  groups.flat().map(name => [`${id}-${slug(name)}`, { name, videoUrl: null, dataUrl: null }])))

function shuffle(items) {
  const list = [...items]
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
}

export function generateExercises(level, history = {}) {
  const { type, signIds } = level
  const exercise = (type, signId) => type === 'recognize'
    ? { type, signId, options: shuffle([signId, ...shuffle(Object.keys(signs).filter(id => id !== signId)).slice(0, 3)]) }
    : { type, signId }

  if (type === 'learn') return [
    ...signIds.flatMap(id => [exercise('watch', id), exercise('copy', id)]),
    ...signIds.flatMap(id => [exercise('recognize', id), exercise('recall', id)]),
  ]

  const mixed = shuffle(signIds)
  const sprint = { type: 'speed', signIds: shuffle(signIds) }
  if (type === 'checkpoint') return [...mixed.map(id => exercise('recall', id)), sprint]

  // Every sign appears. Weak signs get extra chances without replacing coverage.
  const extra = mixed.map(id => {
    const accuracy = history[id]?.rollingAccuracy ?? 1
    return [id, Math.random() ** (1 / (1 + 4 * (1 - accuracy)))]
  }).sort((a, b) => b[1] - a[1]).slice(0, Math.ceil(mixed.length / 3))
  return [
    ...shuffle([...mixed.map((id, i) => exercise(i % 2 ? 'recognize' : 'recall', id)),
      ...extra.map(([id]) => exercise('recall', id))]),
    sprint,
  ]
}

function makeLevel(id, title, type, signIds) {
  const level = { id, title, type, signIds }
  return { ...level, exercises: generateExercises(level) }
}

export const course = {
  id: 'sign-language',
  title: 'Sign language',
  chapters: definitions.map(({ id, title, subtitle, accent, icon, groups }) => {
    const allSigns = groups.flat().map(name => `${id}-${slug(name)}`)
    const levels = groups.map((group, i) => makeLevel(`${id}-${i + 1}`,
      group.join(' · '), 'learn', group.map(name => `${id}-${slug(name)}`)))
    levels.push(makeLevel(`${id}-review`, `${subtitle} review`, 'review', allSigns))
    return { id, title, subtitle, accent, icon, levels,
      checkpoint: makeLevel(`${id}-checkpoint`, `${title} checkpoint`, 'checkpoint', allSigns) }
  }),
}

export const levels = course.chapters.flatMap(chapter => [...chapter.levels, chapter.checkpoint])
