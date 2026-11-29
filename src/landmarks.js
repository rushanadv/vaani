import { Vector3 } from 'three'

export { FINGER_LANDMARKS } from './fingerLandmarks.js'

// Camera right stays right. The rig uses up for +Y and toward camera for +Z.
const AXIS_SIGNS = { x: 1, y: -1, z: -1 }
export const MIN_FINGER_SEGMENT_LENGTH_SQ = 1e-8

export function convertLandmark(landmark, out = new Vector3()) {
  const { x, y, z } = landmark ?? {}
  return out.set(x * AXIS_SIGNS.x, y * AXIS_SIGNS.y, z * AXIS_SIGNS.z)
}
