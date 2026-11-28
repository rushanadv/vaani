export const HAND_SIDES = ['Left', 'Right']

// Labels are calibrated against unmirrored input. This switch never affects video pixels.
export const SWAP_HANDS = false
const TRUSTED_SCORE = 0.85
const MEMORY_MS = 450
const PREDICTION_MS = 85
const LABEL_COST = 0.24

function opposite(side) {
  return side === 'Right' ? 'Left' : 'Right'
}

function readDetections(result) {
  return result.worldLandmarks.slice(0, 2).flatMap((worldLandmarks, index) => {
    const imageLandmarks = result.landmarks[index]
    const wrist = imageLandmarks?.[0]
    if (worldLandmarks.length !== 21 || !Number.isFinite(wrist?.x) || !Number.isFinite(wrist?.y)) return []
    const { categoryName: rawSide, score = 0 } = result.handedness[index]?.[0] ?? {}
    const side = HAND_SIDES.includes(rawSide) ? (SWAP_HANDS ? opposite(rawSide) : rawSide) : null
    return [{ index, worldLandmarks, imageLandmarks, wrist, rawSide, side, score }]
  })
}

function assignmentCost(detection, side, previous, now) {
  const labelCost = detection.side && side !== detection.side ? LABEL_COST * detection.score : 0
  const old = previous[side]
  const age = old ? now - old.lastSeenMs : Infinity
  if (age > MEMORY_MS) return labelCost + 0.15
  const ahead = Math.min(age, PREDICTION_MS)
  const x = old.wrist.x + old.vx * ahead
  const y = old.wrist.y + old.vy * ahead
  return Math.hypot(detection.wrist.x - x, detection.wrist.y - y) + labelCost
}

function assign(detections, previous, now) {
  const [first, second] = detections
  if (!first) return []
  if (!second) {
    if (first.side && first.score >= TRUSTED_SCORE) return [first.side]
    const hasRecentTrack = HAND_SIDES.some((side) => previous[side] && now - previous[side].lastSeenMs <= MEMORY_MS)
    if (!first.side && !hasRecentTrack) return [null]
    const ranked = [...HAND_SIDES].sort((a, b) =>
      assignmentCost(first, a, previous, now) - assignmentCost(first, b, previous, now))
    return [ranked[0]]
  }
  if (first.side && second.side && first.side !== second.side &&
      first.score >= TRUSTED_SCORE && second.score >= TRUSTED_SCORE) return [first.side, second.side]
  const direct = assignmentCost(first, 'Left', previous, now) + assignmentCost(second, 'Right', previous, now)
  const reverse = assignmentCost(first, 'Right', previous, now) + assignmentCost(second, 'Left', previous, now)
  return direct <= reverse ? HAND_SIDES : ['Right', 'Left']
}

export function resolveHands(result, previous, now, receivedMs = now) {
  const detections = readDetections(result)
  const assignments = assign(detections, previous, now)
  const hands = {}
  for (const side of HAND_SIDES) {
    if (previous[side]) hands[side] = { ...previous[side], detected: false }
  }
  detections.forEach((detection, i) => {
    const side = assignments[i]
    if (!side) return
    const old = previous[side]
    const dt = old ? now - old.lastSeenMs : Infinity
    const recent = dt > 0 && dt <= MEMORY_MS
    hands[side] = {
      ...detection, side, poseStatus: old?.poseStatus, detected: true, lastSeenMs: now, receivedMs,
      vx: recent ? (detection.wrist.x - old.wrist.x) / dt : 0,
      vy: recent ? (detection.wrist.y - old.wrist.y) / dt : 0,
    }
  })
  return hands
}
