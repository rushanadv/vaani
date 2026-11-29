import { Suspense, useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { useGLTF } from '@react-three/drei'
import { Color, MeshPhysicalMaterial, PMREMGenerator, Vector3 } from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { LightHand } from '../LightHandStage.jsx'
import { steeringHand } from '../navigation/gesture.js'
import { createRealisticAdapter, REALISTIC_ASSET_PATHS } from '../rigs/realistic/index.js'
import { attraction, meetingPoint } from './reachGeometry.js'
import { poseReach } from './reachPose.js'

const urls = REALISTIC_ASSET_PATHS.map(path => import.meta.env.BASE_URL + path)
const INDEX = 8
const JADE = new Color('#3FBF8C')
const FUSED = new Color('#a8ffe1')
const BREATH = Math.PI / 90

function StudioEnvironment() {
  const { gl, scene } = useThree()
  useEffect(() => {
    const room = new RoomEnvironment()
    const generator = new PMREMGenerator(gl)
    const texture = generator.fromScene(room, .055)
    scene.environment = texture.texture
    scene.environmentIntensity = .95
    room.dispose()
    generator.dispose()
    return () => {
      scene.environment = null
      texture.dispose()
    }
  }, [gl, scene])
  return null
}

function TeacherHand({ start, reduced, effects, connected }) {
  const assets = useGLTF(urls)
  const root = useRef(null)
  const { adapter, tip, angle, length, arm, glass } = useMemo(() => {
    const adapter = createRealisticAdapter(assets)
    const [left, right] = adapter.hands
    left.setRecordedOpacity(0)
    poseReach(right)
    const glass = new MeshPhysicalMaterial({
      color: JADE, transmission: .5, thickness: 1.8, roughness: .11,
      clearcoat: 1, clearcoatRoughness: .06, iridescence: .2, ior: 1.42, attenuationColor: '#0f7a5c',
      attenuationDistance: 1.3, emissive: '#06382a', emissiveIntensity: .1,
    })
    right.cuff.parent.updateWorldMatrix(true, true)
    adapter.mount.children[1].traverse(node => {
      if (node.isSkinnedMesh) node.material = glass
    })
    const joints = right.getBindPoints()
    const tip = joints[INDEX]
    const wrist = joints[0]
    const finger = tip.clone().sub(wrist)
    const angle = Math.PI - .13 - Math.atan2(finger.y, finger.x)
    return { adapter, tip, angle, length: Math.hypot(finger.x, finger.y), arm: wrist, glass }
  }, [assets])
  const offset = useMemo(() => new Vector3(), [])
  const forearm = useRef(null)

  useEffect(() => () => { glass.dispose(); adapter.dispose() }, [adapter, glass])

  useFrame(({ viewport, size }) => {
    const t = (performance.now() - start.current) / 1000
    const { x, y } = meetingPoint(t, size.width < 700, reduced)
    const transform = root.current
    const span = Math.min(viewport.width * .40, viewport.height * .47)
    transform.scale.setScalar(span / length)
    transform.rotation.z = angle + (reduced ? 0 : BREATH * Math.sin(t * Math.PI / 3))
    transform.rotation.x = -.43
    transform.rotation.y = -.13
    offset.copy(tip).applyQuaternion(transform.quaternion).multiplyScalar(transform.scale.x)
    transform.position.set(viewport.width * (x - .5) + span * .06, viewport.height * (.5 - y) + span * .025, 1)
      .sub(offset)
    const wrist = forearm.current
    wrist.position.copy(arm).applyQuaternion(transform.quaternion).multiplyScalar(transform.scale.x).add(transform.position)
    effects.current.wrist = {
      x: Math.round((.5 + wrist.position.x / viewport.width) * 100),
      y: Math.round((.5 - wrist.position.y / viewport.height) * 100),
    }
    wrist.position.x += span * .48
    wrist.position.y += span * .02
    wrist.position.z -= span * .065
    wrist.scale.set(span * .42, span * 1.24, span * .26)
    wrist.rotation.z = -1.49
    const proximity = connected ? 1 : effects.current.proximity
    glass.color.copy(JADE).lerp(FUSED, proximity * (connected ? .85 : .3))
    glass.emissiveIntensity = .1 + proximity * .55
  }, -3)

  return <>
    <group ref={root}><primitive object={adapter.mount} /></group>
    <mesh ref={forearm} material={glass}><sphereGeometry args={[.5, 36, 22]} /></mesh>
  </>
}

function Learner({ start, effects, handsRef, active, reduced, connected }) {
  const selected = useRef({})
  const tip = useRef({})
  const side = useRef(null)
  const aim = useMemo(() => new Vector3(), [])
  useFrame(() => {
    const hand = active && steeringHand(handsRef.current, side.current, performance.now())
    if (hand) {
      side.current = hand.side
      selected.current = { Right: hand }
    } else {
      selected.current = {}
    }
  }, -2.5)

  function project(points, viewport, aspect, assembly) {
    const width = Math.min(viewport.width * 1.13, viewport.height * aspect * .83)
    const height = width / aspect
    const narrow = window.innerWidth < 700
    const now = (performance.now() - start.current) / 1000
    const dest = meetingPoint(now, narrow, reduced)
    const originX = viewport.width * (narrow ? -.08 : .04)
    const originY = viewport.height * (narrow ? -.10 : -.04)
    for (const point of points) {
      point.set(width * (.5 + point.x / aspect) + originX,
        height * (.5 + point.y) + originY, point.z * height)
    }
    const index = points[INDEX]
    const actualX = viewport.width * (dest.x - .5)
    const actualY = viewport.height * (.5 - dest.y)
    aim.set(actualX - index.x, actualY - index.y, 0)
    const weight = attraction(aim.length(), viewport.width)
    for (const [i, point] of points.entries()) {
      point.addScaledVector(aim, weight)
      if (assembly < 1 && !reduced) {
        const stagger = Math.max(0, (assembly - (i % 5) * .043) / (1 - (i % 5) * .043))
        const remaining = (1 - stagger) ** 2
        const angle = i * 2.39996
        point.x += viewport.width * remaining * (-.20 + .17 * Math.cos(angle))
        point.y += viewport.height * remaining * (-.20 + .15 * Math.sin(angle))
      }
    }
  }

  useFrame(({ viewport }) => {
    const point = tip.current.Right
    effects.current.hand = point
      ? { x: .5 + point.x / viewport.width, y: .5 - point.y / viewport.height }
      : null
  }, -1)

  return <LightHand side="Right" handsRef={selected} {...{ active, reduced, project }} tips={tip}
    assemblyMs={1000} light={effects} celebrated={connected} />
}

export default function ReachScene({ start, handsRef, active, connected, reduced, effects }) {
  return <Canvas orthographic camera={{ position: [0, 0, 19], zoom: 82, near: .01, far: 80 }} dpr={[1, 2]}
    onCreated={({ gl }) => { gl.transmissionResolutionScale = 1 }}
    gl={{ alpha: true, antialias: true }}>
    <StudioEnvironment />
    <hemisphereLight args={['#effff5', '#0b3b33', .75]} />
    <directionalLight position={[-3, 4, 5]} intensity={2.8} color="#fff6e4" />
    <directionalLight position={[3, 1, -4]} intensity={5} color="#2ff3ff" />
    <directionalLight position={[-1, -3, -3]} intensity={2.4} color="#35e6ff" />
    <Suspense fallback={null}><TeacherHand {...{ start, reduced, effects, connected }} /></Suspense>
    {active && <Learner {...{ start, effects, handsRef, active, reduced, connected }} />}
    <EffectComposer multisampling={4}>
      <Bloom mipmapBlur levels={3} height={360} luminanceThreshold={.82} luminanceSmoothing={.25} intensity={connected ? 1.45 : .35} />
    </EffectComposer>
  </Canvas>
}
