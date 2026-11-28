import { Quaternion, Vector3 } from 'three'
import { convertLandmark, FINGER_LANDMARKS } from '../landmarks.js'
import { palmFrame } from '../rigs/poseSolver.js'

export const CUES = {
  open: 'Hold your open hand upright with the palm toward the camera.',
  fist: 'Curl the same hand into a fist and hold it.',
  pinch: 'With the same hand, touch your thumb and index tips. Keep the other fingers extended.',
  turn: 'Keep your fingers open and turn the same hand until the back faces the camera.',
}

const HOLD_MS = 450
const MAX_FRAME_GAP_MS = 250

function handShape(track) {
  const points = track.worldLandmarks.map(point => convertLandmark(point))
  if (!points.every(point => [point.x, point.y, point.z].every(Number.isFinite))) return null
  const width = points[5].distanceTo(points[17])
  if (width < 0.015) return null
  const frame = new Quaternion()
  if (!palmFrame(points[0], points[5], points[9], points[17], frame)) return null
  const normalZ = new Vector3(0, 0, 1).applyQuaternion(frame).z
  const straight = [], curled = []
  for (const ids of Object.values(FINGER_LANDMARKS).slice(1)) {
    const segments = ids.slice(1).map((id, i) => points[id].clone().sub(points[ids[i]]))
    if (segments.some(segment => segment.length() < width * 0.055)) return null
    const length = segments.reduce((sum, segment) => sum + segment.length(), 0)
    const reach = points[ids[0]].distanceTo(points[ids[3]]) / length
    const bend = segments[0].angleTo(segments[1])
    straight.push(reach > 0.88 && bend < 0.54)
    curled.push(reach < 0.68 && bend > 0.52)
  }
  const extended = straight.filter(Boolean).length >= 3 && !curled.some(Boolean)
  const palmSign = track.side === 'Left' ? -1 : 1
  return {
    open: extended && normalZ * palmSign > 0.55,
    back: extended && normalZ * palmSign < -0.55,
    fist: curled.filter(Boolean).length >= 3 && !straight.some(Boolean),
    pinch: points[4].distanceTo(points[8]) / width < 0.20 && straight.slice(1).filter(Boolean).length >= 2,
  }
}

export function createLessonEvaluator(steps) {
  let step = 0, side = null, since = null, previous = -Infinity
  return function evaluate(hands, timestamp) {
    if (step === steps.length || timestamp <= previous) return step
    if (timestamp - previous > MAX_FRAME_GAP_MS) since = null
    previous = timestamp
    const matches = (track) => {
      if (!track?.detected || track.worldLandmarks?.length !== 21) return false
      return handShape(track)?.[steps[step] === 'turn' ? 'back' : steps[step]]
    }
    const match = side ? (matches(hands[side]) ? side : null) : ['Left', 'Right'].find(key => matches(hands[key]))
    if (!match) {
      since = null
      return step
    }
    if (!since || since.side !== match) since = { side: match, timestamp }
    if (timestamp - since.timestamp >= HOLD_MS) {
      side = match
      since = null
      step++
    }
    return step
  }
}
