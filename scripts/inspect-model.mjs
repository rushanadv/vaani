import { readFile } from 'node:fs/promises'
import { Box3, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

import { POLYONE_ASSET_PATH } from '../src/rigs/polyone/index.js'

const modelUrl = new URL('../public/' + POLYONE_ASSET_PATH, import.meta.url)
const buffer = await readFile(modelUrl)

// The rig and geometry can be inspected without decoding the embedded texture.
globalThis.self ??= globalThis
globalThis.createImageBitmap ??= async () => ({ width: 1, height: 1 })

const { scene, animations } = await new GLTFLoader().parseAsync(
  buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
  '',
)
scene.updateMatrixWorld(true)

const meshes = []
const bones = []
const printVector = (value) => value.toArray().map((n) => Number(n.toFixed(6))).join(', ')
const label = (node) => node.name || '(unnamed)'
scene.traverse((node) => {
  if (node.isMesh) meshes.push(node)
  if (node.isBone) bones.push(node)
})

console.log('Meshes')
for (const mesh of meshes) {
  console.log(`  ${label(mesh)} (${mesh.type}, ${mesh.geometry.attributes.position.count} vertices)`)
}
console.log('\nSkinned meshes')
for (const mesh of meshes.filter((mesh) => mesh.isSkinnedMesh)) {
  console.log(`  ${label(mesh)} (${mesh.skeleton.bones.length} bones)`)
}

function printBone(bone, depth = 1) {
  console.log(`${'  '.repeat(depth)}${label(bone)}`)
  for (const child of bone.children.filter((node) => node.isBone)) printBone(child, depth + 1)
}
console.log('\nBone hierarchy')
for (const bone of bones.filter((bone) => !bone.parent?.isBone)) printBone(bone)

console.log('\nNode transforms (local position, quaternion xyzw, scale, world position)')
scene.traverse((node) => {
  console.log(
    `  ${label(node)}: position [${printVector(node.position)}], ` +
    `quaternion [${printVector(node.quaternion)}], scale [${printVector(node.scale)}], ` +
    `world position [${printVector(node.getWorldPosition(new Vector3()))}]`,
  )
})

console.log('\nAnimations')
if (animations.length === 0) console.log('  None')
for (const clip of animations) {
  console.log(`  ${clip.name}: ${clip.duration.toFixed(3)} s, ${clip.tracks.length} tracks`)
}

const bounds = new Box3().setFromObject(scene, true)
console.log('\nModel bounding box (world units, XYZ)')
console.log(`  Min: [${printVector(bounds.min)}]`)
console.log(`  Max: [${printVector(bounds.max)}]`)
console.log(`  Size: [${printVector(bounds.getSize(new Vector3()))}]`)

const { BONE_MAP } = await import('../src/rigs/polyone/boneMap.js')
const { FINGER_LANDMARKS } = await import('../src/landmarks.js')
console.log('\nMediaPipe mapping (each bone aims toward the next landmark, except terminal tips)')
console.log('  Landmark / Joint | Left | Right')
console.log(`  0 / wrist (bind-local) | ${BONE_MAP.Left.wrist} | ${BONE_MAP.Right.wrist}`)
console.log(`  0, 5, 9, 17 / cuff (palm rotation) | ${BONE_MAP.Left.cuff} | ${BONE_MAP.Right.cuff}`)
for (const [finger, landmarks] of Object.entries(FINGER_LANDMARKS)) {
  for (const [index, landmark] of landmarks.entries()) {
    const range = index === 3 ? `${landmark} (tip)` : `${landmark} → ${landmarks[index + 1]}`
    console.log(`  ${range} / ${finger} | ${BONE_MAP.Left.fingers[finger][index]} | ${BONE_MAP.Right.fingers[finger][index]}`)
  }
}
const mapped = new Set()
for (const { cuff, wrist, fingers } of Object.values(BONE_MAP)) {
  const wristBone = bones.find((bone) => bone.name === wrist)
  if (wristBone?.parent.name !== cuff) throw new Error(`Expected ${wrist} under ${cuff}`)
  mapped.add(cuff)
  mapped.add(wrist)
  for (const chain of Object.values(fingers)) {
    let parent = wrist
    for (const name of chain) {
      const bone = bones.find((entry) => entry.name === name)
      if (bone?.parent.name !== parent) throw new Error(`Expected ${name} under ${parent}`)
      mapped.add(name)
      parent = name
    }
  }
}
console.log(`  Unmapped ancestors: ${bones.filter((bone) => !mapped.has(bone.name)).map(label).join(', ')}`)
console.log('  No missing joints. Left ring joint 3 has the unusual export suffix _00.')
