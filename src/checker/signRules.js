import { LENIENCY, MOVEMENTS, PALMS, PARAMETERS, RULE_SIGNS, SHAPES, ZONES } from './signParameters.js'

export const RULE_FIELDS = { handshape:SHAPES,start:ZONES,end:ZONES,movement:MOVEMENTS,palm:PALMS }
const adjacent = [['HEAD','FACE'], ['FACE','CHIN'], ['CHIN','CHEST'], ['CHEST','STOMACH'],
  ['CHEST','NEUTRAL'], ['SIDE','NEUTRAL']]
const similar = [['OPEN','FLAT_CLOSED'], ['OPEN','CLAW'], ['FIST','THUMB_UP'], ['POINT','V'],
  ...(LENIENCY > 0 ? [['FLAT_CLOSED','CLAW'], ['FIST','CLAW']] : [])]
const quality = (actual,target,groups=[]) => !actual ? 'wrong' : actual===target ? 'match'
  : groups.some(group=>group.includes(actual)&&group.includes(target)) ? 'close' : 'wrong'
const weakest = values => values.includes('wrong') ? 'wrong' : values.includes('close') ? 'close' : 'match'
export const readable = value => value?.replaceAll('_',' ').toLowerCase() ?? '—'

export function describeRule(rule) {
  const hand = ({handshape,start,end,movement,palm}) =>
    `${readable(handshape)}, ${readable(start)} to ${readable(end)}, ${readable(movement)}, palm ${readable(palm)}`
  return rule.hands==='both' ? `Two hands. Dominant: ${hand(rule.dominant)}. Other: ${hand(rule.other)}.`
    : `One hand. ${hand(rule.dominant)}.`
}

export function validRule(rule) {
  const validHand = hand => Object.entries(RULE_FIELDS).every(([key,values])=>values.includes(hand?.[key]))
  const validPattern = pattern => ['one','both'].includes(pattern?.hands) &&
    validHand(pattern.dominant) && (pattern.hands==='one' || validHand(pattern.other))
  return rule && typeof rule.useTakeVariants === 'boolean' && RULE_SIGNS.includes(rule.signId) &&
    validPattern(rule) && (rule.takes === undefined || Array.isArray(rule.takes) && rule.takes.every(validPattern))
}

export async function loadRule(id, signal) {
  const response = await fetch(`${import.meta.env.BASE_URL}signs/rules/${id}.json`,{signal,cache:'no-store'})
  if (!response.ok) throw new Error(`Rule for ${id} returned ${response.status}.`)
  const rule = await response.json()
  if (rule.signId!==id || !validRule(rule)) throw new Error(`Invalid rule for ${id}.`)
  return rule
}

const shapeTips = {
  OPEN:'Open your hand fully.', FLAT_CLOSED:'Straighten your fingers and bring them together.',
  FIST:'Curl your fingers into a fist.', POINT:'Extend just your index finger.',
  V:'Extend your index and middle fingers.', THUMB_UP:'Extend your thumb and curl your fingers.',
  CLAW:'Bend all four fingers slightly.', OK:'Bring your thumb and index finger together.',
  OTHER:'Copy the teacher’s finger shape.',
}
const zoneTips = { HEAD:'above your face', FACE:'near your face', CHIN:'near your chin', CHEST:'near your chest',
  STOMACH:'near your stomach', NEUTRAL:'in front of your body', SIDE:'beside your body' }
const motionTips = {
  UP:'Move your hands upward.', DOWN:'Move your hands downward.', TOWARD_CAMERA:'Move your hands toward the camera.',
  SIDEWAYS:'Move your hands sideways.', CIRCULAR:'Move your hands in a circle.',
  REPEATED_TAP:'Repeat the movement like the teacher.', STILL:'Keep your wrist still during the sign.',
}

function compareHand(hand,target) {
  const start = quality(hand?.start,target.start,adjacent)
  const end = quality(hand?.end,target.end,adjacent)
  return {
    handshape:quality(hand?.handshape,target.handshape,similar),
    location:weakest([start,end]),
    movement:quality(target.movement==='STILL' && hand?.stillMovement==='STILL' ? 'STILL' : hand?.movement,target.movement),
    palm:quality(hand?.palm,target.palm, [['UP','SIDEWAYS'],['DOWN','SIDEWAYS']]),
    start,end,
  }
}

function compareParameters(attempt, rule) {
  if (!rule) return null
  const roles = rule.hands==='both' ? ['dominant','other'] : ['dominant']
  const results = roles.map(role=>({ role,target:rule[role], checks:compareHand(attempt?.[role],rule[role]) }))
  const checks = Object.fromEntries(Object.keys(PARAMETERS).map(key=>[key,weakest(results.map(result=>result.checks[key]))]))
  if (attempt?.hands!==rule.hands) checks.handshape = 'wrong'
  return { checks, results, target:rule, swapped:false }
}

const required = ['handshape','location','movement']

function rank(result) {
  return required.reduce((sum,key)=>sum+(result.checks[key]==='wrong' ? 0 : result.checks[key]==='match' ? 4 : 3),0) +
    (required.every(key=>result.checks[key]!=='wrong') ? 10 : 0)
}

function matchRoles(attempt,rule) {
  let best = compareParameters(attempt,rule)
  // Each take is a complete pattern. Never mix a shape from one take with
  // movement or location from another. Ignore takes with a different hand count.
  const compatibleHand = (hand, target) => quality(hand?.handshape,target.handshape,similar)!=='wrong'
  const patterns = rule.useTakeVariants ? (rule.takes ?? []).filter(take=>take.hands===rule.hands &&
    compatibleHand(take.dominant,rule.dominant) &&
    (rule.hands==='one' || compatibleHand(take.other,rule.other))) : []
  for (const pattern of [rule,...patterns]) {
    const normal = compareParameters(attempt,pattern)
    if (rank(normal)>rank(best)) best=normal
    if (pattern.hands==='both' && attempt?.hands==='both') {
      const swapped = compareParameters({ ...attempt,dominant:attempt.other,other:attempt.dominant },pattern)
      if (rank(swapped)>rank(best)) best={ ...swapped,swapped:true }
    }
  }
  return best
}

export function liveChecks(attempt,rule) {
  return matchRoles(attempt,rule)
}

export function checkAttempt(attempt,rule) {
  const { checks,results,target,swapped } = matchRoles(attempt,rule)
  const failed = required.find(key=>checks[key]==='wrong')
  const first = results.find(result=>result.checks[failed]==='wrong') ?? results[0]
  const tip = !attempt ? 'Keep your shoulders and signing hand in view.'
    : attempt.hands!==rule.hands ? (rule.hands==='both' ? 'Use both hands.' : 'Use one signing hand.')
    : failed==='handshape' ? shapeTips[first.target.handshape]
    : failed==='location' ? (first.checks.start==='wrong' ? `Start ${zoneTips[first.target.start]}.` : `Finish ${zoneTips[first.target.end]}.`)
    : failed==='movement' ? motionTips[first.target.movement] : null
  return { pass:!failed, checks, tip, target, swapped }
}
