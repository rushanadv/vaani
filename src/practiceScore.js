const clamp = value => Math.max(0, Math.min(1, value))
const distance = (a, b) => Math.hypot(...a.map((value, i) => value - b[i]))
const edges = [[0,5],[0,9],[0,17],[1,2],[2,3],[3,4],[5,6],[6,7],[7,8],[9,10],[10,11],[11,12],
  [13,14],[14,15],[15,16],[17,18],[18,19],[19,20]]

function pair(points, a, b) {
  return points[a].map((value, i) => value - points[b][i])
}
function length(vector) { return Math.hypot(...vector) }

function shape(live, reference) {
  let error = 0, count = 0
  for (const [a,b] of edges) {
    const u = pair(live,a,b), v = pair(reference,a,b)
    const size = length(u) * length(v)
    if (size < 0.00001) continue
    error += 1 - u.reduce((sum, n, i) => sum + n*v[i], 0)/size
    count++
  }
  return count ? clamp(1-error/count) : 0
}

export function scorePractice(data, time, tracks, history) {
  const sides = data.handsUsed === 'both' ? ['left','right'] : [data.handsUsed]
  const frameIndex = Math.round(time * data.fps)
  const reference = data.frames[Math.min(data.frames.length-1, frameIndex)]
  const previous = data.frames[Math.max(0, frameIndex - Math.round(data.fps * .18))]
  if (!reference || !previous) return null
  let handshape = 0, location = 0, movement = 0, moved = 0
  for (const side of sides) {
    const track = tracks[side === 'left' ? 'Left' : 'Right']
    if (!track?.detected || !reference[side] || !reference[side+'Image']) return null
    handshape += shape(track.worldLandmarks.map(p => [p.x,p.y,p.z]), reference[side])
    const wrist = track.imageLandmarks[0]
    const target = reference[side+'Image'][0]
    // Approximate a centered learner's shoulder frame. The webcam tracker
    // provides hands only, so this is a framing cue with a generous tolerance.
    location += clamp(1 - distance([wrist.x,wrist.y], [.5+target[0]*.23,.39+target[1]*.23]) * 1.65)
    const past = history[track.side]
    const pastTarget = previous[side+'Image']?.[0]
    if (past && pastTarget) {
      const actual = [wrist.x-past.x,wrist.y-past.y]
      const expected = [(target[0]-pastTarget[0])*.23,(target[1]-pastTarget[1])*.23]
      movement += clamp(1 - distance(actual, expected) * 5)
      moved += length(actual)
    }
  }
  const score = { handshape: handshape/sides.length, location: location/sides.length, movement: movement/sides.length }
  return { ...score, moved, total: score.handshape*.56 + score.location*.25 + score.movement*.19 }
}
