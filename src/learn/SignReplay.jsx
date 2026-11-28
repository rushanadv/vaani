import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { Vector3 } from 'three'
import { createPolyOneAdapter, POLYONE_ASSET_PATH } from '../rigs/polyone/index.js'

const links = [
  ['nose', 'leftShoulder'], ['nose', 'rightShoulder'], ['leftShoulder', 'rightShoulder'],
  ['leftShoulder', 'leftElbow'], ['leftElbow', 'leftWrist'],
  ['rightShoulder', 'rightElbow'], ['rightElbow', 'rightWrist'],
  ['leftShoulder', 'leftHip'], ['rightShoulder', 'rightHip'], ['leftHip', 'rightHip'],
]

export function frameAt(frames, time) {
  let low = 0, high = frames.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (frames[mid].t <= time + 0.0005) low = mid + 1
    else high = mid
  }
  return frames[Math.max(0, low - 1)]
}

function scenePoint([x, y, z], scale, out) {
  return out.set(x * scale, -y * scale, -z * scale * 0.45)
}

function RecordedHands({ videoRef, frames }) {
  const { scene } = useGLTF(`${import.meta.env.BASE_URL}${POLYONE_ASSET_PATH}`)
  const adapter = useMemo(() => createPolyOneAdapter(scene), [scene])
  const scale = useMemo(() => {
    const bind = adapter.hands[0].getBindPoints()
    return bind[0].distanceTo(bind[12]) * 1.65
  }, [adapter])
  const camera = useThree(state => state.camera)
  const { width, height } = useThree(state => state.size)
  const bounds = useMemo(() => {
    const values = frames.flatMap(frame => [
      ...Object.values(frame.pose ?? {}), ...['leftImage', 'rightImage'].flatMap(side => frame[side] ?? []),
    ])
    return values.reduce(([left, right, top, bottom], [x, y]) =>
      [Math.min(left, x), Math.max(right, x), Math.min(top, y), Math.max(bottom, y)], [-1, 1, -1, 1])
  }, [frames])
  const current = useRef(null)
  const guide = useRef(null)
  const positions = useMemo(() => new Float32Array(links.length * 6), [])
  const target = useMemo(() => new Vector3(), [])
  const wristOffset = useMemo(() => new Vector3(), [])
  const cuffWorld = useMemo(() => new Vector3(), [])
  useEffect(() => () => adapter.dispose(), [adapter])

  useLayoutEffect(() => {
    if (!width || !height) return
    const [left, right, top, bottom] = bounds
    camera.position.set((left + right) * scale / 2, -(top + bottom) * scale / 2, 2)
    camera.zoom = Math.min(width / ((right - left + 0.9) * scale), height / ((bottom - top + 0.9) * scale))
    camera.updateProjectionMatrix()
  }, [bounds, camera, height, scale, width])

  useFrame(() => {
    if (!videoRef.current) return
    const frame = frameAt(frames, videoRef.current.currentTime)
    if (!frame || frame === current.current) return
    current.current = frame

    guide.current.visible = Boolean(frame.pose)
    if (frame.pose) {
      links.forEach(([start, end], index) => {
        scenePoint(frame.pose[start], scale, target).toArray(positions, index * 6)
        scenePoint(frame.pose[end], scale, target).toArray(positions, index * 6 + 3)
      })
      guide.current.geometry.attributes.position.needsUpdate = true
    }

    for (const hand of adapter.hands) {
      const side = hand.label.toLowerCase()
      const points = frame[side]
      const wrist = frame[side + 'Image']?.[0]
      hand.showRecordedPose(points?.map(([x, y, z]) => ({ x, y, z })))
      if (points && wrist) {
        scenePoint(wrist, scale, target)
        hand.wrist.getWorldPosition(wristOffset).sub(hand.cuff.getWorldPosition(cuffWorld))
        hand.cuff.position.copy(hand.cuff.parent.worldToLocal(target.sub(wristOffset)))
        hand.cuff.updateMatrixWorld(true)
      }
    }
  })
  return <>
    <lineSegments ref={guide} frustumCulled={false}>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[positions, 3]} /></bufferGeometry>
      <lineBasicMaterial color="#83a99e" transparent opacity={0.56} />
    </lineSegments>
    <primitive object={adapter.mount} />
  </>
}

export default function SignReplay({ videoRef, data }) {
  return <div className="sign-replay" data-fps={data.fps}>
    <Canvas orthographic camera={{ position: [0, 0, 2], near: 0.05, far: 10 }} dpr={[1, 1.5]}
      fallback={<p className="sign-replay-status">3D replay needs WebGL.</p>}>
      <color attach="background" args={['#183c34']} />
      <hemisphereLight args={['#fff6e7', '#859da6', 2.3]} />
      <directionalLight position={[1, 2, 3]} intensity={2} />
      <Suspense fallback={null}>
        <RecordedHands videoRef={videoRef} frames={data.frames} />
      </Suspense>
    </Canvas>
  </div>
}
