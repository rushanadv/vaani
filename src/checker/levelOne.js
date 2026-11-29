import { activity, SIGNING_SPACE_BOTTOM, TEMPLATE_FRAMES } from './features.js'

export const DEMO_SIGNS = ['hello', 'thank_you', 'good', 'bad']
export const THRESHOLD = 70
export const CHECK_MS = 500
export const BUFFER_MS = 2500
export const TRACK_HOLD_MS = 300
const MIN_FRAMES = 5
const MIN_TRAVEL = .062
const MIN_SHAPE_CHANGE = .035
const COMPETITOR_MARGIN = 4
const base = () => `${import.meta.env.BASE_URL}signs/`

function spread(values) {
  const sorted = [...values].sort((a,b) => a-b)
  return sorted[Math.floor((sorted.length-1)*.9)] - sorted[Math.floor((sorted.length-1)*.1)]
}

function motion(frames) {
  const primary = frames.map(frame => frame[0])
  return {
    travel: Math.hypot(...[0,1].map(axis => spread(primary.map(hand => hand.location[axis])))),
    shape: Math.hypot(...Array.from({ length: 19 }, (_, i) => spread(primary.map(hand => hand.shape[i])))) / Math.sqrt(19),
  }
}

function costs(a, b, mirrored) {
  let shape = 0, location = 0
  for (let i = 0; i < b.length; i++) {
    if (!a[i]) { shape += .5; location += 1; continue }
    for (let j = 0; j < 19; j++) shape += Math.abs(a[i].shape[j] - b[i].shape[j]) / 19
    location += Math.hypot((mirrored ? -1 : 1) * a[i].location[0] - b[i].location[0], a[i].location[1] - b[i].location[1])
  }
  return [shape / b.length, location / b.length]
}

// Compare the complete reference with one candidate window. Restrict warping
// so a few frames that happen to look right cannot stand in for a whole sign.
function align(query, reference, mirrored) {
  let previous = [{ cost: 0, shape: 0, location: 0, steps: 0 }]
  for (let i = 1; i <= query.length; i++) {
    const row = []
    for (let j = Math.max(1, i-6); j <= Math.min(reference.length, i+6); j++) {
      let best = null
      for (const cell of [previous[j-1], previous[j], row[j-1]]) {
        if (cell && (!best || cell.cost < best.cost)) best = cell
      }
      if (!best) continue
      const [shape, location] = costs(query[i-1], reference[j-1], mirrored)
      row[j] = { cost: best.cost + shape * 4.6 + location * 1.8,
        shape: best.shape + shape, location: best.location + location, steps: best.steps + 1 }
    }
    previous = row
  }
  const { shape, location, steps } = previous[reference.length]
  const handshape = 100 * Math.exp(-4.6 * shape / steps)
  const position = 100 * Math.exp(-1.8 * location / steps)
  return { score: .54 * handshape + .46 * position, handshape, location: position }
}

function sampleWindow(rows, dominant, movingOnly = false) {
  const other = dominant === 'left' ? 'right' : 'left'
  const inSpace = hand => hand && hand.location[1] < SIGNING_SPACE_BOTTOM
  const tracks = [dominant,other].map(side => rows.filter(row => inSpace(row[side])))
  const energies = tracks.map((track,i) => {
    if (track.length < MIN_FRAMES) return 0
    const {travel,shape} = motion(track.map(row => [row[i ? other : dominant]]))
    return travel + shape * 2
  })
  const primary = tracks[0].length < MIN_FRAMES || energies[1] > energies[0]*1.4 ? other : dominant
  const secondary = primary === dominant ? other : dominant
  let active = rows.filter(row => inSpace(row[primary]))
  if (active.length < MIN_FRAMES) return null
  if (movingOnly) {
    const moving = active.flatMap((row,i) => activity(
      active[i-1] && {[primary]:active[i-1][primary]}, {[primary]:row[primary]}) > .022 ? [i] : [])
    if (moving.length < 2) return null
    const trimmed = active.slice(Math.max(0,moving[0]-2),moving.at(-1)+3)
    if (trimmed.length >= MIN_FRAMES) active = trimmed
  }
  const secondaryFrames = active.filter(row => inSpace(row[secondary]))
  const twoHands = secondaryFrames.length > active.length*.6 &&
    motion(secondaryFrames.map(row => [row[secondary]])).travel >= .19
  let previous = secondaryFrames[0]?.[secondary]
  const paired = active.map(row => {
    if (!twoHands) return [row[primary]]
    if (inSpace(row[secondary])) previous = row[secondary]
    return [row[primary], previous]
  })
  return Array.from({length:TEMPLATE_FRAMES}, (_,i) => {
    const t = i * (paired.length-1)/(TEMPLATE_FRAMES-1)
    const mix = (a,b) => a.map((n,j) => n+(b[j]-n)*(t%1))
    return paired[Math.floor(t)].map((hand,h) => ({
      shape:mix(hand.shape.slice(0,19),paired[Math.ceil(t)][h].shape),
      location:mix(hand.location,paired[Math.ceil(t)][h].location),
    }))
  })
}

export function trimReference(frames, dominant) {
  const result = sampleWindow(frames, dominant, true)
  if (!result) return null
  const { travel, shape } = motion(result)
  return travel >= MIN_TRAVEL || shape >= MIN_SHAPE_CHANGE ? result : null
}

export function scoreWindow(rows, dominant, references, target) {
  const scores = {}
  const trimmed = trimReference(rows, dominant)
  const windows = []
  if (trimmed) windows.push(trimmed)
  // Search overlapping sub-windows of the 2.5s buffer, including its most recent frames.
  for (let start = 0; start <= rows.length-MIN_FRAMES; start += 3) {
    for (let length = 8; length <= rows.length-start+2; length += 5) {
      const query = sampleWindow(rows.slice(start,start+length), dominant)
      if (query) windows.push(query)
    }
  }
  const hasSigningWindow = windows.length > 0
  if (!hasSigningWindow && rows.length >= MIN_FRAMES) {
    // Still poses can display a score even though they cannot pass.
    const side = rows.filter(row => row[dominant]).length >= MIN_FRAMES ? dominant : dominant === 'left' ? 'right' : 'left'
    const visible = rows.filter(row => row[side])
    if (visible.length) windows.push(Array.from({length:TEMPLATE_FRAMES},(_,i) =>
      [visible[Math.round(i*(visible.length-1)/(TEMPLATE_FRAMES-1))][side]]))
  }
  const candidates = windows.filter(Boolean).map(query => ({ query, ...motion(query) }))
  for (const [sign, takes] of Object.entries(references)) {
    let best, eligible
    for (const template of takes) {
      const expected = motion(template)
      for (const sample of candidates) {
        const active = hasSigningWindow && (sample.travel >= Math.max(MIN_TRAVEL, expected.travel * .34) ||
          sample.shape >= Math.max(MIN_SHAPE_CHANGE, expected.shape * .42)) &&
          (expected.travel < .28 || sample.travel >= expected.travel * .34)
        for (const mirror of [false, true]) {
          const result = { ...align(sample.query, template, mirror), active }
          if (!best || result.score > best.score) best = result
          if (active && (!eligible || result.score > eligible.score)) eligible = result
        }
      }
    }
    scores[sign] = eligible ?? best
  }
  const match = scores[target]
  const competitor = Math.max(0,...Object.entries(scores).filter(([id,data]) => id !== target && data?.active)
    .map(([,data]) => data.score))
  return { scores, match, moving: Boolean(trimmed), pass: Boolean(match?.active &&
    match.score >= THRESHOLD && match.score >= competitor + COMPETITOR_MARGIN) }
}

export function validTemplate(frames) {
  return Array.isArray(frames) && frames.length === 32 && frames.every(frame =>
    Array.isArray(frame) && frame.length >= 1 && frame.length <= 2 && frame.every(hand =>
      Array.isArray(hand?.shape) && hand.shape.length === 19 && hand.shape.every(n => Number.isFinite(n) && n >= 0 && n <= 1) &&
      Array.isArray(hand.location) && hand.location.length === 2 && hand.location.every(n => Number.isFinite(n) && Math.abs(n) <= 25)))
}

export async function loadDemoReferences(signal) {
  const library = {}, counts = {}, errors = []
  await Promise.all(DEMO_SIGNS.map(async id => {
    const personal = await Promise.all([1,2,3].map(async n => {
      const response = await fetch(`${base()}my-refs/${id}/${n}.json`, { signal, cache: 'no-store' })
      if (response.status === 404 || (response.ok && !response.headers.get('content-type')?.includes('json'))) return null
      if (!response.ok) throw new Error(`Reference ${id}/${n} returned ${response.status}`)
      const { frames } = await response.json()
      if (!validTemplate(frames)) throw new Error(`Reference ${id}/${n} has invalid features`)
      return frames
    })).catch(error => { if (signal?.aborted) throw error; errors.push(error.message); return [] })
    library[id] = personal.filter(Boolean)
    counts[id] = library[id].length
    if (counts[id]) return
    const response = await fetch(`${base()}checker/${id}.json`, { signal })
    if (!response.ok) throw new Error(`INCLUDE reference for ${id} returned ${response.status}`)
    library[id] = (await response.json()).takes.map(({ frames }) => compactTemplate(frames))
    if (!library[id].length || !library[id].every(validTemplate)) throw new Error(`Invalid INCLUDE reference for ${id}`)
  }))
  return { library, counts, errors }
}

export function compactTemplate(frames) {
  return frames.map(frame => frame.map(hand => ({ shape: hand.shape.slice(0,19), location: hand.location })))
}
