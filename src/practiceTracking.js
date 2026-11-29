import { FINGER_LANDMARKS } from './fingerLandmarks.js'
import { HOLD_MS } from './handIdentity.js'

const MIN_CUTOFF = 1.0
const BETA = 0.02
const DERIVATIVE_CUTOFF = 1.0
const MAX_INTERPOLATION_MS = 50
export const FINGERS = Object.keys(FINGER_LANDMARKS)
const AXES = ['x', 'y', 'z']
const alpha = (dt, cutoff) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt))

function filterPoints(points, memory, dt, scale) {
  return points.map((point, i) => {
    const prior = memory[i]
    const filtered = {}, derivative = {}
    for (const axis of AXES) {
      const raw = point[axis]
      const change = prior ? (raw - prior.raw[axis]) / dt : 0
      derivative[axis] = prior ? prior.derivative[axis] + (change - prior.derivative[axis]) * alpha(dt, DERIVATIVE_CUTOFF) : 0
      const a = alpha(dt, MIN_CUTOFF + BETA * Math.abs(derivative[axis]) * scale)
      filtered[axis] = prior ? prior.filtered[axis] + (raw - prior.filtered[axis]) * a : raw
    }
    memory[i] = { raw: point, filtered, derivative }
    return filtered
  })
}

export function createBodyFilter(scale = 720) {
  let memory = [], stamp = null
  return (points, now) => {
    if (stamp === null || now - stamp > 300) memory = []
    const dt = stamp === null ? 1 / 30 : Math.max(.001, (now - stamp) / 1000)
    stamp = now
    return filterPoints(points.map(([x, y, z]) => ({ x, y, z })), memory, dt, scale)
      .map(({ x, y, z }) => [x, y, z])
  }
}

export function createPoseFilter() {
  const memory = {}
  return hands => {
    const filtered = {}
    for (const [side, hand] of Object.entries(hands)) {
      let old = memory[side]
      if (!hand.detected) {
        if (old) filtered[side] = { ...old.latest, detected: false }
        continue
      }
      if (hand.reassigned || !old || hand.lastSeenMs - old.latest.lastSeenMs > HOLD_MS) {
        old = memory[side] = { world: [], image: [], latest: null }
      }
      const previous = old.latest
      const dt = previous ? Math.max(0.001, (hand.lastSeenMs - previous.lastSeenMs) / 1000) : 1 / 30
      const worldLandmarks = filterPoints(hand.worldLandmarks, old.world, dt, 1000)
      const imageLandmarks = filterPoints(hand.imageLandmarks, old.image, dt, 720)
      const fingerQuality = FINGERS.map(finger => {
        const ids = FINGER_LANDMARKS[finger]
        return ids.slice(1).map((id, i) => {
          const a = hand.worldLandmarks[id], b = hand.worldLandmarks[ids[i]]
          const size = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
          return Number.isFinite(size) && size > 0.004
        }).filter(Boolean).length / 3
      })
      const latest = { ...hand, worldLandmarks, imageLandmarks, fingerQuality,
        previous: previous && { worldLandmarks: previous.worldLandmarks, imageLandmarks: previous.imageLandmarks,
          lastSeenMs: previous.lastSeenMs, receivedMs: previous.receivedMs } }
      old.latest = latest
      filtered[side] = latest
    }
    return filtered
  }
}

export function samplePose(track, now) {
  if (!track?.previous) return track
  const { previous } = track
  const window = Math.min(MAX_INTERPOLATION_MS, track.lastSeenMs - previous.lastSeenMs)
  if (window <= 0) return track
  const blend = Math.max(0, Math.min(1, (now - track.receivedMs) / window))
  const mix = key => track[key].map((p, i) => ({
    x: previous[key][i].x + (p.x - previous[key][i].x) * blend,
    y: previous[key][i].y + (p.y - previous[key][i].y) * blend,
    z: previous[key][i].z + (p.z - previous[key][i].z) * blend,
  }))
  return { ...track, worldLandmarks: mix('worldLandmarks'), imageLandmarks: mix('imageLandmarks'), blend }
}
