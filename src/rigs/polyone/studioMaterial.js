import { DataTexture, LinearFilter, RepeatWrapping, RGBAFormat } from 'three'

export function prepareStudioHands(mount) {
  const size = 32
  const pixels = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const grain = Math.sin(i * 127.1) * 4
    pixels.set([128 + grain, 128 - grain, 255, 255], i * 4)
  }
  const normal = new DataTexture(pixels, size, size, RGBAFormat)
  normal.wrapS = normal.wrapT = RepeatWrapping
  normal.repeat.set(7, 7)
  normal.magFilter = normal.minFilter = LinearFilter
  normal.needsUpdate = true
  mount.traverse(object => {
    if (!object.isSkinnedMesh) return
    for (const material of [object.material].flat()) {
      if (!material.normalMap) {
        material.normalMap = normal
        material.normalScale.set(.32, .32)
      }
      material.roughness = .58
      material.needsUpdate = true
    }
  })
  return () => normal.dispose()
}
