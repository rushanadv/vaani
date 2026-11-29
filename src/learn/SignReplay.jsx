import { Suspense, useEffect, useLayoutEffect, useMemo } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { AnimationClip, AnimationMixer, LoopOnce } from 'three'
import { createPolyOneAdapter, POLYONE_ASSET_PATH } from '../rigs/polyone/index.js'
import { prepareStudioHands } from '../rigs/polyone/studioMaterial.js'

const MODEL = import.meta.env.BASE_URL + POLYONE_ASSET_PATH
export function preloadReplayModel() { useGLTF.preload(MODEL) }

function RecordedHands({ videoRef, recording, hidden }) {
  const { scene } = useGLTF(MODEL)
  const adapter = useMemo(() => createPolyOneAdapter(scene), [scene])
  const mixer = useMemo(() => new AnimationMixer(adapter.mount), [adapter])
  const camera = useThree(state => state.camera)
  const invalidate = useThree(state => state.invalidate)
  const { width, height } = useThree(state => state.size)
  useEffect(() => {
    const disposeNormal = prepareStudioHands(adapter.mount)
    return () => { disposeNormal(); adapter.dispose() }
  }, [adapter])

  useLayoutEffect(() => {
    if (!recording || !width || !height) return
    const [left, bottom, right, top] = recording.bounds
    camera.position.set((left + right) / 2, (bottom + top) / 2, 2)
    camera.zoom = Math.min(width / (right - left), height / (top - bottom)) * .90
    camera.updateProjectionMatrix()
  }, [recording, camera, width, height])

  useLayoutEffect(() => {
    for (const hand of adapter.hands) hand.setRecordedOpacity(Number(Boolean(recording?.sides.includes(hand.label))))
    if (!recording) return
    const clip = AnimationClip.parse(recording.clip)
    const action = mixer.clipAction(clip).setLoop(LoopOnce, 1)
    action.clampWhenFinished = true
    action.play()
    return () => { action.stop(); mixer.uncacheClip(clip) }
  }, [recording, mixer, adapter])

  useEffect(() => {
    const video = videoRef.current
    if (hidden || !video || !recording) return
    const hasFrameCallback = typeof video.requestVideoFrameCallback === 'function'
    let frame
    let lastTime
    function schedule() {
      frame = hasFrameCallback ? video.requestVideoFrameCallback(paint) : requestAnimationFrame(paint)
    }
    function paint() {
      if (video.currentTime !== lastTime) {
        lastTime = video.currentTime
        invalidate()
      }
      schedule()
    }
    const seek = () => invalidate()
    video.addEventListener('seeked', seek)
    invalidate()
    schedule()
    return () => {
      if (hasFrameCallback) video.cancelVideoFrameCallback(frame)
      else cancelAnimationFrame(frame)
      video.removeEventListener('seeked', seek)
    }
  }, [hidden, invalidate, recording, videoRef])

  useFrame(() => {
    if (recording) mixer.setTime(Math.min(recording.clip.duration - .001, videoRef.current?.currentTime ?? 0))
  })

  const scale = recording?.scale ?? .1
  return <>
    <mesh position={[0, -.8 * scale, -.2]} scale={[scale * 1.13, scale * 1.3, 1]}>
      <circleGeometry args={[1, 48]} /><meshBasicMaterial color="#9ac8be" transparent opacity={.15} depthWrite={false} />
    </mesh>
    <mesh position={[0, .62 * scale, -.19]} scale={[scale * .36, scale * .49, 1]}>
      <circleGeometry args={[1, 48]} /><meshBasicMaterial color="#a9d7cd" transparent opacity={.19} depthWrite={false} />
    </mesh>
    <primitive object={adapter.mount} />
  </>
}

export default function SignReplay({ videoRef, recording, hidden }) {
  return <div className="sign-replay" data-recorded={recording?.clip.name}>
    <Canvas frameloop={hidden ? 'never' : 'demand'} orthographic camera={{ position: [0, 0, 2], near: .01, far: 8 }} dpr={1}
      fallback={<p className="sign-replay-status">3D replay needs WebGL.</p>}>
      <color attach="background" args={['#e5f2ec']} />
      <hemisphereLight args={['#fff5e6', '#a0c7c0', 2]} />
      <directionalLight position={[1, 2, 3]} color="#fff2df" intensity={2} />
      <directionalLight position={[-2, 1, -2]} color="#baf2eb" intensity={1} />
      <Suspense fallback={null}><RecordedHands {...{ videoRef, recording, hidden }} /></Suspense>
    </Canvas>
  </div>
}
