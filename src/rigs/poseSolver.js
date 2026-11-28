import { Matrix4, Quaternion, Vector3 } from 'three'
import { convertLandmark, FINGER_LANDMARKS, MIN_FINGER_SEGMENT_LENGTH_SQ } from '../landmarks.js'

const TRACKING_SMOOTHING = 0.5
export const REST_RETURN_SECONDS = 0.5
const REFERENCE_FPS = 60
const MIN_DIRECTION_LENGTH_SQ = 1e-10
const MIN_PALM_CROSS_LENGTH_SQ = 1e-6
const WRIST_LANDMARK = 0
const INDEX_MCP = FINGER_LANDMARKS.index[0]
const MIDDLE_MCP = FINGER_LANDMARKS.middle[0]
const PINKY_MCP = FINGER_LANDMARKS.pinky[0]
const LANDMARK_COUNT = 21

const forward = new Vector3()
const side = new Vector3()
const normal = new Vector3()
const basis = new Matrix4()
const parentInverse = new Quaternion()
const targetCuff = new Quaternion()
const targetPalmFrame = new Quaternion()
const targetDirection = new Vector3()
const targetFinger = new Quaternion()

export function palmFrame(wrist, index, middle, pinky, out) {
  forward.copy(index).add(middle).add(pinky).multiplyScalar(1 / 3).sub(wrist)
  side.subVectors(index, pinky)
  if (!validDirection(forward) || !validDirection(side)) return false

  forward.normalize()
  side.normalize()
  normal.crossVectors(side, forward)
  if (normal.lengthSq() < MIN_PALM_CROSS_LENGTH_SQ) return false

  normal.normalize()
  side.crossVectors(forward, normal)
  out.setFromRotationMatrix(basis.makeBasis(side, forward, normal))
  return true
}

export function validDirection(direction) {
  const lengthSq = direction.lengthSq()
  return Number.isFinite(lengthSq) && lengthSq > MIN_DIRECTION_LENGTH_SQ
}

export function applyPalmFrame(rig, targetFrame, smoothing) {
  const { cuff, wrist, wristBindLocal, bindPalmInverse, cuffBindLocal } = rig
  // The bind palm and cuff are both expressed in the cuff parent's bind space.
  // Their common parent rotation cancels in target * inverse(bind palm) * bind cuff.
  targetCuff.copy(targetFrame).multiply(bindPalmInverse).multiply(cuffBindLocal)
  cuff.parent.getWorldQuaternion(parentInverse).invert()
  cuff.quaternion.slerp(targetCuff.premultiply(parentInverse).normalize(), smoothing)
  wrist.quaternion.copy(wristBindLocal)
  cuff.updateMatrixWorld(true)
}

export function updateHandRig(rig, landmarks, delta) {
  if (landmarks?.length !== LANDMARK_COUNT) {
    if (rig.restElapsed >= REST_RETURN_SECONDS) return
    rig.restElapsed = Math.min(rig.restElapsed + delta, REST_RETURN_SECONDS)
    const relax = rig.restElapsed === REST_RETURN_SECONDS ? 1 : 1 - Math.pow(0.01, delta / REST_RETURN_SECONDS)
    applyPalmFrame(rig, rig.frontPalmFrame, relax)
    for (const { bone, bindLocal } of rig.segments) {
      bone.quaternion.slerp(bindLocal, relax)
      bone.updateMatrixWorld(true)
    }
    return
  }

  const { points, segments } = rig
  for (let i = 0; i < LANDMARK_COUNT; i++) {
    convertLandmark(landmarks[i], points[i])
  }
  // Hold the last valid pose if a frame cannot define the palm plane.
  if (!palmFrame(points[WRIST_LANDMARK], points[INDEX_MCP], points[MIDDLE_MCP], points[PINKY_MCP], targetPalmFrame)) return

  rig.restElapsed = 0
  const smoothing = 1 - Math.pow(1 - TRACKING_SMOOTHING, delta * REFERENCE_FPS)
  applyPalmFrame(rig, targetPalmFrame, smoothing)

  // Solve from base to tip in each finger's updated parent space.
  for (const { bone, bindLocal, bindDirection, from, to } of segments) {
    targetDirection.subVectors(points[to], points[from])
    const lengthSq = targetDirection.lengthSq()
    if (!Number.isFinite(lengthSq) || lengthSq <= MIN_FINGER_SEGMENT_LENGTH_SQ) continue
    bone.parent.getWorldQuaternion(parentInverse).invert()
    targetDirection.normalize().applyQuaternion(parentInverse)
    targetFinger.setFromUnitVectors(bindDirection, targetDirection).multiply(bindLocal)
    bone.quaternion.slerp(targetFinger, smoothing)
    bone.updateMatrixWorld(true)
  }
}
