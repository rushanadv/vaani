import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { Box3, Vector3 } from 'three'
import { createPolyOneAdapter, POLYONE_ASSET_PATH } from './rigs/polyone/index.js'
import { prepareStudioHands } from './rigs/polyone/studioMaterial.js'
import { samplePose } from './practiceTracking.js'

const MODEL = import.meta.env.BASE_URL + POLYONE_ASSET_PATH

function Learner({ tracking, report }) {
  const { scene } = useGLTF(MODEL)
  const { camera, size } = useThree()
  const { adapter, center, width, height } = useMemo(() => {
    const adapter = createPolyOneAdapter(scene)
    const box = new Box3().setFromObject(adapter.mount, true)
    const size = box.getSize(new Vector3())
    return { adapter, center: box.getCenter(new Vector3()), width: size.x, height: size.y }
  }, [scene])
  const session = useRef(false)
  useEffect(() => {
    const disposeNormal = prepareStudioHands(adapter.mount)
    return () => { disposeNormal(); adapter.dispose() }
  }, [adapter])

  useLayoutEffect(() => {
    if (!size.width || !size.height) return
    camera.position.set(center.x, center.y, 2)
    camera.zoom = Math.min(size.width / (width * 1.39), size.height / (height * 1.66))
    camera.updateProjectionMatrix()
  }, [camera, center, width, height, size])

  useFrame((_, delta) => {
    const now = performance.now()
    tracking.recordRender(now)
    const active = tracking.status === 'live'
    if (session.current !== active) {
      session.current = active
      adapter.hands.forEach(hand => hand.setTrackingActive(active))
    }
    let visible = 0
    if (active) {
      for (const hand of adapter.hands) {
        const track = samplePose(tracking.handsRef.current[hand.label], now)
        const image = track?.imageLandmarks[0]
        if (!track && !hand.everTracked()) hand.setRecordedOpacity(0)
        const slot = hand.label === 'Left' ? -.25 : .25
        const placement = image && [
          center.x + slot * width + (.5 - image.x) * width * .28,
          center.y - height * .26 + (.64 - image.y) * height * .54,
          center.z,
        ]
        hand.updatePractice(track, now, Math.min(delta, .1), null, placement)
        if (hand.everTracked() && hand.isVisible()) visible++
      }
    }
    if (report.current && report.current.dataset.visible !== String(visible > 0)) {
      report.current.dataset.visible = String(visible > 0)
    }
  })
  return <primitive object={adapter.mount} />
}

export default function PracticeHands({ tracking }) {
  const report = useRef(null)
  return <div className="practice-hands" ref={report} aria-label="Learner's realistic 3D hands">
    <Canvas orthographic camera={{ position: [0, 0, 2], near: .01, far: 8 }} dpr={1}
      gl={{ alpha: true, antialias: true }} fallback={<p>3D hands need WebGL.</p>}>
      <hemisphereLight args={['#fff5e6', '#a0c7c0', 2]} />
      <directionalLight position={[1, 2, 3]} color="#fff2df" intensity={2} />
      <directionalLight position={[-2, 1, -2]} color="#baf2eb" intensity={1} />
      <Suspense fallback={null}><Learner {...{ tracking, report }} /></Suspense>
    </Canvas>
  </div>
}
