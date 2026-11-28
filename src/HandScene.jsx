import { Suspense, useLayoutEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls, useGLTF } from '@react-three/drei'
import { Box3, MathUtils, SkeletonHelper, Vector3 } from 'three'
import { createPolyOneAdapter, POLYONE_ASSET_PATH } from './rigs/polyone/index.js'
import { createRealisticAdapter, REALISTIC_ASSET_PATHS } from './rigs/realistic/index.js'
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
const FRAME_PADDING = 1.08
function Model({ modelChoice, showSkeleton, handsRef, cameraActive, diagnostics, showFingers, recordRender }) {
  const model = MODELS[modelChoice]
  const scenes = useGLTF(model.urls)
  const controls = useRef(null)
  const camera = useThree((state) => state.camera)
  const aspect = useThree((state) => state.size.width / state.size.height)
  const { adapter, fixtures, center, radius } = useMemo(() => {
    const adapter = model.create(scenes)
    const fixtures = import.meta.env.DEV
      ? Object.fromEntries(adapter.hands.map((hand) => [hand.label, createGestureFixtures(hand.getBindPoints())]))
      : null
    const bounds = new Box3().setFromObject(adapter.mount, true)
    return {
      adapter, fixtures,
      center: bounds.getCenter(new Vector3()),
      radius: bounds.getSize(new Vector3()).length() / 2,
    }
  }, [model, scenes])

  useLayoutEffect(() => () => adapter.dispose(), [adapter])

  useLayoutEffect(() => {
    for (const hand of adapter.hands) hand.setTrackingActive(cameraActive && !diagnostics)
  }, [cameraActive, diagnostics, adapter])

  useLayoutEffect(() => {
    if (!Number.isFinite(aspect) || aspect <= 0) return
    const verticalHalfFov = MathUtils.degToRad(CAMERA_FOV / 2)
    const horizontalHalfFov = Math.atan(Math.tan(verticalHalfFov) * aspect)
    const distance = (radius * FRAME_PADDING) / Math.sin(Math.min(verticalHalfFov, horizontalHalfFov))
    camera.position.copy(CAMERA_DIRECTION).multiplyScalar(distance).add(center)
    controls.current.target.copy(center)
    controls.current.update()
  }, [camera, aspect, center, radius])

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
    for (const hand of adapter.hands) hand.updateTracking(handsRef.current[hand.label], now, delta)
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

export default function HandScene({ modelChoice, showSkeleton, handsRef, cameraActive, diagnostics, showFingers, recordRender }) {
  return (
    <Canvas camera={{ fov: CAMERA_FOV, near: 0.01, far: 50 }} dpr={[1, 1.75]}
      fallback={<p className="scene-message">This browser could not start WebGL.</p>}>
      <color attach="background" args={['#05040a']} />
      <hemisphereLight intensity={1.45} args={['#fffaf5', '#b7bcc7']} />
      <directionalLight intensity={2.1} color="#fff9f3" position={[-2, 3, 4]} />
      <directionalLight intensity={0.95} color="#d4e2f2" position={[-2, 0.5, -2]} />
      <Suspense fallback={null}>
        <Model recordRender={recordRender} modelChoice={modelChoice} showSkeleton={showSkeleton} handsRef={handsRef} cameraActive={cameraActive} diagnostics={diagnostics} showFingers={showFingers} />
      </Suspense>
    </Canvas>
  )
}
