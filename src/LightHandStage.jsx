import { useMemo, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { useReducedMotion } from 'framer-motion'
import { AdditiveBlending, Color, DoubleSide, MathUtils, Object3D, Vector3 } from 'three'
import { HAND_SIDES, HOLD_MS } from './handIdentity.js'
import { FINGER_LANDMARKS } from './landmarks.js'

const CYAN = new Color('#7FE3FF')
const JADE = new Color('#4FD18B')
const PALM = [0, 1, 5, 9, 13, 17]
const TIPS = [4, 8, 12, 16, 20]
const LINKS = [...Object.values(FINGER_LANDMARKS).flatMap(([a, b, c, d]) => [[a, b], [b, c], [c, d]]),
  ...PALM.map((id, i) => [id, PALM[(i + 1) % PALM.length]])]
const UP = new Vector3(0, 1, 0)
const TRAIL_MS = 400
const TRAIL_SAMPLES = 26
const FADE_MS = 220
const INTERPOLATION_MS = 50
const JOINT_COUNT = 21
const PALM_OPACITY = 0.15
const clamp = MathUtils.clamp

function trailBuffer() {
  return {
    positions: new Float32Array(TRAIL_SAMPLES * 2 * 3),
    colors: new Float32Array(TRAIL_SAMPLES * 2 * 4),
    history: Array.from({ length: TRAIL_SAMPLES }, () => ({ point: new Vector3(), time: -Infinity })),
    count: 0, next: 0, lastTime: -Infinity,
  }
}

const trailIndices = new Uint16Array(Array.from({ length: TRAIL_SAMPLES - 1 }, (_, i) => {
  const j = i * 2
  return [j, j + 1, j + 2, j + 1, j + 3, j + 2]
}).flat())

function updateTrail(trail, mesh, point, color, now, opacity, radius, active) {
  if (active && now - trail.lastTime >= 15) {
    trail.history[trail.next].point.copy(point)
    trail.history[trail.next].time = now
    trail.next = (trail.next + 1) % TRAIL_SAMPLES
    trail.count = Math.min(trail.count + 1, TRAIL_SAMPLES)
    trail.lastTime = now
  }
  const { history, next, count, positions, colors } = trail
  const item = i => history[(next - count + i + TRAIL_SAMPLES) % TRAIL_SAMPLES]
  for (let i = 0; i < count; i++) {
    const current = item(i)
    const a = item(Math.max(0, i - 1)).point
    const b = item(Math.min(count - 1, i + 1)).point
    const freshness = clamp(1 - (now - current.time) / TRAIL_MS, 0, 1)
    const dx = b.x - a.x, dy = b.y - a.y
    const width = radius * .45 * freshness / Math.max(.0001, Math.hypot(dx, dy))
    for (let side = 0; side < 2; side++) {
      const offset = side ? width : -width
      const vertex = i * 2 + side
      const { x, y, z } = current.point
      positions.set([x + dy * offset, y - dx * offset, z - .01], vertex * 3)
      colors.set([color.r, color.g, color.b, freshness ** 2 * opacity * .44], vertex * 4)
    }
  }
  const geometry = mesh.geometry
  geometry.setDrawRange(0, Math.max(0, count - 1) * 6)
  geometry.attributes.position.needsUpdate = true
  geometry.attributes.color.needsUpdate = true
}

export function LightHand({ side, handsRef, score, celebrated, active, reduced, report, project, tips, assemblyMs, light }) {
  const group = useRef(null), joints = useRef(null), tubes = useRef(null), palm = useRef(null), trailMeshes = useRef([])
  const drawing = useMemo(() => ({
    points: Array.from({ length: JOINT_COUNT }, () => new Vector3()),
    trails: TIPS.map(trailBuffer), palm: new Float32Array(PALM.length * 9),
    center: new Vector3(), direction: new Vector3(), matrix: new Object3D(), color: CYAN.clone(),
    scale: 0, slot: 0, shade: 0, appeared: null,
  }), [])

  useFrame(({ viewport }, delta) => {
    const now = performance.now()
    const tracks = handsRef.current
    const track = tracks[side]
    const age = now - (track?.receivedMs ?? -Infinity)
    const opacity = active ? clamp(1 - Math.max(0, age - HOLD_MS) / FADE_MS, 0, 1) : 0
    group.current.visible = opacity > 0
    if (report) report.current[side] = opacity > 0
    if (tips) tips.current[side] = null
    if (!opacity) {
      drawing.scale = 0
      drawing.appeared = null
      for (const trail of drawing.trails) { trail.count = 0; trail.lastTime = -Infinity }
      return
    }

    drawing.appeared ??= now
    const assembly = assemblyMs && !reduced ? clamp((now - drawing.appeared) / assemblyMs, 0, 1) : 1
    const current = track.imageLandmarks
    const previous = track.previous
    const span = previous ? Math.min(INTERPOLATION_MS, track.lastSeenMs - previous.lastSeenMs) : 0
    const blend = span > 0 ? clamp(age / span, 0, 1) : 1
    const aspect = track.videoAspect ?? 16 / 9
    const { points, center, direction, matrix, color } = drawing
    for (const [i, point] of current.entries()) {
      const prior = previous?.imageLandmarks[i] ?? point
      points[i].set(
        -MathUtils.lerp(prior.x, point.x, blend) * aspect,
        -MathUtils.lerp(prior.y, point.y, blend),
        -MathUtils.lerp(prior.z, point.z, blend) * aspect * .7,
      )
    }
    center.copy(points[0]).lerp(points[9], 1.02)
    const other = tracks[side === 'Left' ? 'Right' : 'Left']
    const paired = other && now - other.receivedMs < HOLD_MS + FADE_MS / 2
    const available = Math.min(viewport.height, viewport.width * (paired ? .57 : .88))
    const palmSize = Math.max(.035, points[0].distanceTo(points[9]), points[5].distanceTo(points[17]))
    const targetScale = available * .31 / palmSize
    const easing = 1 - Math.exp(-delta * 7)
    drawing.scale = drawing.scale ? MathUtils.lerp(drawing.scale, targetScale, easing) : targetScale
    const slot = clamp((.5 - current[0].x) * (paired ? 2.1 : .7), -.24, .24) * viewport.width
    const heightOffset = clamp((.52 - current[0].y) * .36, -.10, .12)
    drawing.slot = MathUtils.lerp(drawing.slot, slot, easing)
    const height = viewport.height
    const radius = available * (project ? .012 : .018)
    project?.(points, viewport, aspect, assembly)
    for (const [i, point] of points.entries()) {
      if (!project) {
        point.sub(center).multiplyScalar(drawing.scale)
        point.x += drawing.slot
        point.y += height * heightOffset
      }
      matrix.position.copy(point)
      matrix.quaternion.identity()
      matrix.scale.setScalar(radius * (TIPS.includes(i) ? 1.31 : .83))
      matrix.updateMatrix()
      joints.current.setMatrixAt(i, matrix.matrix)
    }
    if (tips && track.detected && age < 240 && assembly >= .9) tips.current[side] = points[8]
    joints.current.instanceMatrix.needsUpdate = true
    for (const [i, [a, b]] of LINKS.entries()) {
      direction.subVectors(points[b], points[a])
      const length = direction.length()
      matrix.position.copy(points[a]).lerp(points[b], .5)
      matrix.quaternion.setFromUnitVectors(UP, direction.normalize())
      matrix.scale.set(radius, length, radius)
      matrix.updateMatrix()
      tubes.current.setMatrixAt(i, matrix.matrix)
    }
    tubes.current.instanceMatrix.needsUpdate = true

    const proximity = light?.current.proximity ?? 0
    const jade = celebrated ? 1 : light ? proximity : MathUtils.smoothstep(score ?? 0, .7, .91)
    drawing.shade = MathUtils.lerp(drawing.shade, jade, 1 - Math.exp(-delta * 9))
    color.copy(CYAN).lerp(JADE, drawing.shade)
    if (light && celebrated) color.lerp(CYAN, .38)
    const formed = MathUtils.smoothstep(assembly, .44, .95)
    joints.current.material.color.copy(color).multiplyScalar(celebrated ? 2.8 : 1.62 + proximity * .72)
    joints.current.material.opacity = opacity
    tubes.current.material.color.copy(color).multiplyScalar(celebrated ? 2.1 : 1.28 + proximity * .45)
    tubes.current.material.opacity = opacity * .83 * formed

    center.set(0, 0, 0)
    for (const id of PALM) center.add(points[id])
    center.divideScalar(PALM.length)
    PALM.forEach((id, i) => {
      center.toArray(drawing.palm, i * 9)
      points[id].toArray(drawing.palm, i * 9 + 3)
      points[PALM[(i + 1) % PALM.length]].toArray(drawing.palm, i * 9 + 6)
    })
    palm.current.geometry.attributes.position.needsUpdate = true
    palm.current.material.color.copy(color)
    palm.current.material.opacity = PALM_OPACITY * opacity * formed
    if (!reduced) {
      TIPS.forEach((id, i) => updateTrail(drawing.trails[i], trailMeshes.current[i], points[id], color,
        now, opacity, radius, age <= HOLD_MS && track.detected))
    }
  }, -2)

  return <group ref={group} visible={false}>
    <instancedMesh ref={joints} args={[undefined, undefined, JOINT_COUNT]} frustumCulled={false}>
      <sphereGeometry args={[1, 14, 10]} />
      <meshBasicMaterial transparent depthWrite={false} toneMapped={false} />
    </instancedMesh>
    <instancedMesh ref={tubes} args={[undefined, undefined, LINKS.length]} frustumCulled={false}>
      <cylinderGeometry args={[.43, .68, 1, 9]} />
      <meshBasicMaterial transparent depthWrite={false} toneMapped={false} />
    </instancedMesh>
    <mesh ref={palm} frustumCulled={false}>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[drawing.palm, 3]} /></bufferGeometry>
      <meshBasicMaterial transparent side={DoubleSide} depthWrite={false} blending={AdditiveBlending} />
    </mesh>
    {!reduced && drawing.trails.map((trail, i) => <mesh key={i} ref={node => { trailMeshes.current[i] = node }} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="index" args={[trailIndices, 1]} />
        <bufferAttribute attach="attributes-position" args={[trail.positions, 3]} />
        <bufferAttribute attach="attributes-color" args={[trail.colors, 4]} />
      </bufferGeometry>
      <meshBasicMaterial transparent vertexColors depthWrite={false} side={DoubleSide} blending={AdditiveBlending} />
    </mesh>)}
  </group>
}

function StageStatus({ stage, report, recordRender }) {
  useFrame(() => {
    recordRender(performance.now())
    const visible = report.current.Left || report.current.Right
    if (stage.current && stage.current.dataset.visible !== String(visible)) stage.current.dataset.visible = String(visible)
  }, -1)
  return null
}

export default function LightHandStage({ handsRef, active, score, celebrated, recordRender }) {
  const stage = useRef(null)
  const report = useRef({})
  const reduced = useReducedMotion()
  return <div className="light-canvas" ref={stage}>
    <Canvas orthographic flat camera={{ position: [0, 0, 16], zoom: 70, near: .01, far: 80 }} dpr={[1, 1.3]}
      gl={{ alpha: true, antialias: false }}
      fallback={<p className="light-empty">The light hand requires WebGL.</p>}>
      {HAND_SIDES.map(side => <LightHand key={side} {...{ side, handsRef, score, celebrated, active, reduced, report }} />)}
      <StageStatus {...{ stage, report, recordRender }} />
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur height={256} luminanceThreshold={.55} luminanceSmoothing={.28} intensity={celebrated ? 1.52 : .72} />
      </EffectComposer>
    </Canvas>
    <p className="light-empty" aria-hidden="true">{active ? 'Bring your hand into view' : 'Start the camera to see your hand'}</p>
  </div>
}
