import { Suspense, useLayoutEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { Vector3 } from 'three'
import { createGestureFixtures } from '../gestureFixtures.js'
import { HAND_SIDES } from '../handIdentity.js'
import { LightHand } from '../LightHandStage.jsx'
import { createRealisticAdapter, REALISTIC_ASSET_PATHS } from '../rigs/realistic/index.js'

const urls = REALISTIC_ASSET_PATHS.map(path => import.meta.env.BASE_URL + path)
const INDEX = 8
const TARGET_X = .09
const TARGET_Y = .055
const TOUCH_PX = 30
const TOUCH_MS = 110

// Map the raw video into a mirrored interaction area. All points share the
// same screen-space transform, so reaching moves the fingertip across the scene.
function projectLearner(point, viewport, aspect) {
  const width = Math.min(viewport.width * .87, viewport.height * aspect * .78)
  const height = width / aspect
  point.set(width * (.5 + point.x / aspect) + viewport.width * .13,
    height * (.5 + point.y) - viewport.height * .12, point.z * height)
}

function TeacherHand({ target, reduced }) {
  const assets = useGLTF(urls)
  const root = useRef(null)
  const { adapter, tip, angle, length } = useMemo(() => {
    const adapter = createRealisticAdapter(assets)
    const [left, right] = adapter.hands
    left.setRecordedOpacity(0)
    right.applyFixture(createGestureFixtures(right.getBindPoints()).point)
    const joints = right.getBindPoints()
    const tip = joints[INDEX]
    const finger = tip.clone().sub(joints[0])
    return { adapter, tip, angle: -.63 - Math.atan2(finger.y, finger.x), length: Math.hypot(finger.x, finger.y) }
  }, [assets])
  const offset = useMemo(() => new Vector3(), [])

  useLayoutEffect(() => () => {
    adapter.dispose()
    target.current = null
  }, [adapter, target])

  useFrame(({ viewport, clock }) => {
    const t = reduced ? 0 : Math.sin(clock.elapsedTime * 1.6)
    const transform = root.current
    const scale = Math.min(viewport.width * .55, viewport.height * .59) / length
    transform.scale.setScalar(scale * (1 + t * .013))
    transform.rotation.z = angle + t * .021
    offset.copy(tip).applyQuaternion(transform.quaternion).multiplyScalar(transform.scale.x)
    target.current ??= new Vector3()
    target.current.set(viewport.width * TARGET_X, viewport.height * (TARGET_Y + t * .008), 0)
    transform.position.copy(target.current).sub(offset)
  }, -3)

  return <group ref={root}><primitive object={adapter.mount} /></group>
}

function Contact({ target, tips, active, marker, onTouch }) {
  const nearSince = useRef(null)
  useFrame(({ viewport, size }) => {
    const teacher = target.current
    if (!teacher || !marker.current || !viewport.width || !viewport.height) return
    const toX = x => x / viewport.width * size.width
    const toY = y => y / viewport.height * size.height
    const x = toX(teacher.x) + size.width / 2
    const y = size.height / 2 - toY(teacher.y)
    marker.current.style.setProperty('--tip-x', `${x}px`)
    marker.current.style.setProperty('--tip-y', `${y}px`)
    const near = active && HAND_SIDES.some(side => {
      const learner = tips.current[side]
      return learner && Math.hypot(toX(learner.x - teacher.x), toY(learner.y - teacher.y)) <= TOUCH_PX
    })
    marker.current.dataset.near = String(near)
    if (!near) {
      nearSince.current = null
      return
    }
    const now = performance.now()
    nearSince.current ??= now
    if (now - nearSince.current >= TOUCH_MS) onTouch()
  }, -1)
  return null
}

export default function ReachScene({ handsRef, active, connected, reduced, onTouch }) {
  const target = useRef(null), tips = useRef({}), marker = useRef(null)
  return <div className="reach-visual" ref={marker} data-active={active} data-connected={connected} aria-hidden="true">
    <div className="reach-aura" />
    <div className="reach-view">
      <Canvas orthographic flat camera={{ position: [0, 0, 17], zoom: 78, near: .01, far: 100 }} dpr={[1, 1.4]}
        gl={{ alpha: true, antialias: false }}>
        <hemisphereLight args={['#f7fae9', '#829c96', 1.62]} />
        <directionalLight position={[2, 3, 4]} intensity={2} color="#fff4df" />
        <directionalLight position={[-2, 1, -3]} intensity={1.3} color="#a0ebd6" />
        <Suspense fallback={null}><TeacherHand target={target} reduced={reduced} /></Suspense>
        {active && HAND_SIDES.map(side => <LightHand key={side} side={side} handsRef={handsRef} active celebrated={connected}
          reduced={reduced} project={projectLearner} tips={tips} />)}
        <Contact {...{ target, tips, active: active && !connected, marker, onTouch }} />
        <EffectComposer multisampling={0}>
          <Bloom mipmapBlur height={256} luminanceThreshold={.76} luminanceSmoothing={.3} intensity={connected ? 1.7 : .42} />
        </EffectComposer>
      </Canvas>
    </div>
    <div className="reach-target" />
    {connected && <div className="reach-contact"><i /><b /></div>}
  </div>
}
