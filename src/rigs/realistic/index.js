import { Group, Quaternion, Vector3 } from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { FINGER_LANDMARKS } from '../../landmarks.js'
import { applyPalmFrame, palmFrame, REST_RETURN_SECONDS } from '../poseSolver.js'
import { createTrackedHand } from '../trackedHand.js'
import { createRealisticPose } from './pose.js'

export const REALISTIC_ASSET_PATHS = ['models/realistic/left.glb', 'models/realistic/right.glb']

const SLOTS = [
  { label: 'Left', suffix: 'L', x: -0.16, frontYaw: Math.PI },
  { label: 'Right', suffix: 'R', x: 0.16, frontYaw: 0 },
]
const DISPLAY_SCALE = 0.15
const SCENE_UP = new Vector3(0, 1, 0)
const FINGER_IDS = {
  thumb: ['08', '09', '010', '051'],
  index: ['017', '018', '019', '053'],
  middle: ['025', '026', '027', '056'],
  ring: ['033', '034', '035', '059'],
  pinky: ['041', '042', '043', '062'],
}

function calibrateHand(skin, { label, suffix, frontYaw }) {
  const { bones, boneInverses } = skin.skeleton
  const byName = new Map(bones.map((bone) => [bone.name, bone]))
  const inverses = new Map(bones.map((bone, index) => [bone, boneInverses[index]]))
  const cuff = byName.get(`pulse${suffix}_01`)
  const wrist = byName.get(`hand${suffix}_02`)
  const supports = {
    thumb: '03', index: '012', middle: '020', ring: '028', pinky: '036',
  }
  if (wrist?.parent !== cuff || !cuff) throw new Error(`Invalid realistic wrist chain for ${label}`)

  function bindRotation(bone, ancestor = bone.parent) {
    const rotation = new Quaternion()
    inverses.get(bone).clone().invert().premultiply(inverses.get(ancestor))
      .decompose(new Vector3(), rotation, new Vector3())
    return rotation.normalize()
  }

  const cuffBindLocal = bindRotation(cuff)
  const wristBindLocal = bindRotation(wrist)
  cuff.quaternion.copy(cuffBindLocal)
  wrist.quaternion.copy(wristBindLocal)

  const segments = Object.entries(FINGER_IDS).flatMap(([finger, ids]) => {
    const support = byName.get(`${finger}_base${suffix}_${supports[finger]}`)
    if (!support) throw new Error(`Missing realistic ${label} ${finger} base`)
    // Four finger bases sit below an unweighted bridge with no usable inverse
    // bind. Recover their rotation relative to the weighted wrist instead.
    if (support.parent === wrist) support.quaternion.copy(bindRotation(support))
    else {
      if (support.parent.parent !== wrist) throw new Error('Unexpected realistic finger bridge')
      support.quaternion.copy(bindRotation(support, wrist).premultiply(support.parent.quaternion.clone().invert()))
    }

    const chain = ids.map((id, index) => {
      const node = index === 3 ? '03' + suffix + '_end' : '0' + (index + 1) + suffix
      return byName.get(`${finger}_${node}_${id}`)
    })
    return chain.slice(0, 3).map((bone, index) => {
      const child = chain[index + 1]
      if (!bone || child?.parent !== bone || bone.parent !== (index === 0 ? support : chain[index - 1])) {
        throw new Error(`Invalid realistic ${label} ${finger} chain`)
      }
      const bindLocal = bindRotation(bone)
      bone.quaternion.copy(bindLocal)
      // The terminal marker has no skin weights; its authored offset is the tip.
      const bindDirection = child.position.clone().normalize().applyQuaternion(bindLocal)
      const [from, to] = FINGER_LANDMARKS[finger].slice(index, index + 2)
      return { bone, child, bindLocal, bindDirection, from, to }
    })
  })

  cuff.updateWorldMatrix(true, true)
  const inParent = (bone) => cuff.parent.worldToLocal(bone.getWorldPosition(new Vector3()))
  const base = (finger) => segments.find(({ from }) => from === FINGER_LANDMARKS[finger][0]).bone
  const palm = new Quaternion()
  if (!palmFrame(inParent(wrist), inParent(base('index')), inParent(base('middle')), inParent(base('pinky')), palm)) {
    throw new Error(`Invalid realistic bind palm for ${label}`)
  }

  const frontPalmFrame = new Quaternion().setFromAxisAngle(SCENE_UP, frontYaw)
  const rig = {
    label, cuff, wrist, segments, cuffBindLocal, wristBindLocal, frontPalmFrame,
    bindPalmInverse: palm.invert(), restElapsed: REST_RETURN_SECONDS,
    points: Array.from({ length: 21 }, () => new Vector3()),
  }
  applyPalmFrame(rig, frontPalmFrame, 1)
  return rig
}

export function createRealisticAdapter(assets) {
  const mount = new Group()
  const materials = []
  const hands = SLOTS.map((slot, index) => {
    const { scene, animations } = assets[index]
    const model = clone(scene)
    const handMount = new Group()
    // The left file already contains mirrored geometry, skin, and winding.
    handMount.scale.setScalar(DISPLAY_SCALE)
    handMount.add(model)
    mount.add(handMount)
    const skin = model.getObjectByProperty('isSkinnedMesh', true)
    if (!skin) throw new Error(`Missing realistic ${slot.label} skin`)

    // The supplied Open/Close clips remain in the assets. No mixer is created.
    const rig = calibrateHand(skin, slot)
    const cuff = rig.cuff.getWorldPosition(new Vector3())
    handMount.position.set(slot.x - cuff.x, -cuff.y, -cuff.z)
    const material = skin.material.clone()
    material.specularIntensity *= 0.55
    materials.push(material)
    skin.material = material
    skin.frustumCulled = false
    const pose = createRealisticPose(rig, animations.find(({ name }) => name === 'Open/Close'))
    return {
      ...createTrackedHand(rig, material, pose),
      sampleRecording(landmarks, timestamp, delta) {
        const accepted = pose.accept(landmarks, timestamp)
        if (accepted) pose.display(delta, timestamp === 0)
      },
    }
  })
  mount.updateMatrixWorld(true)
  return { mount, hands, dispose: () => materials.forEach((material) => material.dispose()) }
}
