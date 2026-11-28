// Regenerate with node scripts/bake-sign-replay.mjs after editing a sign or the Elena rig.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Vector3 } from 'three'
import { createRealisticAdapter, REALISTIC_ASSET_PATHS } from '../src/rigs/realistic/index.js'
import { BONE_STRIDE, REPLAY_HEADER_BYTES, REPLAY_MAGIC, WRIST_TRAVEL, recordedBones, recordedStride } from '../src/rigs/realistic/recorded.js'

const PUBLIC = new URL('../public/', import.meta.url)
const SMOOTHING = [-2, 3, 6, 7, 6, 3, -2].map(value => value / 21)
const MAX_GAP_FRAMES = 4

globalThis.self = globalThis
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 })
const assets = await Promise.all(REALISTIC_ASSET_PATHS.map(async path => {
  const bytes = await readFile(new URL(path, PUBLIC))
  return new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')
}))

function smoothTrack(frames, key) {
  let values = frames.map(frame => frame[key])
  let last = -1
  for (let i = 0; i < values.length; i++) {
    if (!values[i]) continue
    if (last >= 0 && i - last <= MAX_GAP_FRAMES + 1) {
      for (let gap = last + 1; gap < i; gap++) {
        const t = (gap - last) / (i - last)
        values[gap] = values[last].map((point, p) => point.map((value, axis) => value + (values[i][p][axis] - value) * t))
      }
    }
    last = i
  }
  // Smooth one continuous run at a time, padding its ends with its own endpoints.
  for (let pass = 0; pass < 2; pass++) {
    let lo = 0
    values = values.map((points, i, source) => {
      if (!points) { lo = i + 1; return null }
      const window = SMOOTHING.map((_, j) => {
        const offset = j - 3
        let index = i
        for (let step = 0; step < Math.abs(offset); step++) {
          const next = index + Math.sign(offset)
          if (next < lo || !source[next]) break
          index = next
        }
        return source[index]
      })
      return points.map((point, p) => point.map((_, axis) =>
        SMOOTHING.reduce((sum, weight, j) => sum + window[j][p][axis] * weight, 0)))
    })
  }
  return values
}

function bake(data) {
  const adapter = createRealisticAdapter(assets)
  const stride = recordedStride(adapter.hands)
  const bytes = Buffer.alloc(REPLAY_HEADER_BYTES + data.frames.length * stride * 4)
  bytes.writeUInt32LE(REPLAY_MAGIC, 0)
  bytes.writeUInt32LE(data.frames.length, 4)
  bytes.writeUInt32LE(stride, 8)
  bytes.writeUInt32LE(data.fps, 12)
  const values = new Float32Array(bytes.buffer, bytes.byteOffset + REPLAY_HEADER_BYTES, data.frames.length * stride)
  const target = new Vector3(), offset = new Vector3(), cuff = new Vector3()
  const bounds = [Infinity, -Infinity, Infinity, -Infinity]
  const bind = adapter.hands[0].getBindPoints()
  const scale = bind[0].distanceTo(bind[12]) * WRIST_TRAVEL
  let channel = 0
  for (const hand of adapter.hands) {
    const side = hand.label.toLowerCase()
    const world = smoothTrack(data.frames, side)
    const image = smoothTrack(data.frames, side + 'Image')
    const bones = recordedBones(hand)
    let opacity = 0
    for (let i = 0; i < data.frames.length; i++) {
      const visible = (data.handsUsed === 'both' || data.handsUsed === side) && Boolean(world[i] && image[i])
      opacity = visible ? Math.min(1, opacity + .5) : Math.max(0, opacity - .34)
      if (visible) {
        hand.sampleRecording(world[i].map(([x, y, z]) => ({ x, y, z })), i * 1000 / data.fps, 1 / data.fps)
        const [x, y, z] = image[i][0]
        target.set(x * scale, -y * scale, -z * scale * .45)
        hand.wrist.getWorldPosition(offset).sub(hand.cuff.getWorldPosition(cuff))
        hand.cuff.position.copy(hand.cuff.parent.worldToLocal(target.sub(offset)))
        hand.cuff.updateMatrixWorld(true)
        for (const point of hand.getBindPoints()) {
          bounds[0] = Math.min(bounds[0], point.x)
          bounds[1] = Math.max(bounds[1], point.x)
          bounds[2] = Math.min(bounds[2], point.y)
          bounds[3] = Math.max(bounds[3], point.y)
        }
      }
      let index = i * stride + channel
      values[index++] = i === 0 && visible ? 1 : opacity
      if (i === 0 && visible) opacity = 1
      for (const bone of bones) {
        bone.position.toArray(values, index)
        bone.quaternion.toArray(values, index + 3)
        index += BONE_STRIDE
      }
    }
    channel += 1 + bones.length * BONE_STRIDE
  }
  adapter.dispose()
  if (!bounds.every(Number.isFinite)) throw new Error('No teacher pose for ' + data.id)
  bounds.forEach((coordinate, i) => bytes.writeFloatLE(coordinate, 16 + i * 4))
  if (!values.every(Number.isFinite)) throw new Error('Invalid replay samples for ' + data.id)
  return bytes
}

const output = new URL('signs/replay/', PUBLIC)
await mkdir(output, { recursive: true })
for (const file of (await readdir(new URL('signs/data/', PUBLIC))).filter(name => name.endsWith('.json')).sort()) {
  const data = JSON.parse(await readFile(new URL('signs/data/' + file, PUBLIC), 'utf8'))
  await writeFile(new URL(data.id + '.bin', output), bake(data))
  console.log(data.id, data.frames.length, 'frames')
}
