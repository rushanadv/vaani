import { HAND_SIDES } from '../../handIdentity.js'

// Keep one SkinnedMesh and one skeleton. Reorder only the draw indices so each
// anatomical hand gets its own material instance and independent opacity.
export function splitHandDraws(model, rigs) {
  const skin = model.getObjectByProperty('isSkinnedMesh', true)
  const geometry = skin.geometry.clone()
  const { skinIndex, skinWeight } = geometry.attributes
  const boneSides = new Map()
  for (const { cuff, label } of rigs) cuff.traverse((bone) => boneSides.set(bone, label))

  const vertexSides = Array.from({ length: skinIndex.count }, (_, vertex) => {
    const sides = new Set()
    for (let influence = 0; influence < skinWeight.itemSize; influence++) {
      if (skinWeight.getComponent(vertex, influence) <= 0) continue
      const bone = skin.skeleton.bones[skinIndex.getComponent(vertex, influence)]
      sides.add(boneSides.get(bone))
    }
    const [side] = sides
    if (sides.size !== 1 || !side) throw new Error(`Ambiguous hand weights at vertex ${vertex}`)
    return side
  })

  const indices = Object.fromEntries(HAND_SIDES.map((side) => [side, []]))
  for (let i = 0; i < geometry.index.count; i += 3) {
    const a = geometry.index.getX(i), b = geometry.index.getX(i + 1), c = geometry.index.getX(i + 2)
    const side = vertexSides[a]
    if (side !== vertexSides[b] || side !== vertexSides[c]) throw new Error('Triangle spans both hands')
    indices[side].push(a, b, c)
  }

  geometry.setIndex(HAND_SIDES.flatMap((side) => indices[side]))
  geometry.clearGroups()
  let offset = 0
  const materials = HAND_SIDES.map((side, i) => {
    geometry.addGroup(offset, indices[side].length, i)
    offset += indices[side].length
    return skin.material.clone()
  })
  skin.geometry = geometry
  skin.material = materials
  return {
    materials: Object.fromEntries(HAND_SIDES.map((side, i) => [side, materials[i]])),
    dispose() {
      geometry.dispose()
      materials.forEach((material) => material.dispose())
    },
  }
}
