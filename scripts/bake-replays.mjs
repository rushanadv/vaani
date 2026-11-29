import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { AnimationClip, QuaternionKeyframeTrack, VectorKeyframeTrack, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { signs } from '../src/data/curriculum.js'
import { createPolyOneAdapter } from '../src/rigs/polyone/index.js'

const root = new URL('../public/', import.meta.url)
const output = new URL('signs/replays/', root)
const weights = [-36, 9, 44, 69, 84, 89, 84, 69, 44, 9, -36].map(n => n / 429)
globalThis.self = globalThis
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 })
const model = await readFile(new URL('models/hands.glb', root))
const { scene } = await new GLTFLoader().parseAsync(model.buffer.slice(model.byteOffset, model.byteOffset + model.byteLength), '')

function fill(frames, key, fps) {
  const source = frames.map(frame => frame[key])
  const first = source.findIndex(Boolean)
  if (first < 0) return null
  let last = first
  const filled = source.map((points, index) => {
    if (points) {
      last = index
      return points
    }
    const next = source.findIndex((value, i) => i > index && value)
    if (index < first || next < 0 || next - last - 1 > .5 * fps) return source[last]
    const alpha = (index - last) / (next - last)
    return source[last].map((point, p) => point.map((value, axis) => value + alpha * (source[next][p][axis] - value)))
  })
  return filled.map((points, i) => points.map((point, p) => point.map((_, axis) => weights.reduce((sum, weight, j) =>
    sum + filled[Math.min(filled.length - 1, Math.max(0, i + j - 5))][p][axis] * weight, 0))))
}

await mkdir(output, { recursive: true })
for (const id of Object.keys(signs)) {
  const data = JSON.parse(await readFile(new URL(`signs/data/${id}.json`, root)))
  const rig = createPolyOneAdapter(scene)
  const times = data.frames.map(frame => frame.t)
  const bounds = [Infinity, Infinity, -Infinity, -Infinity]
  const tracks = []
  const sides = []
  const size = rig.hands[0].getBindPoints()
  const scale = size[0].distanceTo(size[12]) * .88
  for (const hand of rig.hands) {
    const side = hand.label.toLowerCase()
    const world = fill(data.frames, side, data.fps)
    const image = fill(data.frames, side + 'Image', data.fps)
    if (!world || !image || (data.handsUsed !== 'both' && data.handsUsed !== side)) continue
    sides.push(hand.label)
    const bones = [hand.cuff, hand.wrist, ...hand.segments.map(segment => segment.bone)]
    const rotations = bones.map(() => [])
    const positions = []
    for (const [i, pose] of world.entries()) {
      const stamp = times[i] * 1000
      const points = pose.map(([x, y, z]) => ({ x, y, z }))
      const [x, y] = image[i][0]
      hand.updatePractice({ detected: true, receivedMs: stamp, lastSeenMs: stamp, worldLandmarks: points },
        stamp, 1 / data.fps, null, [x * scale, -y * scale, 0])
      positions.push(...hand.cuff.position.toArray())
      bones.forEach((bone, j) => rotations[j].push(...bone.quaternion.toArray()))
      const margin = scale * .17
      for (const { x, y } of hand.getBindPoints()) {
        bounds[0] = Math.min(x - margin, bounds[0]); bounds[1] = Math.min(y - margin, bounds[1])
        bounds[2] = Math.max(x + margin, bounds[2]); bounds[3] = Math.max(y + margin, bounds[3])
      }
    }
    bones.forEach((bone, i) => tracks.push(new QuaternionKeyframeTrack(bone.name + '.quaternion', times, rotations[i])))
    tracks.push(new VectorKeyframeTrack(hand.cuff.name + '.position', times, positions))
  }
  if (!sides.length || bounds.some(value => !Number.isFinite(value))) throw new Error(`No recorded pose for ${id}`)
  const clip = new AnimationClip(id, data.duration, tracks).optimize()
  await writeFile(new URL(id + '.json', output), JSON.stringify({ clip: AnimationClip.toJSON(clip), bounds, sides, scale }) + '\n')
  rig.dispose()
  console.log(id, times.length, sides.join('/'), tracks.length + ' tracks')
}
