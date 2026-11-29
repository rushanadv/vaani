// Import this module from a Vite dev page and call bake(signIds).
// The returned PNG data URLs go in public/signs/orbs/<sign_id>.png.
import { ACESFilmicToneMapping, Box3, Color, DirectionalLight, HemisphereLight, OrthographicCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createPolyOneAdapter } from '../src/rigs/polyone/index.js'

export async function bake(signIds) {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
  renderer.setSize(256, 256)
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = ACESFilmicToneMapping
  const model = await new GLTFLoader().loadAsync('/models/hands.glb')
  const scene = new Scene()
  scene.add(new HemisphereLight('#fff9eb', '#758697', 2.15))
  for (const [at, color, strength] of [[[2, 3, 4], '#fff5e2', 2.5], [[-2, 1, -3], '#b9ffe8', 1.9]]) {
    const light = new DirectionalLight(new Color(color), strength)
    light.position.set(...at)
    scene.add(light)
  }
  const camera = new OrthographicCamera(-1, 1, 1, -1, .01, 20)
  const output = {}
  for (const signId of signIds) {
    const data = await fetch('/signs/data/' + signId + '.json').then(r => r.json())
    const side = data.handsUsed === 'left' ? 'left' : 'right'
    const candidate = data.frames.filter(f => f[side] && f[side + 'Image'] && f.t > .18 && f.t < data.duration - .15)
      .sort((a, b) => a[side + 'Image'][0][1] - b[side + 'Image'][0][1])[0]
    const adapter = createPolyOneAdapter(model.scene)
    scene.add(adapter.mount)
    for (const hand of adapter.hands) hand.showRecordedPose(hand.label.toLowerCase() === side ? candidate[side].map(([x,y,z]) => ({x,y,z})) : null)
    scene.updateMatrixWorld(true)
    const skin = adapter.mount.getObjectByProperty('isSkinnedMesh', true)
    const index = skin.geometry.index
    const draw = skin.geometry.groups.find(group => skin.material[group.materialIndex].visible)
    const bounds = new Box3()
    const position = new Vector3()
    for (let i = draw.start; i < draw.start + draw.count; i++) {
      skin.getVertexPosition(index.getX(i), position)
      bounds.expandByPoint(skin.localToWorld(position))
    }
    const center = bounds.getCenter(new Vector3())
    const box = bounds.getSize(new Vector3())
    const size = Math.max(box.x, box.y, box.z) * .61
    camera.left = -size
    camera.right = size
    camera.top = size
    camera.bottom = -size
    camera.position.copy(center).add(new Vector3(.13, .13, 2))
    camera.lookAt(center)
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
    output[signId] = { image: renderer.domElement.toDataURL('image/png'), t: candidate.t }
    scene.remove(adapter.mount)
    adapter.dispose()
  }
  renderer.dispose()
  return output
}
