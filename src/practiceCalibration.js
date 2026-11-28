import { FINGER_LANDMARKS } from './landmarks.js'

const KEY = 'hand-mirror:practice-calibration'
const HOLD = 2000
const distance = (a, b) => Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z)

export function readCalibration() {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? {} } catch { return {} }
}

export function saveCalibration(calibration) {
  try { localStorage.setItem(KEY, JSON.stringify(calibration)) } catch { /* In-memory practice remains available. */ }
}

export function createCalibrationCollector(onProgress, onDone) {
  let start = null, side = null, previous = null, samples = []
  return (hands, now) => {
    if (previous !== null && now - previous > 250) {
      start = null
      side = null
      samples = []
    }
    previous = now
    const isOpen = track => {
      if (!track?.detected) return false
      const p = track.worldLandmarks
      const a = p[5], b = p[17], w = p[0], m = p[9]
      const ux = a.x-b.x, uy = a.y-b.y, uz = a.z-b.z
      const vx = m.x-w.x, vy = m.y-w.y, vz = m.z-w.z
      const normal = [uy*vz-uz*vy, uz*vx-ux*vz, ux*vy-uy*vx]
      // Camera and scene share x; camera's y and z are inverted by the rig.
      return normal[2] * (track.side === 'Left' ? 1 : -1) > Math.hypot(...normal) * .68 &&
        Object.values(FINGER_LANDMARKS).slice(1).every(([a,b,c,d]) =>
          distance(p[a],p[d]) > .84*(distance(p[a],p[b])+distance(p[b],p[c])+distance(p[c],p[d])))
    }
    const candidate = side ? hands[side] : Object.values(hands).find(isOpen)
    if (!isOpen(candidate)) {
      start = null
      side = null
      samples = []
      onProgress(0)
      return
    }
    const p = candidate.worldLandmarks, width = distance(p[5], p[17])
    if (width < .015) return
    side = candidate.side
    start ??= now
    samples.push(Object.fromEntries(Object.values(FINGER_LANDMARKS).flatMap(ids =>
      ids.slice(0, 3).map((id, i) => [id, distance(p[id], p[ids[i+1]]) / width]))))
    onProgress(Math.min(1, (now - start) / HOLD))
    if (now - start < HOLD || samples.length < 12) return
    const ratios = Object.fromEntries(Object.keys(samples[0]).map(id => {
      const values = samples.map(sample => sample[id]).sort((a,b) => a-b)
      return [id, values[Math.floor(values.length / 2)]]
    }))
    onDone(side, ratios)
  }
}
