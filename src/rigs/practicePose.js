import { MathUtils, Matrix3, Matrix4, Quaternion, Vector3 } from 'three'
import { convertLandmark, FINGER_LANDMARKS } from '../landmarks.js'
import { applyPalmFrame, validDirection } from './poseSolver.js'

export const BONE_SPEED = 18
const limits = [[-20, 90], [0, 110], [0, 80]].map(pair => pair.map(MathUtils.degToRad))
const THUMB = [[-45, 95], [-20, 90], [-12, 85]].map(pair => pair.map(MathUtils.degToRad))
const SPREAD = MathUtils.degToRad(22)
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle))

// The eigenvector of the smallest covariance eigenvalue is the normal of
// the orthogonal least-squares plane. Shifted power iteration finds it.
export function fitPalm(points, out) {
  const palm = [0, 5, 9, 13, 17].map(i => points[i])
  if (!palm.every(p => Number.isFinite(p.x + p.y + p.z))) return false
  const center = palm.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(palm.length)
  const across = points[5].clone().sub(points[17])
  const along = center.clone().sub(points[0])
  const normal = across.clone().cross(along)
  if (!validDirection(normal)) return false
  let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0
  for (const point of palm) {
    const {x,y,z} = point.clone().sub(center)
    xx += x*x; yy += y*y; zz += z*z
    xy += x*y; xz += x*z; yz += y*z
  }
  const trace = xx + yy + zz
  const inverseOrder = new Matrix3().set(trace-xx,-xy,-xz,-xy,trace-yy,-yz,-xz,-yz,trace-zz)
  normal.normalize()
  for (let i = 0; i < 24; i++) normal.applyMatrix3(inverseOrder).normalize()
  along.projectOnPlane(normal).normalize()
  across.crossVectors(along, normal).normalize()
  out.setFromRotationMatrix(new Matrix4().makeBasis(across, along, normal))
  return true
}

export function createPracticePose(rig) {
  const palm = new Quaternion(), displayed = new Quaternion()
  const inverse = new Quaternion(), parent = new Quaternion(), rotation = new Quaternion()
  const direction = new Vector3()
  const points = Array.from({length: 21}, () => new Vector3())
  const fingers = Object.values(FINGER_LANDMARKS).map((ids, f) => {
    const segments = rig.segments.filter(segment => ids.includes(segment.from))
    // The point cloud is measured in the existing rig's neutral pose, with
    // opposite palm normal signs for the two anatomical hands.
    const basis = rig.frontPalmFrame.clone().invert()
    const inward = new Vector3(0, 0, rig.label === 'Left' ? -1 : 1)
    const rest = segments[0].child.getWorldPosition(new Vector3())
      .sub(segments[0].bone.getWorldPosition(new Vector3())).applyQuaternion(basis)
    const forward = rest.projectOnPlane(inward).normalize()
    const lateral = inward.clone().cross(forward).normalize()
    return { segments, forward, lateral, inward, thumb: f === 0 }
  })
  const offsets = new Map(rig.segments.map(segment => [segment.child, segment.child.position.clone()]))
  let initialized = false

  function reset() {
    initialized = false
    for (const [object, position] of offsets) object.position.copy(position)
  }

  function update(landmarks, ratios, delta) {
    landmarks.forEach((p, i) => convertLandmark(p, points[i]))
    if (!fitPalm(points, palm)) return false
    const factor = 1 - Math.exp(-delta * BONE_SPEED)
    if (!initialized) displayed.copy(palm)
    else displayed.slerp(palm, factor)
    initialized = true
    inverse.copy(palm).invert()
    applyPalmFrame(rig, displayed, 1)

    for (const { segments, forward, lateral, inward, thumb } of fingers) {
      let curl = 0, spread = 0, nextCurl = 0
      for (const [index, segment] of segments.entries()) {
        const { bone, child, bindLocal, bindDirection, from, to } = segment
        direction.subVectors(points[to], points[from])
        if (!validDirection(direction) || direction.lengthSq() < 0.004 ** 2) break
        direction.normalize().applyQuaternion(inverse)
        const measured = Math.atan2(direction.dot(inward), direction.dot(forward))
        const [min, max] = (thumb ? THUMB : limits)[index]
        // For the non-thumb chain, only the MCP sets the flexion plane.
        nextCurl = curl + MathUtils.clamp(wrap(measured - curl), min, max)
        if (index === 0 || thumb) {
          spread = MathUtils.clamp(Math.asin(MathUtils.clamp(direction.dot(lateral), -1, 1)),
            thumb ? -1 : -SPREAD, thumb ? 1 : SPREAD)
        }
        const plane = Math.cos(spread)
        direction.copy(forward).multiplyScalar(Math.cos(nextCurl) * plane)
          .addScaledVector(inward, Math.sin(nextCurl) * plane)
          .addScaledVector(lateral, Math.sin(spread)).applyQuaternion(displayed)
        bone.parent.getWorldQuaternion(parent).invert()
        rotation.setFromUnitVectors(bindDirection, direction.applyQuaternion(parent)).multiply(bindLocal)
        bone.quaternion.slerp(rotation, factor)
        const lengthCorrection = ratios?.[from] ? MathUtils.clamp(ratios[from], .85, 1.15) : 1
        child.position.copy(offsets.get(child)).multiplyScalar(lengthCorrection)
        bone.updateWorldMatrix(false, true)
        curl = nextCurl
      }
    }
    return true
  }
  return { update, reset }
}
