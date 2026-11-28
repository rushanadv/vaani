import { Quaternion, Vector3 } from 'three'
import { BONE_MAP } from './boneMap.js'
import { FINGER_LANDMARKS } from '../../landmarks.js'
import { applyPalmFrame, palmFrame, REST_RETURN_SECONDS, validDirection } from '../poseSolver.js'

const SCENE_UP = new Vector3(0, 1, 0)
const FRONT_PALM_YAW = { Left: Math.PI, Right: 0 }
const LANDMARK_COUNT = 21

export function createHandRigs(model) {
  const skin = model.getObjectByProperty('isSkinnedMesh', true)
  if (!skin) throw new Error('The hand model has no skinned mesh')
  const { bones, boneInverses } = skin.skeleton
  const inverseBinds = new Map(bones.map((bone, i) => [bone.name, boneInverses[i]]))
  const boneByName = new Map(bones.map((bone) => [bone.name, bone]))

  function bindInParentSpace(bone, parent) {
    return inverseBinds.get(bone.name).clone().invert().premultiply(inverseBinds.get(parent.name))
  }

  function bindLocalRotation(bone) {
    const rotation = new Quaternion()
    bindInParentSpace(bone, bone.parent).decompose(new Vector3(), rotation, new Vector3())
    return rotation.normalize()
  }

  model.updateWorldMatrix(true, true)
  return Object.entries(BONE_MAP).map(([label, mapping]) => {
    const cuff = boneByName.get(mapping.cuff)
    const wrist = boneByName.get(mapping.wrist)
    if (!cuff || wrist?.parent !== cuff) throw new Error(`Invalid cuff and wrist hierarchy for ${label}`)

    const bindPalmPoint = (name) => new Vector3().setFromMatrixPosition(bindInParentSpace(boneByName.get(name), cuff.parent))
    const bindPalm = new Quaternion()
    if (!palmFrame(
      bindPalmPoint(mapping.wrist),
      bindPalmPoint(mapping.fingers.index[0]),
      bindPalmPoint(mapping.fingers.middle[0]),
      bindPalmPoint(mapping.fingers.pinky[0]),
      bindPalm,
    )) throw new Error(`Invalid bind palm frame for ${label}`)

    // The terminal tip nodes have no skin weights. Their authored translations
    // still provide the directions for the last weighted bones in the chains.
    const segments = Object.entries(mapping.fingers).flatMap(([finger, names]) => {
      let parent = wrist
      const chain = names.map((name) => {
        const bone = parent.children.find((node) => node.isBone && node.name === name)
        if (!bone || boneByName.get(name) !== bone) throw new Error(`Expected finger bone ${name} under ${parent.name}`)
        parent = bone
        return bone
      })
      return chain.slice(0, -1).map((bone, i) => {
        const child = chain[i + 1]
        const bindLocal = bindLocalRotation(bone)
        const bindOffset = i === 2 ? child.position.clone()
          : new Vector3().setFromMatrixPosition(bindInParentSpace(child, bone))
        if (!validDirection(bindOffset)) throw new Error(`Invalid bind offset for ${child.name}`)
        const bindDirection = bindOffset.normalize().applyQuaternion(bindLocal)
        bone.quaternion.copy(bindLocal)
        return {
          bone, child, bindLocal, bindDirection,
          from: FINGER_LANDMARKS[finger][i],
          to: FINGER_LANDMARKS[finger][i + 1],
        }
      })
    })

    const rig = {
      label, cuff, wrist, segments,
      cuffBindLocal: bindLocalRotation(cuff),
      wristBindLocal: bindLocalRotation(wrist),
      bindPalmInverse: bindPalm.invert(),
      frontPalmFrame: new Quaternion().setFromAxisAngle(SCENE_UP, FRONT_PALM_YAW[label]),
      points: Array.from({ length: LANDMARK_COUNT }, () => new Vector3()),
      restElapsed: REST_RETURN_SECONDS,
    }
    applyPalmFrame(rig, rig.frontPalmFrame, 1)
    return rig
  })
}
