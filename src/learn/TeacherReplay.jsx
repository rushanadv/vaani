import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { Quaternion } from 'three'
import { createRealisticAdapter, REALISTIC_ASSET_PATHS } from '../rigs/realistic/index.js'
import { BONE_STRIDE, REPLAY_HEADER_BYTES, REPLAY_MAGIC, recordedBones, recordedStride } from '../rigs/realistic/recorded.js'

const MODEL_URLS = REALISTIC_ASSET_PATHS.map(path => import.meta.env.BASE_URL + path)

function TeacherModel({ videoRef, data, recording }) {
  const assets = useGLTF(MODEL_URLS)
  const adapter = useMemo(() => createRealisticAdapter(assets), [assets])
  const bones = useMemo(() => adapter.hands.map(recordedBones), [adapter])
  const stride = recordedStride(adapter.hands)
  const camera = useThree(state => state.camera)
  const { width, height } = useThree(state => state.size)
  const lastTime = useRef(-1)
  const target = useMemo(() => new Quaternion(), [])
  useEffect(() => () => adapter.dispose(), [adapter])
  useLayoutEffect(() => {
    if (!width || !height) return
    const [left, right, bottom, top] = recording.bounds
    camera.position.set((left + right) / 2, (bottom + top) / 2 - .025, 2)
    camera.zoom = Math.min(width / (right - left + .2), height / (top - bottom + .20))
    camera.updateProjectionMatrix()
  }, [recording, camera, width, height])

  useFrame(() => {
    const time = videoRef.current?.currentTime ?? 0
    if (time === lastTime.current || stride !== recording.stride) return
    lastTime.current = time
    const frame = Math.min(data.frames.length - 1, time * data.fps)
    const a = Math.floor(frame), b = Math.min(a + 1, data.frames.length - 1)
    const mix = frame - a
    let i = a * stride, j = b * stride
    const { values } = recording
    const blend = (x, y) => values[x] + (values[y] - values[x]) * mix
    for (const [side, hand] of adapter.hands.entries()) {
      hand.setRecordedOpacity(blend(i++, j++))
      for (const bone of bones[side]) {
        bone.position.set(blend(i, j), blend(i + 1, j + 1), blend(i + 2, j + 2))
        bone.quaternion.fromArray(values, i + 3).slerp(target.fromArray(values, j + 3), mix)
        i += BONE_STRIDE
        j += BONE_STRIDE
      }
    }
  })
  return <primitive object={adapter.mount} />
}

export default function TeacherReplay({ videoRef, data, mirrored }) {
  const [recording, setRecording] = useState(null)
  useEffect(() => {
    const abort = new AbortController()
    fetch(`${import.meta.env.BASE_URL}signs/replay/${encodeURIComponent(data.id)}.bin`, { signal: abort.signal })
      .then(response => {
        if (!response.ok) throw new Error('Replay unavailable')
        return response.arrayBuffer()
      })
      .then(bytes => {
        const header = new DataView(bytes)
        const count = header.getUint32(4, true)
        const stride = header.getUint32(8, true)
        if (header.getUint32(0, true) !== REPLAY_MAGIC || count !== data.frames.length ||
            header.getUint32(12, true) !== data.fps || bytes.byteLength !== REPLAY_HEADER_BYTES + count * stride * 4) {
          throw new Error('Replay does not match the recorded sign')
        }
        const bounds = new Float32Array(bytes, 16, 4)
        if (!bounds.every(Number.isFinite)) throw new Error('Invalid replay bounds')
        if (!abort.signal.aborted) setRecording({ data, bounds, stride, values: new Float32Array(bytes, REPLAY_HEADER_BYTES) })
      })
      .catch(() => { if (!abort.signal.aborted) setRecording({ data, error: true }) })
    return () => abort.abort()
  }, [data])

  return <div className="teacher-replay" data-mirrored={mirrored}>
    {recording?.data !== data || recording.error ?
      <p role="status">{recording?.data === data ? '3D replay unavailable' : 'Loading 3D replay…'}</p> :
      <Canvas orthographic camera={{ position: [0, 0, 2], near: .01, far: 10 }} dpr={[1, 1.3]}
        fallback={<p>3D replay requires WebGL.</p>}>
        <color attach="background" args={['#193a34']} />
        <hemisphereLight args={['#fff5e8', '#748c96', 2.4]} />
        <directionalLight position={[1, 2, 3]} intensity={2.15} />
        <Suspense fallback={null}><TeacherModel videoRef={videoRef} data={data} recording={recording} /></Suspense>
      </Canvas>}
  </div>
}
