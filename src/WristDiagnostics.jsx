import { useRef } from 'react'
import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { GESTURE_LABELS } from './gestureFixtures.js'

export const WRIST_POSES = {
  front: { label: 'Palm-front', yaw: 0 },
  edge: { label: 'Edge-on', yaw: Math.PI / 2 },
  back: { label: 'Palm-back', yaw: Math.PI },
}
const AXIS_LENGTH = 0.032

function BoneAxes({ bone, kind }) {
  const marker = useRef(null)
  useFrame(() => {
    bone.getWorldPosition(marker.current.position)
    bone.getWorldQuaternion(marker.current.quaternion)
  })

  return (
    <group ref={marker}>
      <axesHelper args={[AXIS_LENGTH]} material-depthTest={false} renderOrder={2} />
      <Html pointerEvents="none" zIndexRange={[2, 0]}>
        <span className={`wrist-marker wrist-marker--${kind.toLowerCase()}`}>{kind} · {bone.name}</span>
      </Html>
    </group>
  )
}

export function WristMarkers({ hand }) {
  return (
    <>
      <BoneAxes bone={hand.cuff} kind="Cuff" />
      <BoneAxes bone={hand.wrist} kind="Wrist" />
    </>
  )
}

export function WristDiagnostics({ poses, onChange }) {
  const poseLabels = {
    ...Object.fromEntries(Object.entries(WRIST_POSES).map(([id, { label }]) => [id, label])),
    ...GESTURE_LABELS,
  }
  return (
    <aside className="wrist-diagnostics" aria-label="Wrist diagnostics">
      <div className="wrist-diagnostics-heading">
        <strong>Wrist diagnostics</strong>
        <span>Camera off</span>
      </div>
      {Object.entries(poses).map(([hand, pose]) => (
        <div className="wrist-diagnostics-row" key={hand}>
          <label htmlFor={`wrist-pose-${hand}`}>{hand} hand</label>
          <select id={`wrist-pose-${hand}`} value={pose} onChange={(event) => onChange(hand, event.target.value)}>
            {Object.entries(poseLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
      ))}
    </aside>
  )
}
