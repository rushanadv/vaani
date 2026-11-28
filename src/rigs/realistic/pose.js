import { MathUtils, Quaternion, Vector3 } from 'three'
import { convertLandmark, FINGER_LANDMARKS, MIN_FINGER_SEGMENT_LENGTH_SQ } from '../../landmarks.js'
import { applyPalmFrame, palmFrame } from '../poseSolver.js'

const OPEN_SAMPLE = 2.833333
const CLOSED_SAMPLE = 1.375
// The clip stops at a relaxed grasp. Continue its own signed local rotation
// slightly at the MCP and PIP to seat the fingertips behind the thumb.
const FIST_TRAVEL = [1.20, 1.13, 1.07]
const STILL_SECONDS = 0.095
const MOTION_SECONDS = 0.014
const STILL_PALM = MathUtils.degToRad(1.6)
const STILL_JOINT = MathUtils.degToRad(1.4)
const EXTENSION_ZONE = MathUtils.degToRad(9)
const response = (dt, error) => alpha(dt, MathUtils.lerp(STILL_SECONDS, MOTION_SECONDS,
  MathUtils.smoothstep(error, STILL_JOINT, 0.23)))
const PALM_FLIP = MathUtils.degToRad(110)
const FLIP_CONFIRM_ANGLE = MathUtils.degToRad(35)
const FLIP_CONFIRM_MS = 180
const MIN_PALM_WIDTH_SQ = 0.008 ** 2
const CURL_LIMITS = [[-30, 105], [-6, 120], [-5, 105]].map((range) => range.map(MathUtils.degToRad))
const SPREAD_LIMITS = [45, 12, 10].map(MathUtils.degToRad)
const THUMB_CURL_LIMITS = [[-40, 75], [-20, 85], [-18, 90]].map((range) => range.map(MathUtils.degToRad))
const THUMB_SPREAD_LIMITS = [55, 24, 15].map(MathUtils.degToRad)
const FIST_ANGLE = MathUtils.degToRad(56)

const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle))
const alpha = (seconds, timeConstant) => 1 - Math.exp(-seconds / timeConstant)
const clamp = MathUtils.clamp

// Read the asset curves once. Both endpoints are open; the fingers are
// collectively closest to the palm around 1.375 seconds of this 3.21 s clip.
function jointReferences(bone, tracks) {
  const open = bone.quaternion.clone()
  const closed = open.clone()
  const position = bone.position.clone()
  const closedPosition = position.clone()
  const rotationTrack = tracks.get(bone.name + '.quaternion')
  if (rotationTrack) {
    const sample = rotationTrack.createInterpolant()
    open.fromArray(sample.evaluate(OPEN_SAMPLE)).normalize()
    closed.fromArray(sample.evaluate(CLOSED_SAMPLE)).normalize()
  }
  const positionTrack = tracks.get(bone.name + '.position')
  if (positionTrack) {
    const sample = positionTrack.createInterpolant()
    const start = new Vector3().fromArray(sample.evaluate(OPEN_SAMPLE))
    closedPosition.add(new Vector3().fromArray(sample.evaluate(CLOSED_SAMPLE)).sub(start))
  }
  return { bone, open, closed, position, closedPosition, rest: bone.quaternion.clone() }
}

function closeEnough(directions, points, ids) {
  const [a, b, c] = directions
  if (!a || !b) return 'unknown'
  const bend = a.angleTo(b)
  if (!c) return bend > FIST_ANGLE ? 'closed' : 'unknown'
  const length = points[ids[0]].distanceTo(points[ids[1]]) + points[ids[1]].distanceTo(points[ids[2]]) +
    points[ids[2]].distanceTo(points[ids[3]])
  const reach = points[ids[0]].distanceTo(points[ids[3]]) / length
  if (reach > 0.79 && bend < MathUtils.degToRad(35)) return 'open'
  return bend > FIST_ANGLE || reach < 0.57 ? 'closed' : 'unknown'
}

function directionAngles(direction, finger) {
  return {
    curl: Math.atan2(direction.dot(finger.inward), direction.dot(finger.longitudinal)),
    spread: Math.asin(clamp(direction.dot(finger.lateral), -1, 1)),
  }
}

export function createRealisticPose(rig, clip) {
  if (!clip) throw new Error('The realistic rig is missing its Open/Close calibration clip')
  const tracks = new Map(clip.tracks.map((track) => [track.name, track]))
  const inverse = rig.frontPalmFrame.clone().invert()
  const inward = new Vector3(0, 0, rig.label === 'Left' ? -1 : 1)
  const fingers = Object.entries(FINGER_LANDMARKS).map(([name, ids]) => {
    const segments = rig.segments.filter(({ from }) => ids.includes(from))
      .map((segment) => ({ ...segment, calibration: jointReferences(segment.bone, tracks) }))
    for (const [i, { calibration }] of segments.entries()) {
      if (name !== 'thumb') calibration.closed.copy(calibration.open.clone().slerp(calibration.closed, FIST_TRAVEL[i]))
    }
    const support = jointReferences(segments[0].bone.parent, tracks)
    const direction = (segment) => segment.child.getWorldPosition(new Vector3())
      .sub(segment.bone.getWorldPosition(new Vector3())).normalize().applyQuaternion(inverse)
    const longitudinal = direction(segments[0]).projectOnPlane(inward).normalize()
    const lateral = new Vector3().crossVectors(inward, longitudinal).normalize()
    const finger = { name, ids, segments, support, longitudinal, lateral, inward, extension: 0, shownExtension: 0 }
    for (const segment of segments) {
      const rest = directionAngles(direction(segment), finger)
      segment.restAngles = rest
      segment.target = { ...rest }
      segment.display = { ...rest }
      // Keep calibrated distal flexion reachable, within anatomical bounds.
      const clipTravel = segment.calibration.open.angleTo(segment.calibration.closed)
      segment.closeLimit = Math.min(MathUtils.degToRad(120), clipTravel + MathUtils.degToRad(34))
    }
    return finger
  })

  const points = Array.from({ length: 21 }, () => new Vector3())
  const candidate = new Quaternion()
  const targetPalm = rig.frontPalmFrame.clone()
  const displayPalm = rig.frontPalmFrame.clone()
  const flip = new Quaternion()
  const parentInverse = new Quaternion()
  const targetRotation = new Quaternion()
  const direction = new Vector3()
  let flipAt = -Infinity
  let lastSample = null
  let fistTarget = 0
  let fist = 0
  let lastAccepted = null

  function read(landmarks, timestamp) {
    if (landmarks?.length !== 21 || !Number.isFinite(timestamp) || (lastSample !== null && timestamp <= lastSample)) return false
    const reacquired = lastAccepted === null || timestamp - lastAccepted > 400
    lastSample = timestamp
    for (let i = 0; i < points.length; i++) convertLandmark(landmarks[i], points[i])
    const widthSq = points[5].distanceToSquared(points[17])
    if (widthSq < MIN_PALM_WIDTH_SQ ||
        !palmFrame(points[0], points[5], points[9], points[17], candidate)) return false

    const change = targetPalm.angleTo(candidate)
    if (!reacquired && change > PALM_FLIP && (timestamp - flipAt > FLIP_CONFIRM_MS || flip.angleTo(candidate) > FLIP_CONFIRM_ANGLE)) {
      flip.copy(candidate)
      flipAt = timestamp
      return false
    }
    flipAt = -Infinity
    lastAccepted = timestamp
    if (reacquired || change > STILL_PALM) targetPalm.copy(candidate)
    inverse.copy(candidate).invert()

    const pinch = points[4].distanceToSquared(points[8]) < widthSq * 0.18 ** 2
    let curled = 0
    let extended = 0
    const minSegmentSq = Math.max(MIN_FINGER_SEGMENT_LENGTH_SQ, widthSq * 0.05 ** 2)
    for (const finger of fingers) {
      const directions = finger.segments.map(({ from, to }) => {
        const vector = points[to].clone().sub(points[from])
        const lengthSq = vector.lengthSq()
        return Number.isFinite(lengthSq) && lengthSq > minSegmentSq
          ? vector.normalize().applyQuaternion(inverse) : null
      })
      if (finger.name !== 'thumb') {
        const evidence = closeEnough(directions, points, finger.ids)
        if (evidence === 'closed') curled++
        if (evidence === 'open') extended++
        if (directions.every(Boolean)) {
          const bend = Math.max(directions[0].angleTo(directions[1]), directions[1].angleTo(directions[2]))
          finger.extension = (pinch && finger.name === 'index') ? 0 :
            1 - MathUtils.smoothstep(bend, EXTENSION_ZONE, EXTENSION_ZONE * 2)
        }
      }

      for (const [i, segment] of finger.segments.entries()) {
        if (!directions[i]) continue
        const angles = directionAngles(directions[i], finger)
        if (finger.name !== 'thumb') {
          const previous = i === 0 ? segment.restAngles : finger.segments[i - 1].target
          const [min, max] = CURL_LIMITS[i]
          angles.curl = previous.curl + clamp(wrap(angles.curl - previous.curl), min, Math.min(max, segment.closeLimit))
          const spreadLimit = pinch && finger.name === 'index' ? Math.max(SPREAD_LIMITS[i], 0.35) : SPREAD_LIMITS[i]
          angles.spread = previous.spread + clamp(angles.spread - previous.spread, -spreadLimit, spreadLimit)
        } else {
          const previous = i === 0 ? segment.restAngles : finger.segments[i - 1].target
          const neutralCurl = segment.restAngles.curl - (i === 0 ? segment.restAngles.curl : finger.segments[i - 1].restAngles.curl)
          const neutralSpread = segment.restAngles.spread - (i === 0 ? segment.restAngles.spread : finger.segments[i - 1].restAngles.spread)
          const [min, max] = THUMB_CURL_LIMITS[i]
          const spread = THUMB_SPREAD_LIMITS[i]
          angles.curl = previous.curl + neutralCurl + clamp(wrap(angles.curl - previous.curl - neutralCurl), min, max)
          angles.spread = previous.spread + neutralSpread + clamp(angles.spread - previous.spread - neutralSpread, -spread, spread)
        }
        if (Math.abs(wrap(angles.curl - segment.target.curl)) > STILL_JOINT) segment.target.curl = angles.curl
        if (Math.abs(angles.spread - segment.target.spread) > STILL_JOINT) segment.target.spread = angles.spread
      }
    }
    // An extended digit identifies point, V, an opening hand, or an index-thumb pinch.
    // Missing tips alone are insufficient evidence to close the fist.
    if (extended || (pinch && curled < 3) || curled < 2) fistTarget = 0
    else if (curled >= 3) fistTarget = 1
    return true
  }

  function blendJoint(joint, weight, rotation = joint.rest) {
    joint.bone.quaternion.copy(rotation).slerp(joint.closed, weight)
    joint.bone.position.copy(joint.position).lerp(joint.closedPosition, weight)
    joint.bone.updateWorldMatrix(false, false)
  }

  function display(delta, snap = false) {
    const wristAlpha = snap ? 1 : response(delta, displayPalm.angleTo(targetPalm))
    displayPalm.slerp(targetPalm, wristAlpha)
    fist += (fistTarget - fist) * (snap ? 1 : alpha(delta, fistTarget > fist ? 0.068 : 0.026))
    applyPalmFrame(rig, displayPalm, 1)
    rig.restElapsed = 0

    for (const finger of fingers) {
      finger.shownExtension = MathUtils.lerp(finger.shownExtension, finger.extension,
        snap ? 1 : response(delta, Math.abs(finger.extension - finger.shownExtension)))
      blendJoint(finger.support, fist, targetRotation.copy(finger.support.rest).slerp(finger.support.open, finger.shownExtension))
      for (const segment of finger.segments) {
        const step = snap ? 1 : response(delta, Math.max(Math.abs(wrap(segment.target.curl - segment.display.curl)),
          Math.abs(segment.target.spread - segment.display.spread)))
        const shown = segment.display
        shown.curl += wrap(segment.target.curl - shown.curl) * step
        shown.spread += (segment.target.spread - shown.spread) * step
        const plane = Math.cos(shown.spread)
        direction.copy(finger.longitudinal).multiplyScalar(Math.cos(shown.curl) * plane)
          .addScaledVector(inward, Math.sin(shown.curl) * plane)
          .addScaledVector(finger.lateral, Math.sin(shown.spread))
          .applyQuaternion(displayPalm)
        segment.bone.parent.getWorldQuaternion(parentInverse).invert()
        targetRotation.setFromUnitVectors(segment.bindDirection, direction.applyQuaternion(parentInverse))
          .multiply(segment.bindLocal)
        // Preserve knuckle spread and thumb opposition. Straight distal joints
        // follow the authored extension instead of chasing noisy tip directions.
        if (segment !== finger.segments[0]) targetRotation.slerp(segment.calibration.open, finger.shownExtension)
        blendJoint(segment.calibration, fist, targetRotation)
      }
    }
  }

  function reset() {
    lastSample = null
    flipAt = -Infinity
    targetPalm.copy(rig.frontPalmFrame)
    displayPalm.copy(targetPalm)
    lastAccepted = null
    fistTarget = 0
    fist = 0
    for (const finger of fingers) {
      const { support, segments } = finger
      finger.shownExtension = finger.extension = 0
      blendJoint(support, 0)
      for (const segment of segments) {
        segment.target = { ...segment.restAngles }
        segment.display = { ...segment.restAngles }
        blendJoint(segment.calibration, 0)
      }
    }
  }

  return {
    accept: read,
    display,
    fixture(landmarks) {
      reset()
      read(landmarks, 0)
      display(0, true)
    },
    reset,
  }
}
