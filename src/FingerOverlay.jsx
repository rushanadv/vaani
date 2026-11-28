import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Vector3 } from 'three'
import { convertLandmark, MIN_FINGER_SEGMENT_LENGTH_SQ } from './landmarks.js'

const RIG_COLOR = '#69e3ff'
const TARGET_COLOR = '#ffbc69'
const TARGET_INSET = 0.2

export default function FingerOverlay({ hand, landmarks }) {
  const rigLine = useRef(null)
  const targetLine = useRef(null)
  const buffers = useMemo(() => ({
    rig: new Float32Array(hand.segments.length * 6),
    target: new Float32Array(hand.segments.length * 6),
    start: new Vector3(), tip: new Vector3(), direction: new Vector3(), from: new Vector3(),
  }), [hand])

  useFrame(() => {
    const { start, tip, direction, from } = buffers
    if (!hand.isVisible()) {
      rigLine.current.setDrawRange(0, 0)
      targetLine.current.setDrawRange(0, 0)
      return
    }
    const points = landmarks()
    let rigOffset = 0, targetOffset = 0
    for (const segment of hand.segments) {
      segment.bone.getWorldPosition(start)
      segment.child.getWorldPosition(tip)
      start.toArray(buffers.rig, rigOffset)
      tip.toArray(buffers.rig, rigOffset + 3)
      rigOffset += 6

      convertLandmark(points?.[segment.from], from)
      convertLandmark(points?.[segment.to], direction).sub(from)
      const lengthSq = direction.lengthSq()
      if (!Number.isFinite(lengthSq) || lengthSq <= MIN_FINGER_SEGMENT_LENGTH_SQ) continue
      // Align origins and lengths to make angular differences visible.
      // Shorten the target stroke so both colors show when the angles match.
      direction.setLength(start.distanceTo(tip))
      tip.copy(start).addScaledVector(direction, 1 - TARGET_INSET)
      start.addScaledVector(direction, TARGET_INSET)
      start.toArray(buffers.target, targetOffset)
      tip.toArray(buffers.target, targetOffset + 3)
      targetOffset += 6
    }
    rigLine.current.setDrawRange(0, rigOffset / 3)
    targetLine.current.setDrawRange(0, targetOffset / 3)
    rigLine.current.attributes.position.needsUpdate = true
    targetLine.current.attributes.position.needsUpdate = true
  })

  return (
    <>
      <lineSegments frustumCulled={false} renderOrder={3}>
        <bufferGeometry ref={rigLine}>
          <bufferAttribute attach="attributes-position" args={[buffers.rig, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color={RIG_COLOR} depthTest={false} toneMapped={false} />
      </lineSegments>
      <lineSegments frustumCulled={false} renderOrder={4}>
        <bufferGeometry ref={targetLine}>
          <bufferAttribute attach="attributes-position" args={[buffers.target, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color={TARGET_COLOR} depthTest={false} toneMapped={false} />
      </lineSegments>
    </>
  )
}
