import { FINGER_LANDMARKS } from '../fingerLandmarks.js'

// 1 = strict (original thresholds). Lower is more forgiving.
export const STRICTNESS = .4
// 0 at strictness 1, 1 at the 0.4 default.
export const LENIENCY = (1 - STRICTNESS) / .6
const ZONE_WIDTH = 1 + .15 * LENIENCY

export const RULE_SIGNS = ['hello', 'thank_you', 'good', 'bad', 'happy', 'sad', 'sick']
export const SHAPES = ['OPEN', 'FLAT_CLOSED', 'FIST', 'POINT', 'V', 'THUMB_UP', 'CLAW', 'OK', 'OTHER']
export const ZONES = ['HEAD', 'FACE', 'CHIN', 'CHEST', 'STOMACH', 'NEUTRAL', 'SIDE']
export const MOVEMENTS = ['UP', 'DOWN', 'TOWARD_CAMERA', 'SIDEWAYS', 'CIRCULAR', 'REPEATED_TAP', 'STILL']
export const PALMS = ['TOWARD_BODY', 'AWAY', 'UP', 'DOWN', 'SIDEWAYS']
export const PARAMETERS = { handshape:'Handshape', location:'Location', movement:'Movement', palm:'Palm' }
export const TRACK_HOLD_MS = 300
const STOP_MS = 400 - 200 * LENIENCY // stillness before the attempt is judged
const ATTEMPT_MS = 5000
const START_DELTA = .043
const BASE_WRIST_TRAVEL = .135
const MIN_WRIST_TRAVEL = BASE_WRIST_TRAVEL * (1 - .2 * LENIENCY)
const FINGERS = Object.values(FINGER_LANDMARKS)

const add = (a,b) => a.map((value,i) => value+b[i])
const sub = (a,b) => a.map((value,i) => value-b[i])
const scale = (a,n) => a.map(value => value*n)
const dot = (a,b) => a.reduce((sum,value,i) => sum+value*b[i],0)
const norm = a => Math.hypot(...a)
const unit = a => scale(a,1/(norm(a)||1))
const mid = (a,b) => scale(add(a,b),.5)
const cross = ([a,b,c],[x,y,z]) => [b*z-c*y,c*x-a*z,a*y-b*x]
const dist = (a,b) => norm(sub(a,b))
const mean = points => scale(points.reduce(add),1/points.length)
const degrees = (a,b) => Math.acos(Math.max(-1,Math.min(1,dot(unit(a),unit(b))))) * 180/Math.PI
const mode = items => {
  const counts = new Map()
  for (const value of items) counts.set(value,(counts.get(value) ?? 0)+1)
  return [...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]
}

export function extractHandshape(points) {
  const width = dist(points[5], points[17])
  if (width < .005) return { handshape:'OTHER', fingers:[], thumb:'tucked' }
  const fingers = FINGERS.slice(1).map(([a,b,c,d]) => {
    const segments = [sub(points[b],points[a]), sub(points[c],points[b]), sub(points[d],points[c])]
    const joint = degrees(segments[0],segments[1]) + degrees(segments[1],segments[2])
    const reach = dist(points[d],points[a]) / segments.reduce((sum,segment)=>sum+norm(segment),0)
    return joint < 59 && reach > .77 ? 'extended' : joint > 112 || reach < .52 ? 'curled' : 'bent'
  })
  const thumbDirection = sub(points[4],points[2])
  const thumbAngle = degrees(sub(points[3],points[2]),sub(points[4],points[3]))
  const thumbReach = dist(points[4],points[5])/width
  const thumb = thumbReach > .66 && thumbAngle < 48 ? 'extended'
    : dist(points[4],mid(points[5],points[17])) < .72*width && thumbAngle > 37 ? 'tucked' : 'across palm'
  const apart = [8,12,16].map((tip,i)=>dist(points[tip],points[12+i*4])/width)
  const [index,middle,ring,pinky] = fingers
  const extended = fingers.filter(finger=>finger==='extended').length
  let handshape = 'OTHER'
  if (dist(points[4],points[8]) < .47*width && index !== 'extended' &&
      fingers.slice(1).filter(finger=>finger!=='curled').length >= 2) handshape = 'OK'
  else if (extended === 4) handshape = Math.max(...apart) < .40 ? 'FLAT_CLOSED' : 'OPEN'
  else if (index==='extended' && extended===1) handshape = 'POINT'
  else if (index==='extended' && middle==='extended' && ring!=='extended' && pinky!=='extended') handshape = 'V'
  else if (!extended && fingers.filter(finger=>finger==='curled').length>=2) {
    handshape = thumb==='extended' && norm(thumbDirection) > .46*width ? 'THUMB_UP' : 'FIST'
  } else if (fingers.every(finger=>finger==='bent')) handshape = 'CLAW'
  return { handshape, fingers, thumb }
}

export function extractLocation(x,y,noseY,hipY) {
  if (Math.abs(x) > 1.27*ZONE_WIDTH) return 'SIDE'
  if (y < noseY-.20) return 'HEAD'
  if (y < noseY+.22) return 'FACE'
  if (y < -.15) return 'CHIN'
  if (y < hipY*.44) return Math.abs(x) > .63*ZONE_WIDTH ? 'NEUTRAL' : 'CHEST'
  if (y < hipY+.12) return Math.abs(x) > .70*ZONE_WIDTH ? 'NEUTRAL' : 'STOMACH'
  return 'SIDE'
}

export function extractFrame({ hands, body, bodyWorld }, aspect = 1) {
  if (!body?.[4] || !bodyWorld?.[4]) return null
  const [left,right,hipLeft,hipRight,nose] = body.map(([x,y])=>[x*aspect,y])
  const shoulder = mid(left,right)
  const width = dist(left,right)
  if (width < .055) return null
  const across = unit(sub(right,left))
  // Image y grows downward, independent of left/right label conventions.
  const down = [-across[1],across[0]]
  const vertical = down[1] < 0 ? scale(down,-1) : down
  const toBody = point => [dot(sub(point,shoulder),across)/width,dot(sub(point,shoulder),vertical)/width]
  const noseY = toBody(nose)[1]
  const hipY = Math.max(.54,toBody(mid(hipLeft,hipRight))[1])
  const worldShoulder = mid(bodyWorld[0],bodyWorld[1])
  const worldWidth = dist(bodyWorld[0],bodyWorld[1])
  const bodyUp = unit(sub(worldShoulder,mid(bodyWorld[2],bodyWorld[3])))
  let forward = unit(cross(sub(bodyWorld[1],bodyWorld[0]),bodyUp))
  if (forward[2] > 0) forward = scale(forward,-1)
  const poseWrists = [body[5],body[6]]
  return Object.fromEntries(Object.entries(hands).map(([side,hand]) => {
    const wrist = hand.image[0]
    const [x,y] = toBody([wrist[0]*aspect,wrist[1]])
    const closest = poseWrists.map((point,i)=>({ index:i, distance:point ? dist(point.slice(0,2),wrist.slice(0,2)) : Infinity }))
      .sort((a,b)=>a.distance-b.distance)[0]
    const poseWrist = closest.distance < .10 && worldWidth > .06 ? bodyWorld[closest.index+5] : null
    const depth = poseWrist ? dot(sub(poseWrist,worldShoulder),forward)/worldWidth : null
    const world = hand.world
    const normal = scale(unit(cross(sub(world[5],world[17]),sub(world[9],world[0]))),side==='left' ? -1 : 1)
    const verticalPalm = dot(normal,bodyUp), frontPalm = dot(normal,forward)
    const palm = Math.abs(verticalPalm) > .62 && Math.abs(verticalPalm) > Math.abs(frontPalm)
      ? (verticalPalm > 0 ? 'UP' : 'DOWN')
      : Math.abs(frontPalm) > .56 ? (frontPalm > 0 ? 'AWAY' : 'TOWARD_BODY') : 'SIDEWAYS'
    return [side,{ ...extractHandshape(world), zone:extractLocation(x,y,noseY,hipY), palm, xyz:[x,y,depth], raised:y<Math.min(1.25,hipY+.03) }]
  }))
}

function motionVector(a,b) {
  return [b[0]-a[0],b[1]-a[1],a[2]===null || b[2]===null ? 0 : b[2]-a[2]]
}

export function extractMovement(path, minTravel = MIN_WRIST_TRAVEL) {
  if (path.length < 4) return 'STILL'
  const last = path.length-1
  const span = Math.max(1,Math.floor(path.length*.14))
  const start = mean(path.slice(0,span)), end = mean(path.slice(-span))
  const delta = motionVector(start,end)
  // Depth comes from the pose wrist; require broad coverage before trusting it.
  if (path.filter(point=>point[2]!==null).length < path.length*.8 ||
      path.slice(0,span).some(point=>point[2]===null) || path.slice(-span).some(point=>point[2]===null)) delta[2]=0
  const spanXY = [0,1].map(axis => Math.max(...path.map(p=>p[axis]))-Math.min(...path.map(p=>p[axis])))
  const net = norm(delta)
  const indices = Array.from(new Set([0, ...Array.from({length:10},(_,i)=>Math.round(i*last/9)),last]))
  const course = indices.map(index=>path[index])
  let travel = 0, signedArea = 0
  for (let i=1;i<course.length;i++) {
    travel += dist(course[i].slice(0,2),course[i-1].slice(0,2))
    signedArea += (course[i-1][0]-start[0])*(course[i][1]-start[1])-(course[i-1][1]-start[1])*(course[i][0]-start[0])
  }
  if (Math.min(...spanXY) > .17 && Math.abs(signedArea) > .08 && net < Math.hypot(...spanXY)*.72) return 'CIRCULAR'
  const axis = spanXY[0] > spanXY[1] ? 0 : 1
  const moves = course.slice(1).map((p,i)=>p[axis]-course[i][axis]).filter(step=>Math.abs(step)>.052)
  const reversals = moves.slice(1).filter((step,i)=>step*moves[i]<0).length
  if ((reversals >= 2 && spanXY[axis] > .15 && travel > .28) ||
      (reversals >= 1 && spanXY[axis] > .30 && Math.abs(delta[axis]) < spanXY[axis]*.40)) return 'REPEATED_TAP'
  if (delta[2] > .18 && Math.hypot(delta[0],delta[1]) < minTravel) return 'TOWARD_CAMERA'
  if (Math.hypot(delta[0],delta[1]) < minTravel) return 'STILL'
  if (Math.abs(delta[0]) > Math.abs(delta[1])*1.07) return 'SIDEWAYS'
  return delta[1] < 0 ? 'UP' : 'DOWN'
}

function frameDelta(a,b) {
  let max = 0
  for (const side of ['left','right']) {
    if (!a?.[side] || !b?.[side] || !b[side].raised) continue
    const d = motionVector(a[side].xyz,b[side].xyz)
    max = Math.max(max,Math.hypot(d[0],d[1],d[2]*.38))
  }
  return max
}

export function createAttempt() {
  let previous = null, warm = [], active = null, lastMotion = 0, started = 0, lastGood = 0
  function finish() {
    const frames = active
    active = null
    warm = []
    previous = null
    return frames
  }
  return {
    step(frame,now) {
      const visible = frame && Object.values(frame).some(hand=>hand.raised)
      if (visible) {
        const delta = frameDelta(previous,frame)
        const prior = warm[0]
        const slowTravel = prior && now-prior.t >= 110 ? frameDelta(prior.frame,frame) : 0
        if (!active && (delta >= START_DELTA || slowTravel >= .083)) {
          started = now
          active = warm.map(item=>item.frame)
          lastMotion = now
        }
        if (active) {
          active.push(frame)
          if (delta >= .027 || slowTravel >= .058) lastMotion = now
        }
        lastGood = now
        previous = frame
        warm = [...warm,{ t:now,frame }].filter(item=>now-item.t<180)
      } else if (now - lastGood > TRACK_HOLD_MS) {
        previous = null
        warm = []
      }
      if (active && (now-started >= ATTEMPT_MS || now-lastMotion >= STOP_MS || now-lastGood > TRACK_HOLD_MS)) return finish()
      return null
    },
    get live() { return active },
    finish,
  }
}

function summarizeHand(track) {
  const inner = track.slice(Math.floor(track.length*.15),Math.ceil(track.length*.88))
  const shapes = inner.map(hand=>hand.handshape)
  const usable = shapes.filter(shape=>shape!=='OTHER')
  const shape = mode(usable.length>=shapes.length*.47 ? usable : shapes)
  const first = track.slice(0,Math.max(1,Math.ceil(track.length*.18)))
  const last = track.slice(-Math.max(1,Math.ceil(track.length*.20)))
  return { handshape:shape, start:mode(first.map(hand=>hand.zone)), end:mode(last.map(hand=>hand.zone)),
    movement:extractMovement(track.map(hand=>hand.xyz)),
    // Rules that expect STILL keep the wider stillness allowance.
    stillMovement:extractMovement(track.map(hand=>hand.xyz), BASE_WRIST_TRAVEL), palm:mode(inner.map(hand=>hand.palm)) }
}

export function summarizeAttempt(frames, dominant = 'right') {
  if (!frames || frames.length < 4) return null
  const opposite = dominant==='right' ? 'left' : 'right'
  const track = Object.fromEntries([dominant,opposite].map(side=>[side,frames.map(frame=>frame[side]).filter(hand=>hand?.raised)]))
  const travel = side => {
    const samples = track[side].map(hand=>hand.xyz)
    return samples.length < 4 ? 0 : Math.hypot(...[0,1].map(i=>Math.max(...samples.map(p=>p[i]))-Math.min(...samples.map(p=>p[i]))))
  }
  const main = track[dominant].length < 4 || travel(opposite) > Math.max(.11,travel(dominant)*1.55) ? opposite : dominant
  if (track[main].length < 4) return null
  const other = main===dominant ? opposite : dominant
  const second = track[other].length >= Math.max(3,track[main].length*.32) &&
    (travel(other) >= Math.max(.075,travel(main)*.25) ||
      track[other].filter(hand=>!['SIDE','NEUTRAL'].includes(hand.zone)).length >= track[other].length*.7)
  return { hands:second?'both':'one', dominant:summarizeHand(track[main]),
    ...(second && { other:summarizeHand(track[other]) }), sides:{ dominant:main, ...(second && {other}) } }
}
