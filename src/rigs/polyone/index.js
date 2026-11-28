import { Group } from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { createHandRigs } from './handRig.js'
import { createTrackedHand } from '../trackedHand.js'
import { splitHandDraws } from './handVisibility.js'

export const POLYONE_ASSET_PATH = 'models/hands.glb'

const DISPLAY_YAW = Math.PI

export function createPolyOneAdapter(scene) {
  const model = clone(scene)
  const mount = new Group()
  // Fixed selfie slots: anatomical Left on screen-left and Right on screen-right.
  mount.rotation.y = DISPLAY_YAW
  mount.add(model)

  // Keep Idle inactive so it cannot overwrite either solver or diagnostics.
  const rigs = createHandRigs(model)
  const draws = splitHandDraws(model, rigs)
  model.getObjectByProperty('isSkinnedMesh', true).frustumCulled = false
  mount.updateMatrixWorld(true)

  const hands = rigs.map((rig) => createTrackedHand(rig, draws.materials[rig.label]))
  return { mount, hands, dispose: draws.dispose }
}
