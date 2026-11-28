import { useMemo, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import { MathUtils } from 'three'
import Headland, { GateMarkers } from './Headland.jsx'
import { SPAWN, groundHeight } from './course.js'
import { STEP, TIRE_RADIUS, WHEELS, moveTo, stepVehicle } from './vehicle.js'
import { createFollowCamera } from './followCamera.js'

function Trim({ position, dimensions, color, lit = false }) {
  return <mesh position={position}>
    <boxGeometry args={dimensions} />
    {lit ? <meshBasicMaterial color={color} /> : <meshStandardMaterial color={color} roughness={0.76} />}
  </mesh>
}

function Rover({ rig, body, hubs, tires, tailLights }) {
  return (
    <group ref={rig}>
      <mesh rotation-x={-Math.PI / 2} position-y={0.032}>
        <planeGeometry args={[3.5, 5.5]} />
        <shaderMaterial transparent depthWrite={false}
          vertexShader={`varying vec2 coord; void main() { coord = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`}
          fragmentShader={`varying vec2 coord; void main() { float r = length((coord - 0.5) * 2.0); gl_FragColor = vec4(0.015, 0.019, 0.026, 0.58 * (1.0 - smoothstep(0.35, 1.0, r))); }`} />
      </mesh>
      <group ref={body}>
        <RoundedBox args={[1.96, 0.57, 3.45]} radius={0.14} smoothness={2} position-y={0.70}>
          <meshStandardMaterial color="#cc6950" roughness={0.37} metalness={0.16} />
        </RoundedBox>
        <RoundedBox args={[1.58, 0.61, 1.67]} radius={0.16} smoothness={2} position={[0, 1.18, 0.21]}>
          <meshStandardMaterial color="#32454f" roughness={0.27} metalness={0.18} />
        </RoundedBox>
        <RoundedBox args={[1.68, 0.14, 1.76]} radius={0.045} smoothness={2} position={[0, 1.49, 0.23]}>
          <meshStandardMaterial color="#dcbfa0" roughness={0.63} />
        </RoundedBox>
        <Trim position={[0, 0.46, 1.68]} dimensions={[2.02, 0.21, 0.23]} color="#2a2c34" />
        <Trim position={[0, 0.46, -1.68]} dimensions={[2.02, 0.21, 0.23]} color="#2a2c34" />
        <Trim position={[0, 0.64, 1.749]} dimensions={[0.52, 0.17, 0.025]} color="#c7b49d" />
        <Trim position={[0, 0.66, -1.744]} dimensions={[0.88, 0.17, 0.03]} color="#292e37" />
        {[-1, 1].map((side, i) => (
          <group key={side}>
            <Trim position={[side * 0.73, 0.77, -1.732]} dimensions={[0.36, 0.16, 0.045]} color="#ffe4bb" lit />
            <mesh position={[side * 0.73, 0.76, 1.732]}>
              <boxGeometry args={[0.33, 0.15, 0.045]} />
              <meshBasicMaterial ref={node => { tailLights.current[i] = node }} color="#972c24" />
            </mesh>
            <Trim position={[side * 0.82, 1.19, -0.21]} dimensions={[0.055, 0.47, 0.075]} color="#be725f" />
          </group>
        ))}
      </group>
      {WHEELS.map(([z, x], i) => (
        <group key={i} position={[x, -TIRE_RADIUS, -z]} ref={node => { hubs.current[i] = node }}>
          <group ref={node => { tires.current[i] = node }}>
            <mesh rotation-z={Math.PI / 2}>
              <cylinderGeometry args={[TIRE_RADIUS, TIRE_RADIUS, 0.38, 18]} />
              <meshStandardMaterial color="#24252c" roughness={1} />
            </mesh>
            <mesh position-x={Math.sign(x) * 0.198} rotation-z={Math.PI / 2}>
              <cylinderGeometry args={[0.23, 0.23, 0.055, 10]} />
              <meshStandardMaterial color="#8c9094" roughness={0.57} />
            </mesh>
            <Trim position={[Math.sign(x) * 0.232, 0.07, 0]} dimensions={[0.022, 0.23, 0.075]} color="#3d444d" />
          </group>
        </group>
      ))}
    </group>
  )
}

function Driving({ input, car }) {
  const rig = useRef(null), body = useRef(null)
  const hubs = useRef([]), tires = useRef([]), tailLights = useRef([])
  const follow = useMemo(createFollowCamera, [])
  const state = useRef({ ready: false, time: 0, steer: 0 })

  useFrame(({ camera, size }, elapsed) => {
    const dt = Math.min(elapsed, 1 / 30)
    const reset = input.current.recover || car.position.y < -0.85
    if (reset) {
      input.current.recover = false
      moveTo(car, SPAWN)
      state.current.time = 0
    }
    const controls = input.current.read()
    state.current.time += dt
    while (state.current.time >= STEP) {
      state.current.time -= STEP
      stepVehicle(car, controls)

    }

    rig.current.position.copy(car.position)
    rig.current.quaternion.copy(car.rotation)
    rig.current.rotateY(-Math.PI / 2)
    const shadow = rig.current.children[0]
    shadow.position.y = groundHeight(car.position.x, car.position.z) - car.position.y + 0.085
    state.current.steer = MathUtils.lerp(state.current.steer, car.steer ?? 0, dt * 2 * 16)
    hubs.current.forEach((hub, i) => {
      const length = car.controller.wheelSuspensionLength(i) ?? 0.88
      hub.position.y = MathUtils.lerp(hub.position.y, Math.min(-0.5, -length), Math.min(1, dt * 2 * 25))
      hub.rotation.y = i < 2 ? state.current.steer : 0
      tires.current[i].rotation.x += car.forwardSpeed / TIRE_RADIUS * 0.006 * dt / STEP
    })
    body.current.position.y = -0.91
    tailLights.current.forEach(light => light.color.set(car.braking ? '#ff7653' : car.forwardSpeed < -0.2 ? '#f6e3ba' : '#972c24'))
    follow(camera, car.position, size.width / size.height, dt, !state.current.ready || reset)
    state.current.ready = true
  })

  return <><Headland /><GateMarkers /><Rover {...{ rig, body, hubs, tires, tailLights }} /></>
}

export default function DriveScene(props) {
  return <Canvas dpr={[1, 1.5]} camera={{ fov: 25, near: 0.1, far: 200 }}
    fallback={<p className="drive-fallback">3D is unavailable. Open the lesson list to continue.</p>}>
    <Driving {...props} />
  </Canvas>
}
