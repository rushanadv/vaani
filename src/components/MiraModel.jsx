import { Suspense, useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { AnimationMixer, Box3, LoopOnce, Vector3 } from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'

function Character({ src, gesture, reduced }) {
  const { scene, animations } = useGLTF(src, false, true)
  const model = useMemo(() => clone(scene), [scene])
  const group = useRef(null)
  const frame = useMemo(() => {
    const box = new Box3().setFromObject(model)
    const size = box.getSize(new Vector3())
    return { scale: 2.5 / Math.max(size.x, size.y, size.z, .01), center: box.getCenter(new Vector3()).negate() }
  }, [model])
  const mixer = useMemo(() => new AnimationMixer(model), [model])
  const invalidate = useThree(state => state.invalidate)
  useEffect(() => {
    const idle = animations.find(clip => clip.name.toLowerCase() === 'idle')
    const motion = animations.find(clip => clip.name.toLowerCase() === gesture)
    const clip = motion ?? idle
    if (!clip) return
    const action = mixer.clipAction(clip)
    if (clip !== idle) {
      action.setLoop(LoopOnce, 1)
      action.clampWhenFinished = true
    }
    action.reset().play()
    if (reduced) {
      mixer.setTime(Math.min(.25, clip.duration / 3))
      invalidate()
    }
    const rest = () => {
      if (idle && clip !== idle) mixer.clipAction(idle).reset().play().crossFadeFrom(action, .24, false)
    }
    mixer.addEventListener('finished', rest)
    return () => {
      mixer.removeEventListener('finished', rest)
      mixer.stopAllAction()
      mixer.uncacheRoot(model)
    }
  }, [animations, gesture, invalidate, mixer, model, reduced])

  useFrame(({ clock }, delta) => {
    if (reduced) return
    mixer.update(delta)
    if (!animations.length) group.current.scale.setScalar(frame.scale * (1 + .013 * Math.sin(clock.elapsedTime * 2.6)))
  })

  return <group ref={group} scale={frame.scale}><group position={frame.center}><primitive object={model} /></group></group>
}

export default function MiraModel(props) {
  return <Canvas aria-hidden="true" dpr={1} frameloop={props.reduced ? 'demand' : 'always'}
    orthographic camera={{ position: [.3, .45, 6], zoom: 68, near: .01, far: 20 }}
    gl={{ antialias: false, alpha: true }}>
    <hemisphereLight args={['#fff9e9', '#97b4a3', 2.1]} />
    <directionalLight args={['#fff5dc', 2.5]} position={[2, 3, 4]} />
    <Suspense fallback={null}><Character {...props} /></Suspense>
  </Canvas>
}
