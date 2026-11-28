import { MathUtils, Quaternion, Vector3 } from 'three'
import { convertLandmark, FINGER_LANDMARKS } from './landmarks.js'

export const GESTURE_LABELS = {
  bind: 'GLB bind pose', open: 'Open palm', fist: 'Fist',
  point: 'Point', victory: 'V', pinch: 'Thumb-index pinch',
}

const FOLD = [62, 87, 67]
const EXTEND = [-5, -6, -4]
const CURLS = {
  open: { thumb: [-8, -8, -5], index: EXTEND, middle: EXTEND, ring: EXTEND, pinky: EXTEND },
  fist: { thumb: [34, 22, 38], index: FOLD, middle: FOLD, ring: FOLD, pinky: [67, 93, 73] },
  point: { thumb: [29, 19, 36], index: EXTEND, middle: FOLD, ring: FOLD, pinky: FOLD },
  victory: { thumb: [31, 20, 36], index: EXTEND, middle: EXTEND, ring: FOLD, pinky: FOLD },
  pinch: { thumb: [0, 0, 0], index: [42, 78, 40], middle: EXTEND, ring: EXTEND, pinky: EXTEND },
}

function bendFinger(points, bind, finger, curls, spread = 0) {
  const chain = FINGER_LANDMARKS[finger]
  const palmUp = new Vector3(0, 0, 1)
  const toward = finger === 'thumb'
    ? bind[9].clone().sub(bind[1]).addScaledVector(palmUp, 0.06).normalize()
    : palmUp
  const accumulated = new Quaternion().setFromAxisAngle(palmUp, MathUtils.degToRad(spread))
  const axis = bind[chain[1]].clone().sub(bind[chain[0]]).applyQuaternion(accumulated).cross(toward).normalize()
  for (let i = 0; i < 3; i++) {
    const from = chain[i], to = chain[i + 1]
    const segment = bind[to].clone().sub(bind[from]).applyQuaternion(accumulated)
    const flex = new Quaternion().setFromAxisAngle(axis, MathUtils.degToRad(curls[i]))
    accumulated.premultiply(flex)
    points[to].copy(points[from]).add(segment.applyQuaternion(flex))
  }
}

function reachPinch(points, bind) {
  const chain = FINGER_LANDMARKS.thumb
  const goal = points[8]
  const root = points[1].clone()
  const lengths = chain.slice(0, -1).map((id, i) => bind[id].distanceTo(bind[chain[i + 1]]))
  // Keep each thumb segment at its GLB length while bringing its tip to the index.
  for (let pass = 0; pass < 60; pass++) {
    points[4].copy(goal)
    for (let i = 2; i >= 0; i--) {
      const child = points[chain[i + 1]], joint = points[chain[i]]
      joint.sub(child).setLength(lengths[i]).add(child)
    }
    points[1].copy(root)
    for (let i = 0; i < 3; i++) {
      const joint = points[chain[i]], child = points[chain[i + 1]]
      child.sub(joint).setLength(lengths[i]).add(joint)
    }
  }
}

export function createGestureFixtures(bind) {
  const fixtures = { bind: bind.map((point) => convertLandmark(point)) }
  const spreadSide = Math.sign(bind[5].x - bind[17].x)
  for (const [pose, curls] of Object.entries(CURLS)) {
    const points = bind.map((point) => point.clone())
    for (const [finger, angles] of Object.entries(curls)) {
      const spread = pose === 'victory' ? ({ index: -12, middle: 12 }[finger] ?? 0) * spreadSide : 0
      bendFinger(points, bind, finger, angles, spread)
    }
    if (pose === 'pinch') reachPinch(points, bind)
    fixtures[pose] = points.map((point) => convertLandmark(point))
  }
  return fixtures
}
