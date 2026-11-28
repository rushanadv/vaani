import { Vector3 } from 'three'

export const FINGER_LANDMARKS = {
  thumb: [1, 2, 3, 4],
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20],
}

// Camera right stays right. The rig uses up for +Y and toward camera for +Z.
const AXIS_SIGNS = { x: 1, y: -1, z: -1 }
export const MIN_FINGER_SEGMENT_LENGTH_SQ = 1e-8

export function convertLandmark(landmark, out = new Vector3()) {
  const { x, y, z } = landmark ?? {}
  return out.set(x * AXIS_SIGNS.x, y * AXIS_SIGNS.y, z * AXIS_SIGNS.z)
}
