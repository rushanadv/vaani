export const HAND_SIDES = ['Left', 'Right']
export const SWAP_HANDS = false
export const MIN_HANDEDNESS = 0.7
export const HOLD_MS = 500
const SWITCH_FRAMES = 10
const NEW_HAND_COST = 0.28

const opposite = side => side === 'Right' ? 'Left' : 'Right'
const validPoints = points => points?.length === 21 &&
  points.every(point => [point?.x, point?.y, point?.z].every(Number.isFinite))

export function resolveHands(result, previous, now, receivedMs = now, videoAspect, minConfidence = MIN_HANDEDNESS) {
  const detections = result.worldLandmarks.slice(0, 2).flatMap((worldLandmarks, index) => {
    const imageLandmarks = result.landmarks[index]
    const wrist = imageLandmarks?.[0]
    const { categoryName: rawSide, score = 0 } = result.handedness[index]?.[0] ?? {}
    if (!Number.isFinite(score) || score < minConfidence || !validPoints(worldLandmarks) ||
      !validPoints(imageLandmarks) || !HAND_SIDES.includes(rawSide)) return []
    return [{ worldLandmarks, imageLandmarks, wrist, rawSide, score, videoAspect, label: SWAP_HANDS ? opposite(rawSide) : rawSide }]
  })

  function cost(detection, side) {
    const old = previous[side]
    if (!old || now - old.lastSeenMs > HOLD_MS) return NEW_HAND_COST + (detection.label === side ? 0 : 1)
    return Math.hypot(detection.wrist.x - old.wrist.x, detection.wrist.y - old.wrist.y)
  }

  let assigned = HAND_SIDES
  if (detections.length === 1) {
    assigned = [cost(detections[0], 'Left') <= cost(detections[0], 'Right') ? 'Left' : 'Right']
  } else if (detections.length === 2 &&
    cost(detections[0], 'Right') + cost(detections[1], 'Left') <
    cost(detections[0], 'Left') + cost(detections[1], 'Right')) assigned = ['Right', 'Left']

  const incoming = detections.map((track, index) => {
    const side = assigned[index]
    const old = previous[side]
    const disagreements = track.label === side ? 0 : (old?.detected ? old.disagreements : 0) + 1
    return { ...track, side, disagreements, detected: true, lastSeenMs: now, receivedMs }
  })
  const hands = {}
  for (const side of HAND_SIDES) {
    if (previous[side]) hands[side] = { ...previous[side], detected: false, disagreements: 0 }
  }
  for (const track of incoming) {
    const canSwitch = track.disagreements >= SWITCH_FRAMES &&
      !incoming.some(other => other.side === track.label &&
        (other.disagreements < SWITCH_FRAMES || other.label === track.label))
    if (canSwitch) {
      delete hands[track.side]
      track.side = track.label
      track.disagreements = 0
      track.reassigned = true
    }
  }
  for (const track of incoming) hands[track.side] = track
  return hands
}
