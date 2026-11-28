import { Suspense, useLayoutEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { ContactShadows, Environment, Lightformer, OrbitControls, useGLTF } from '@react-three/drei'
import { ACESFilmicToneMapping, Box3, DataTexture, LinearFilter, MathUtils, RepeatWrapping, RGBAFormat, SkeletonHelper, SRGBColorSpace, Vector3 } from 'three'
import { createPolyOneAdapter, POLYONE_ASSET_PATH } from './rigs/polyone/index.js'
import { createRealisticAdapter, REALISTIC_ASSET_PATHS } from './rigs/realistic/index.js'
import { samplePose } from './practiceTracking.js'
import { Bloom, DepthOfField, EffectComposer, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import FingerOverlay from './FingerOverlay.jsx'
import { createGestureFixtures } from './gestureFixtures.js'
import { WRIST_POSES, WristMarkers } from './WristDiagnostics.jsx'

const MODELS = {
  polyone: { paths: [POLYONE_ASSET_PATH], create: ([{ scene }]) => createPolyOneAdapter(scene) },
  realistic: { paths: REALISTIC_ASSET_PATHS, create: createRealisticAdapter },
}
for (const model of Object.values(MODELS)) {
  model.urls = model.paths.map((path) => `${import.meta.env.BASE_URL}${path}`)
}
const CAMERA_FOV = 35
const CAMERA_DIRECTION = new Vector3(0, 0, 1)
const FRAME_WIDTH_PADDING = 1.16
const FRAME_HEIGHT_PADDING = 1.46
function makeSkinDetail() {
  const size = 64
  const bytes = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const variation = Math.sin(i * 127.1 + 5.7) * 43758.5453
    const grain = (variation - Math.floor(variation) - .5) * 11
    bytes.set([128 + grain, 128 - grain, 255, 255], i * 4)
  }
  const texture = new DataTexture(bytes, size, size, RGBAFormat)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.repeat.set(9, 9)
  texture.magFilter = texture.minFilter = LinearFilter
  texture.needsUpdate = true
  return texture
}

function Model({ modelChoice, showSkeleton, handsRef, cameraActive, diagnostics, showFingers, recordRender, calibration, glow, focus }) {
  const model = MODELS[modelChoice]
  const scenes = useGLTF(model.urls)
  const controls = useRef(null)
  const camera = useThree((state) => state.camera)
  const aspect = useThree((state) => state.size.width / state.size.height)
  const { adapter, fixtures, center, size, radius } = useMemo(() => {
    const adapter = model.create(scenes)
    const fixtures = import.meta.env.DEV
      ? Object.fromEntries(adapter.hands.map((hand) => [hand.label, createGestureFixtures(hand.getBindPoints())]))
      : null
    const bounds = new Box3().setFromObject(adapter.mount, true)
    const size = bounds.getSize(new Vector3())
    return {
      adapter, fixtures, size,
      center: bounds.getCenter(new Vector3()),
      radius: size.length() / 2,
    }
  }, [model, scenes])

  const ratios = useMemo(() => Object.fromEntries(adapter.hands.map(hand => [
    hand.label, hand.practiceRatios(calibration?.[hand.label] ?? Object.values(calibration ?? {})[0]),
  ])), [adapter, calibration])

  const normalDetail = useMemo(makeSkinDetail, [])
  useLayoutEffect(() => () => {
    normalDetail.dispose()
  }, [normalDetail])
  useLayoutEffect(() => () => adapter.dispose(), [adapter])
  useLayoutEffect(() => {
    adapter.mount.traverse(object => {
      if (!object.isMesh) return
      for (const material of [object.material].flat()) {
        if (!material.isMeshPhysicalMaterial) continue
        if (!material.normalMap) {
          material.normalMap = normalDetail
          material.normalScale.set(.34, .34)
        }
        material.roughness = .55
        material.sheen = .3
        material.sheenColor.set('#e9ad9a')
        material.sheenRoughness = .7
        material.clearcoat = .05
        material.clearcoatRoughness = .46
        material.envMapIntensity = .5
        material.emissive.set(glow ? '#54eed0' : '#000000')
        material.emissiveIntensity = glow ? .75 : 0
        material.needsUpdate = true
      }
    })
  }, [adapter, glow, normalDetail])

  useLayoutEffect(() => {
    for (const hand of adapter.hands) hand.setTrackingActive(cameraActive && !diagnostics)
  }, [cameraActive, diagnostics, adapter])

  useLayoutEffect(() => {
    if (!Number.isFinite(aspect) || aspect <= 0) return
    const verticalSlope = Math.tan(MathUtils.degToRad(CAMERA_FOV / 2))
    const distance = size.z * .5 + Math.max(
      size.x * FRAME_WIDTH_PADDING / (2 * verticalSlope * aspect),
      size.y * FRAME_HEIGHT_PADDING / (2 * verticalSlope),
      radius * 1.65,
    )
    camera.position.copy(CAMERA_DIRECTION).multiplyScalar(distance).add(center)
    focus.copy(center)
    controls.current.target.copy(center)
    controls.current.update()
  }, [camera, aspect, center, size, radius, focus])

  useLayoutEffect(() => {
    if (import.meta.env.DEV && diagnostics) {
      for (const hand of adapter.hands) {
        const pose = diagnostics[hand.label]
        const landmarks = fixtures[hand.label][pose]
        if (landmarks) hand.applyFixture(landmarks)
        else hand.posePalm(WRIST_POSES[pose].yaw)
      }
    }
  }, [diagnostics, adapter, fixtures])

  useFrame((_, delta) => {
    const now = performance.now()
    recordRender(now)
    if (!cameraActive || diagnostics) return
    for (const hand of adapter.hands) {
      const track = samplePose(handsRef.current[hand.label], now)
      const image = track?.imageLandmarks[0]
      // Keep both hands readable on the stage while retaining wrist motion.
      const slot = hand.label === 'Left' ? -1 : 1
      const placement = image && [
        center.x + slot * radius * .32 + (image.x - .5) * radius * .55,
        center.y + (.68 - image.y) * radius * .55,
        center.z,
      ]
      hand.updatePractice(track, now, delta, ratios[hand.label], placement)
    }
  }, -1)

  return (
    <>
      <primitive object={adapter.mount} />
      {showSkeleton && adapter.hands.map((hand) => (
        <SkeletonOverlay key={hand.label} hand={hand} />
      ))}
      {import.meta.env.DEV && diagnostics && adapter.hands.map((hand) => <WristMarkers key={hand.label} hand={hand} />)}
      {import.meta.env.DEV && showFingers && adapter.hands.map((hand) => (
        <FingerOverlay key={hand.label} hand={hand} landmarks={() =>
          diagnostics ? fixtures[hand.label][diagnostics[hand.label]] : handsRef.current[hand.label]?.worldLandmarks
        } />
      ))}
      <mesh position={[center.x, center.y - radius * .74, center.z]} rotation-x={-Math.PI / 2}>
        <circleGeometry args={[radius * 2.1, 44]} />
        <meshStandardMaterial color="#d9eee6" roughness={1} />
      </mesh>
      <ContactShadows position={[center.x, center.y - radius * .72, center.z]} scale={radius * 4}
        far={radius * 2.7} opacity={.31} blur={2.8} resolution={128} />
      <OrbitControls ref={controls} enableDamping />
    </>
  )
}

function SkeletonOverlay({ hand }) {
  const helper = useMemo(() => {
    const skeleton = new SkeletonHelper(hand.cuff)
    skeleton.material.depthTest = false
    skeleton.renderOrder = 1
    return skeleton
  }, [hand])

  useLayoutEffect(() => () => helper.dispose(), [helper])
  useFrame(() => { helper.visible = hand.isVisible() })
  return <primitive object={helper} />
}

export default function HandScene({ modelChoice, showSkeleton, handsRef, cameraActive, diagnostics, showFingers, recordRender, calibration, glow }) {
  const focus = useMemo(() => new Vector3(), [])
  return (
    <Canvas camera={{ fov: CAMERA_FOV, near: 0.01, far: 50 }} dpr={[1, 1.35]} gl={{ toneMapping: ACESFilmicToneMapping, outputColorSpace: SRGBColorSpace }}
      fallback={<p className="scene-message">This browser could not start WebGL.</p>}>
      <color attach="background" args={['#c8dfd5']} />
      <Environment resolution={64} frames={1}>
        <ambientLight intensity={.45} color="#cef2df" />
        <Lightformer position={[0, 4, 3]} scale={[6, 3, 1]} intensity={1.5} color="#d8f8e7" />
        <Lightformer position={[-3, 0, -2]} scale={[3, 4, 1]} intensity={.5} color="#a5bea9" />
      </Environment>
      <hemisphereLight intensity={1.25} args={['#fff6ee', '#829ba7']} />
      <directionalLight intensity={2.25} color="#ffe3c9" position={[-2, 2, 6]} />
      <directionalLight intensity={1.0} color="#b3d8fa" position={[3, 1, -3]} />
      <directionalLight intensity={1.4} color="#f7a984" position={[-2, 0, -3]} />
      <Suspense fallback={null}>
        <Model recordRender={recordRender} modelChoice={modelChoice} showSkeleton={showSkeleton} handsRef={handsRef} cameraActive={cameraActive} diagnostics={diagnostics} showFingers={showFingers} calibration={calibration} glow={glow} focus={focus} />
      </Suspense>
      <EffectComposer multisampling={0}>
        <DepthOfField target={focus} worldFocusRange={0.3} bokehScale={0.17} height={220} />
        <Bloom luminanceThreshold={0.91} luminanceSmoothing={0.16} intensity={glow ? .43 : .12} height={220} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    </Canvas>
  )
}
