const WEIGHTS = [.5,.25,.25]
const clamp = n => Math.max(0,Math.min(1,n))
const keys = ['handshape','location','movement']

function compareFrame(a, b, mirror) {
  let shape = 0, location = 0, movement = 0
  for (let h = 0; h < b.length; h++) {
    const sample = a[h], reference = b[h]
    if (!sample) { shape += .52; location += .70; movement += .58; continue }
    let fingers = 0, orientation = 0
    for (let i=0;i<19;i++) fingers += Math.abs(sample.shape[i]-reference.shape[i])
    for (let i=19;i<25;i++) {
      const negate = mirror && (i === 20 || i === 21 || i === 22)
      orientation += Math.abs((negate ? -1 : 1)*sample.shape[i]-reference.shape[i])
    }
    shape += fingers / 19 * .74 + orientation / 12 * .26
    location += Math.hypot((mirror ? -1 : 1)*sample.location[0]-reference.location[0],sample.location[1]-reference.location[1])
    movement += Math.hypot((mirror ? -1 : 1)*sample.movement[0]-reference.movement[0],sample.movement[1]-reference.movement[1])*.48 +
      Math.abs(sample.movement[2]-reference.movement[2])*.35
  }
  return [shape/b.length, location/b.length, movement/b.length]
}

function align(a,b,mirror) {
  let previous = Array(b.length+1).fill(null)
  previous[0] = {cost:0, sums:[0,0,0], steps:0}
  for (let i=1;i<=a.length;i++) {
    const row = Array(b.length+1).fill(null)
    for (let j=Math.max(1,i-8);j<=Math.min(b.length,i+8);j++) {
      let best = null
      for (const cell of [previous[j-1],previous[j],row[j-1]]) if (cell && (!best || cell.cost < best.cost)) best=cell
      if (!best) continue
      const dif = compareFrame(a[i-1],b[j-1],mirror)
      const cost = dif[0]*1.75+dif[1]*.45+dif[2]*.40
      row[j] = {cost:best.cost+cost, sums:best.sums.map((n,k)=>n+dif[k]), steps:best.steps+1}
    }
    previous = row
  }
  const end = previous[b.length]
  const costs = end.sums.map(value=>value/end.steps)
  const scores = costs.map((value,i)=>100*Math.exp(-value*[4.1,1.27,1.85][i]))
  return { scores:Object.fromEntries(keys.map((key,i)=>[key,scores[i]])),
    overall:scores.reduce((sum,value,i)=>sum+value*WEIGHTS[i],0), cost:end.cost/end.steps, mirrored:mirror }
}

export function bestMatch(attempt, templates) {
  if (!attempt) return null
  let best
  for (const template of templates) {
    for (const mirror of [false,true]) {
      const score = align(attempt,template.frames,mirror)
      if (!best || score.overall > best.overall) best = {
        ...score, take:template.take, reference:template.frames.map(frame=>frame[0].location),
      }
    }
  }
  return best
}

export function feedbackFor(verdict) {
  if (!verdict) return 'Keep your shoulders and signing hand in view.'
  const { handshape, location, movement } = verdict.scores
  if (location <= handshape && location <= movement) return 'Start your hand at the same height as the teacher’s.'
  if (movement <= handshape) return 'Follow the teacher’s direction and pace.'
  return 'Match how the teacher bends and spreads their fingers.'
}
