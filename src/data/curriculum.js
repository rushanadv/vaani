const vocabulary = {
  hello: 'Hello', thank_you: 'Thank you', good: 'Good', bad: 'Bad',
  happy: 'Happy', sad: 'Sad', sick: 'Sick',
  mother: 'Mother', father: 'Father', brother: 'Brother', sister: 'Sister',
  family: 'Family', baby: 'Baby', friend: 'Friend', house: 'House',
}

const assets = `${import.meta.env?.BASE_URL ?? '/'}signs`
export const signs = Object.fromEntries(Object.entries(vocabulary).map(([id, name]) => [id, {
  name, videoUrl: `${assets}/videos/${id}.mp4`, posterUrl: `${assets}/posters/${id}.jpg`,
  dataUrl: `${assets}/data/${id}.json`,
}]))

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

  if (type === 'learn' || level.newSignIds) {
    const newSigns = level.newSignIds ?? signIds
    const introduction = newSigns.flatMap(id => [exercise('watch', id), exercise('copy', id)])
    const practice = newSigns.flatMap(id => [exercise('recognize', id), exercise('recall', id)])
    if (type === 'checkpoint') return [
      ...introduction, ...practice,
      ...shuffle(signIds).map(id => exercise('recall', id)), { type: 'speed', signIds: shuffle(signIds) },
    ]
    const review = shuffle(level.reviewSignIds ?? [])
    return [...introduction, ...practice,
      ...review.map((id, index) => exercise(index % 2 ? 'recall' : 'recognize', id))]
  }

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

const greetings = ['hello', 'thank_you', 'good', 'bad']

const curriculum = [
  { id: 'say-hello', title: 'Say Hello', subtitle: 'Greetings and feelings', accent: '#3fae5a', icon: 'wave',
    levels: [
      { id: 'say-hello-1', title: 'First greetings', type: 'learn', signIds: greetings },
      { id: 'say-hello-2', title: 'How are you?', type: 'learn', signIds: ['happy', 'sad', 'sick', ...greetings],
        newSignIds: ['happy', 'sad', 'sick'], reviewSignIds: greetings },
    ] },
  { id: 'family', title: 'Family', subtitle: 'People and home', accent: '#9274b2', icon: 'people',
    levels: [
      { id: 'include-family-3', title: 'Meet the family', type: 'learn', signIds: ['mother', 'father', 'brother', 'sister'] },
      { id: 'include-family-4', title: 'Family finale', type: 'checkpoint', signIds: Object.keys(signs),
        newSignIds: ['family', 'baby', 'friend', 'house'] },
    ] },
]

export const course = {
  id: 'sign-language',
  title: 'Indian Sign Language',
  chapters: curriculum.map(chapter => ({
    ...chapter,
    levels: chapter.levels.map(level => ({ ...level, exercises: generateExercises(level) })),
  })),
}

export const levels = course.chapters.flatMap(chapter => chapter.levels)
