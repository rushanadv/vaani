// Offline render of the supplied, unrigged mascot. Import from a Vite dev
// page and call createMiraRenderer(), then sample each gesture to RGBA frames.
// Asset preparation uses gltf-transform optimize with --compress meshopt,
// --texture-compress webp, --texture-size 1024 and --simplify-ratio 0.08.
import { ACESFilmicToneMapping, Bone, Box3, DirectionalLight, Float32BufferAttribute, Group, HemisphereLight,
  MathUtils, OrthographicCamera, Scene, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3, WebGLRenderer } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

const TAU = Math.PI * 2

// Lightweight shoulder and elbow weights for the greeting and celebration.
// Coordinates are relative to the center of the supplied mesh.
function gestureRig(model, center) {
  const source = model.getObjectByProperty('isMesh', true)
  const geometry = source.geometry.clone()
  const p = geometry.attributes.position
  const n = geometry.attributes.normal
  const position = new Float32Array(p.count * 3)
  const normal = n && new Float32Array(n.count * 3)
  for (let i = 0; i < p.count; i++) {
    position.set([p.getX(i), p.getY(i), p.getZ(i)], i * 3)
    if (n) normal.set([n.getX(i), n.getY(i), n.getZ(i)], i * 3)
  }
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  if (n) geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3))
  geometry.applyMatrix4(source.matrixWorld)
  geometry.translate(-center.x, -center.y, -center.z)

  const roots = new Uint16Array(p.count * 4)
  const weights = new Float32Array(p.count * 4)
  const centered = geometry.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = centered.getX(i), y = centered.getY(i)
    const edge = MathUtils.lerp(.155, .22, MathUtils.smoothstep(.48 - y, 0, .34))
    const mask = MathUtils.smoothstep(Math.abs(x), edge - .035, edge + .02) *
      MathUtils.smoothstep(y, -.205, -.135) * (1 - MathUtils.smoothstep(y, .48, .57))
    const bend = 1 - MathUtils.smoothstep(y, .165, .29)
    const joint = x >= 0 ? 1 : 3
    roots.set([0, joint, joint + 1, 0], i * 4)
    weights.set([1 - mask, mask * (1 - bend), mask * bend, 0], i * 4)
  }
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(roots, 4))
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
  const body = new Bone()
  const arms = [1, -1].map(side => {
    const shoulder = new Bone(), elbow = new Bone()
    shoulder.position.set(side * .185, .49, 0)
    elbow.position.set(side * .089, -.247, 0)
    body.add(shoulder)
    shoulder.add(elbow)
    return { shoulder, elbow, side }
  })
  const mesh = new SkinnedMesh(geometry, source.material)
  mesh.frustumCulled = false
  mesh.add(body)
  mesh.updateMatrixWorld(true)
  mesh.bind(new Skeleton([body, ...arms.flatMap(({ shoulder, elbow }) => [shoulder, elbow])]))
  return { mesh, arms }
}

export async function createMiraRenderer() {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
  renderer.setSize(320, 320)
  renderer.setClearColor(0, 0)
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.1
  const { scene: model } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/mascot/mira.glb')
  const scene = new Scene()
  const modelBounds = new Box3().setFromObject(model)
  const center = modelBounds.getCenter(new Vector3())
  const size = modelBounds.getSize(new Vector3())
  const { mesh, arms } = gestureRig(model, center)
  const rig = new Group()
  rig.add(model, mesh)
  model.position.sub(center)
  scene.add(rig)
  scene.add(new HemisphereLight('#fff8ea', '#85a89c', 2.15))
  for (const [position, color, intensity] of [[[2, 3, 4], '#fff6df', 2.4], [[-2, 1, -3], '#bdffe7', 2.3]]) {
    const light = new DirectionalLight(color, intensity)
    light.position.set(...position)
    scene.add(light)
  }
  const extent = Math.max(size.x, size.y, size.z) * .66
  const camera = new OrthographicCamera(-extent, extent, extent, -extent, .01, extent * 20)
  camera.position.set(extent * .17, extent * .43, extent * 5)
  camera.lookAt(0, 0, 0)

  function frame(gesture, t, angle) {
    const s = Math.sin(Math.PI * t) ** 2
    const raisesArms = gesture === 'wave' || gesture === 'celebrate'
    mesh.visible = raisesArms
    model.visible = !raisesArms
    if (raisesArms) {
      for (const { shoulder, elbow, side } of arms) {
        const lift = gesture === 'wave' && side < 0 ? 0 : Math.sin(Math.PI * t) ** .65
        shoulder.rotation.z = side * (gesture === 'wave' ? 1.9 : 1.60) * lift
        elbow.rotation.z = side * (.38 + .23 * Math.sin(t * TAU * 3)) * lift
      }
    }
    const yaw = {
      idle: .035 * Math.sin(TAU * t),
      wave: .12 * Math.sin(TAU * 2 * t) * s,
      celebrate: .14 * Math.sin(TAU * 2 * t) * s,
      encourage: -.12 * s,
      think: .22 * s,
    }[gesture]
    rig.rotation.set(
      gesture === 'encourage' ? .15 * Math.sin(TAU * t * 2) * s : 0,
      angle + yaw,
      gesture === 'wave' ? .06 * Math.sin(TAU * 2.5 * t) * s :
        gesture === 'think' ? -.16 * s : gesture === 'celebrate' ? .11 * Math.sin(TAU * t) : .035 * Math.sin(TAU * t),
    )
    rig.position.y = size.y * (gesture === 'celebrate'
      ? .12 * Math.abs(Math.sin(TAU * t)) * s : .017 * Math.sin(TAU * t))
    rig.scale.set(1 - .012 * s, 1 + .015 * s, 1 - .012 * s)
    renderer.render(scene, camera)
    return renderer.domElement.toDataURL('image/png')
  }
  return { frame, size: size.toArray(), dispose: () => renderer.dispose() }
}
