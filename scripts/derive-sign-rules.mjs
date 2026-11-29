// node scripts/derive-sign-rules.mjs <extracted-takes> [output]
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { resolveHands } from '../src/handIdentity.js'
import { createBodyFilter, createPoseFilter } from '../src/practiceTracking.js'
import { RULE_SIGNS, createAttempt, extractFrame, summarizeAttempt } from '../src/checker/signParameters.js'
import { describeRule } from '../src/checker/signRules.js'

const [, , source, output] = process.argv
if (!source) throw new Error('Supply the extracted reference folder')
const object = ([x,y,z]) => ({x,y,z})
const array = ({x,y,z}) => [x,y,z]

function extractTake(raw) {
  const filterBody = createBodyFilter(), filterWorld = createBodyFilter(1000), filterHands = createPoseFilter()
  let routed = {}
  const sequence = raw.frames.flatMap(row => {
    if (!row.body?.[4]) return []
    const detected = Object.entries(row.hands)
    routed = resolveHands({
      landmarks:detected.map(([,hand])=>hand.image.map(object)),
      worldLandmarks:detected.map(([,hand])=>hand.world.map(object)),
      handedness:detected.map(([side])=>[{categoryName:side==='left'?'Left':'Right',score:1}]),
    },routed,row.t,row.t,raw.aspect,.6)
    const hands = Object.fromEntries(Object.entries(filterHands(routed)).filter(([,hand])=>hand.detected).map(([side,hand])=>
      [side.toLowerCase(), { world:hand.worldLandmarks.map(array), image:hand.imageLandmarks.map(array) }]))
    const frame = extractFrame({ hands, body:filterBody(row.body,row.t), bodyWorld:filterWorld(row.bodyWorld,row.t) },raw.aspect)
    return frame ? [{ t:row.t,frame }] : []
  })
  return sequence
}

export function takeSummary(rows) {
  const attempt = createAttempt()
  const chunks = rows.flatMap(({t,frame}) => {
    const finished = attempt.step(frame,t)
    return finished ? [finished] : []
  })
  const final = attempt.finish()
  if (final) chunks.push(final)
  const ranked = chunks.map(frames=>({frames,data:summarizeAttempt(frames)})).filter(chunk=>chunk.data)
    .sort((a,b) => b.frames.length-a.frames.length)
  return ranked[0]?.data ?? summarizeAttempt(rows.map(({frame})=>frame))
}

const common = items => [...items].sort((a,b)=>items.filter(x=>x===b).length-items.filter(x=>x===a).length)[0]

for (const signId of RULE_SIGNS) {
  const takes = await Promise.all([1,2,3].map(async take=>{
    const raw = JSON.parse(await readFile(resolve(source,`${signId}-${take}.json`),'utf8'))
    const {sides, ...parameters} = takeSummary(extractTake(raw)) ?? {}
    if (!parameters.dominant) throw new Error(`Insufficient landmarks in ${signId} take ${take}`)
    return {take,...parameters}
  }))
  const hands = common(takes.map(take=>take.hands))
  const commonHand = key => Object.fromEntries(Object.keys(takes.find(take=>take[key])[key]).map(field=>
    [field,common(takes.flatMap(take=>take[key]?[take[key][field]]:[]))]))
  const rule = { signId, status:'draft', useTakeVariants:true, hands, dominant:commonHand('dominant'),
    ...(hands==='both'&&{other:commonHand('other')}), takes }
  rule.summary = describeRule(rule)
  if (output) {
    await mkdir(output,{recursive:true})
    await writeFile(resolve(output,`${signId}.json`),JSON.stringify(rule,null,2)+'\n')
  }
  console.log(signId, rule.summary)
  for (const take of takes) console.log('  ',take.take,describeRule(take))
}
