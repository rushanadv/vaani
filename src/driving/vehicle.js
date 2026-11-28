// Adapted from Bruno Simon's PhysicsVehicle.js (folio-2025, MIT).
// See public/folio-2025-license.txt. The chassis uses the upstream +X forward axis.
import { Quaternion, Vector3 } from 'three'
import { SPAWN, groundHeight } from './course.js'

export const STEP = 1 / 60
export const TIRE_RADIUS = 0.4
export const WHEELS = [[0.9, 0.75], [0.9, -0.75], [-0.9, 0.75], [-0.9, -0.75]]
const up = new Vector3(0, 1, 0)

export function createVehicle(RAPIER, placement = SPAWN) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
  world.timestep = STEP * 2
  const vertices = [], triangles = []
  const half = 106, width = half * 2 + 1
  for (let z = -half; z <= half; z++) {
    for (let x = -half; x <= half; x++) {
      vertices.push(x, groundHeight(x, z), z)
      const i = (z + half) * width + x + half
      if (x < half && z < half) triangles.push(i, i + width, i + 1, i + 1, i + width, i + width + 1)
    }
  }
  const floorGroups = 0x00010001
  const objectGroups = 0x00030005
  const bumperGroups = 0x00040002
  world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(vertices), new Uint32Array(triangles))
    .setFriction(0.4).setCollisionGroups(floorGroups))
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCanSleep(false))
  const collider = (x, y, z, height, offset = 0) => RAPIER.ColliderDesc.cuboid(x, y, z).setTranslation(offset, height, 0)
    .setFriction(0.4).setRestitution(0.15).setCollisionGroups(objectGroups)
  world.createCollider(collider(1.3, 0.4, 0.85, -0.1).setMassProperties(
    2.5, { x: 0, y: -0.5, z: 0 }, { x: 1, y: 1, z: 1 }, new Quaternion()), body)
  world.createCollider(collider(0.5, 0.15, 0.65, 0.4).setMass(0), body)

  world.createCollider(collider(1.5, 0.5, 0.9, -0.2, 0.1).setDensity(0.1).setCollisionGroups(bumperGroups), body)

  const controller = world.createVehicleController(body)
  controller.indexUpAxis = 1
  controller.setIndexForwardAxis = 0
  for (const [i, [x, z]] of WHEELS.entries()) {
    controller.addWheel({ x, y: 0, z }, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 }, 0.88, TIRE_RADIUS)
    controller.setWheelFrictionSlip(i, 0.9)
    controller.setWheelMaxSuspensionForce(i, 150)
    controller.setWheelMaxSuspensionTravel(i, 2)
    controller.setWheelSideFrictionStiffness(i, 3)
    controller.setWheelSuspensionCompression(i, 10)
    controller.setWheelSuspensionRelaxation(i, 2.7)
    controller.setWheelSuspensionStiffness(i, 20)
  }

  const car = { world, body, controller, position: new Vector3(), previous: new Vector3(),
    rotation: new Quaternion(), forward: new Vector3(), speed: 0, forwardSpeed: 0, goingForward: false }
  moveTo(car, placement)
  for (let i = 0; i < 35; i++) stepVehicle(car, {})
  return car
}

export function moveTo(car, { x, z, yaw }) {
  car.position.set(x, groundHeight(x, z) + 1.18, z)
  car.previous.copy(car.position)
  car.rotation.setFromAxisAngle(up, Math.PI / 2 - yaw)
  car.body.setTranslation(car.position, true)
  car.body.setRotation(car.rotation, true)
  car.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
  car.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
  car.speed = car.forwardSpeed = 0
  car.goingForward = false
}

export function stepVehicle(car, { throttle = 0, steering = 0, brake = false, boost = false }) {
  const scaled = STEP * 2
  const topSpeed = boost ? 40 : 5
  let engineForce = (brake ? 0 : throttle) * (boost ? 3 : 1) * 300 /
    (1 + Math.max(0, car.speed - topSpeed)) * scaled
  let braking = brake ? 1 : Math.abs(throttle) < 0.1 ? 0.06 : 0
  if (!brake && car.speed > 0.5 && ((throttle > 0 && !car.goingForward) || (throttle < 0 && car.goingForward))) {
    braking = 0.4
    engineForce = 0
  }

  const { controller } = car
  car.steer = steering * 0.5
  car.braking = brake || braking === 0.4
  controller.setWheelSteering(0, car.steer)
  controller.setWheelSteering(1, car.steer)
  for (let i = 0; i < 4; i++) {
    controller.setWheelBrake(i, braking * 35 * scaled)
    controller.setWheelEngineForce(i, engineForce)
  }

  controller.updateVehicle(STEP)
  car.world.step()
  car.previous.copy(car.position)
  car.position.copy(car.body.translation())
  car.rotation.copy(car.body.rotation())
  car.forward.set(1, 0, 0).applyQuaternion(car.rotation)
  const delta = car.position.clone().sub(car.previous)
  car.speed = delta.length() / scaled
  car.forwardSpeed = delta.dot(car.forward) / scaled
  car.goingForward = car.forwardSpeed > car.speed * 0.5
}
