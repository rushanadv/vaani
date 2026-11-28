// Deterministic replay through the same per-hand adapter used by the render loop.
// No video, renderer, texture decoding, or animation mixer is required.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createGestureFixtures } from '../src/gestureFixtures.js'
import { convertLandmark } from '../src/landmarks.js'
import { createRealisticAdapter, REALISTIC_ASSET_PATHS } from '../src/rigs/realistic/index.js'

globalThis.self = globalThis
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 })
const assets = await Promise.all(REALISTIC_ASSET_PATHS.map(async path => {
  const file = await readFile(new URL('../public/' + path, import.meta.url))
  return new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '')
}))
const adapter = createRealisticAdapter(assets)
const step = 1000 / 60
const up = new Vector3(0, 1, 0)
for (const hand of adapter.hands) {
  const poses = createGestureFixtures(hand.getBindPoints())
  let time = 0
  let track
  function tick(worldLandmarks) {
    time += step
    if (worldLandmarks) track = { detected: true, lastSeenMs: time, receivedMs: time, worldLandmarks }
    hand.updateTracking(track, time, step / 1000)
  }
  function hold(pose, frames) {
    for (let i = 0; i < frames; i++) tick(i % 3 === 0 ? pose : undefined)
  }
  const tip = id => hand.segments.find(s => s.to === id).child.getWorldPosition(new Vector3())
  const reach = id => tip(id).distanceTo(hand.wrist.getWorldPosition(new Vector3()))
  const rotate = (points, angle) => points.map(p => convertLandmark(convertLandmark(p).applyAxisAngle(up, angle)))
  hold(poses.open, 60)
  const wrist = hand.cuff.quaternion.clone()
  const index = tip(8)
  let angleSquared = 0
  let positionSquared = 0
  for (let i = 0; i < 180; i++) {
    const noisy = rotate(poses.open, Math.sin(i * 7.1) * 0.023)
    noisy[8].z += Math.cos(i * 1.91) * 0.001
    tick(i % 3 === 0 ? noisy : undefined)
    angleSquared += wrist.angleTo(hand.cuff.quaternion) ** 2
    positionSquared += tip(8).distanceToSquared(index)
  }
  const rmsDegrees = Math.sqrt(angleSquared / 180) * 180 / Math.PI
  const rmsMillimeters = Math.sqrt(positionSquared / 180) * 1000
  assert.ok(rmsDegrees < 0.1 && rmsMillimeters < 0.3)
  const turned = rotate(poses.open, Math.PI / 3)
  let response
  for (let i = 0; i < 60; i++) {
    tick(i % 3 === 0 ? turned : undefined)
    if (!response && wrist.angleTo(hand.cuff.quaternion) >= 0.9 * Math.PI / 3) response = (i + 1) * step
  }
  assert.ok(response <= 67)
  hold(poses.open, 45)
  const straight = [8, 12, 16, 20].map(reach)
  const curled = () => [8, 12, 16, 20].every((id, i) => reach(id) < straight[i] * 0.65)
  for (let i = 1; i <= 90; i++) {
    tick(poses.open.map((p, j) => p.clone().lerp(poses.fist[j], i / 90)))
  }
  assert.ok(curled())
  for (let cycle = 0; cycle < 3; cycle++) {
    hold(poses.open, 12)
    assert.ok(reach(8) > straight[0] * 0.92)
    hold(poses.fist, 12)
    assert.ok(curled())
  }
  const occluded = poses.fist.slice()
  occluded[8] = occluded[7]
  for (let i = 0; i <= 60; i++) {
    tick(rotate(occluded, i * Math.PI / 60))
    assert.ok(curled())
  }
  hand.setTrackingActive(false)
  for (const [pose, expected] of [['point', [true, false]], ['victory', [true, true]]]) {
    hold(poses[pose], 30)
    assert.deepEqual([8, 12].map((id, i) => reach(id) > straight[i] * 0.9), expected)
    assert.ok(reach(16) < straight[2] * 0.8)
  }
  hold(poses.pinch, 60)
  assert.ok(tip(4).distanceTo(tip(8)) < 0.007)

  // Inference stalls with no negative evidence. Then an actual miss,
  // an invalid palm, and a delayed valid result arrive in succession.
  hold(undefined, 60)
  assert.ok(hand.isVisible())
  track = { ...track, detected: false }
  hold(undefined, 30)
  assert.equal(hand.isVisible(), false)
  tick(Array(21).fill(poses.open[0]))
  assert.equal(hand.isVisible(), false)
  hold(undefined, 21)
  track = { detected: true, lastSeenMs: time - 300, receivedMs: time, worldLandmarks: poses.open }
  tick()
  assert.ok(hand.isVisible())
  hand.setTrackingActive(false)
  assert.ok(hand.isVisible())
  console.log(hand.label, { rmsDegrees, rmsMillimeters, responseMs: response }, 'gestures and dropout passed')
}
adapter.dispose()
