import { FINGER_LANDMARKS } from '../fingerLandmarks.js'

export const SAMPLE_MS = 1000 / 15
export const SIGNING_SPACE_BOTTOM = .92
export const TEMPLATE_FRAMES = 32
const chains = Object.values(FINGER_LANDMARKS)
const sub = (a, b) => a.map((x, i) => x - b[i])
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0)
const unit = v => { const length = Math.hypot(...v); return v.map(x => length > 1e-6 ? x / length : 0) }
const cross = ([a,b,c], [x,y,z]) => [b*z-c*y, c*x-a*z, a*y-b*x]
const middle = (a,b) => a.map((x,i) => (x+b[i]) / 2)
const angle = (a,b) => Math.acos(Math.max(-1, Math.min(1, dot(unit(a),unit(b))))) / Math.PI
const objectPoint = p => [p.x,p.y,p.z]

export function liveFrame(tracks, body, aspect, now) {
  const hands = {}
  for (const side of ['left','right']) {
    const track = tracks[side === 'left' ? 'Left' : 'Right']
    if (track?.detected && now - track.receivedMs < 180) hands[side] = {
      image: track.imageLandmarks.map(objectPoint), world: track.worldLandmarks.map(objectPoint),
    }
  }
  return frameFeatures({ hands, ...body }, aspect)
}

export function frameFeatures({ hands, body, bodyWorld }, aspect = 1) {
  if (!body || !bodyWorld) return null
  const image = body.map(([x,y]) => [x * aspect, y])
  const shoulder = middle(image[0], image[1])
  const across = sub(image[0], image[1])
  const width = Math.hypot(...across)
  if (width < .05) return null
  const x2 = unit(across)
  const y2 = [-x2[1], x2[0]]
  const x3 = unit(sub(bodyWorld[0],bodyWorld[1]))
  const down = unit(sub(middle(bodyWorld[2],bodyWorld[3]),middle(bodyWorld[0],bodyWorld[1])))
  const z3 = unit(cross(x3,down))
  const y3 = unit(cross(z3,x3))
  const basis = [x3,y3,z3]
  return Object.fromEntries(Object.entries(hands).map(([side, { world: w, image: l }]) => {
    const palmAxis = sub(w[9],w[0])
    const normal = unit(cross(sub(w[5],w[17]),palmAxis))
    const forward = unit(sub(w[12],w[9]))
    const flex = []
    const rays = []
    for (const [a,b,c,d] of chains) {
      const proximal = sub(w[b],w[a]), middle = sub(w[c],w[b]), tip = sub(w[d],w[c])
      flex.push(angle(sub(w[a],w[0]),proximal),angle(proximal,middle),angle(middle,tip))
      rays.push(proximal)
    }
    const spread = rays.slice(1).map((ray,i) => angle(rays[i],ray))
    const wrist = sub([l[0][0] * aspect,l[0][1]],shoulder)
    return [side, { shape: [...flex,...spread,...basis.map(axis => dot(normal,axis)),...basis.map(axis => dot(forward,axis))],
      location: [dot(x2,wrist)/width,dot(y2,wrist)/width] }]
  }))
}

export function activity(a, b) {
  if (!a || !b) return 0
  return Math.max(0,...Object.keys(b).map(side => {
    if (!a[side]) return 0
    const step = sub(b[side].location,a[side].location)
    const digits = sub(b[side].shape.slice(0,19),a[side].shape.slice(0,19))
    return Math.hypot(...step) + Math.hypot(...digits) * .25
  }))
}

function fill(frames, side) {
  let last = frames.find(frame => frame[side])?.[side]
  return frames.map(frame => {
    if (frame[side]) last = frame[side]
    return last
  })
}

export function resample(sequence, dominant, trim = false) {
  let frames = sequence.filter(frame => frame && Object.keys(frame).length)
  if (trim && frames.length >= 8) {
    const speed = frames.map((frame,i) => activity(frames[i-1],frame))
    const upper = [...speed].sort((a,b) => a-b)[Math.floor(speed.length*.83)]
    const active = speed.map((value,i) => value >= Math.max(.046,upper*.31) ? i : -1).filter(i => i >= 0)
    if (active.length > 3) frames = frames.slice(Math.max(0,active[0]-2),active.at(-1)+3)
  }
  if (frames.length < 4) return null
  const other = dominant === 'left' ? 'right' : 'left'
  const energy = Object.fromEntries([dominant,other].map(side => {
    const samples = frames.flatMap(frame => frame[side] ? [frame[side].location] : [])
    const span = samples.length ? [0,1].map(axis => {
      const sorted = samples.map(point => point[axis]).sort((a,b)=>a-b)
      return sorted[Math.floor((sorted.length-1)*.9)] - sorted[Math.floor((sorted.length-1)*.1)]
    }) : [0,0]
    return [side, Math.hypot(...span)]
  }))
  const primary = !frames.some(frame => frame[dominant]) || energy[other] > Math.max(.26,energy[dominant]*1.45) ? other : dominant
  const secondary = primary === dominant ? other : dominant
  const inSpace = frames.map((frame,i) => frame[primary]?.location[1] < SIGNING_SPACE_BOTTOM ? i : -1).filter(i => i >= 0)
  if (inSpace.length >= 4) frames = frames.slice(inSpace[0], inSpace.at(-1) + 1)
  const sides = [primary]
  if (energy[secondary] > Math.max(.25,energy[primary]*.34) && frames.filter(frame=>frame[secondary]).length > frames.length*.42) sides.push(secondary)
  const filled = sides.map(side => fill(frames,side))
  return Array.from({length: TEMPLATE_FRAMES}, (_, i) => {
    const t = i * (frames.length - 1)/(TEMPLATE_FRAMES - 1)
    return filled.map(track => {
      const a = track[Math.floor(t)], b = track[Math.ceil(t)]
      const mix = (left,right) => left.map((n,j)=>n+(t%1)*(right[j]-n))
      const location = mix(a.location,b.location)
      const lo = track[Math.max(0,Math.round(t)-1)].location
      const hi = track[Math.min(track.length-1,Math.round(t)+1)].location
      const velocity = sub(hi,lo)
      const length = Math.hypot(...velocity)
      return { shape: mix(a.shape,b.shape), location, movement: [...unit(velocity).map(n=>n*Math.min(1,length/.16)),Math.min(1,length/.38)] }
    })
  })
}
