import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createAttempt, extractMovement, RULE_SIGNS } from '../src/checker/signParameters.js'
import { checkAttempt, validRule } from '../src/checker/signRules.js'

const rules = RULE_SIGNS.map(id=>JSON.parse(readFileSync(new URL(`../public/signs/rules/${id}.json`,import.meta.url))))
const bySign = id => rules.find(rule=>rule.signId===id)
const fresh = y => ({right:{ handshape:'OPEN',zone:'CHEST',palm:'AWAY',xyz:[0,y,0],raised:true }})

test('drafts retain three takes and reject cross-sign reference attempts', () => {
  for (const rule of rules) {
    assert.ok(validRule(rule),rule.signId)
    assert.equal(rule.takes.length,3,rule.signId)
    let sameSign = 0
    for (const take of rule.takes) {
      sameSign += Number(checkAttempt(take,rule).pass)
      for (const other of rules.filter(other=>other!==rule))
        assert.equal(checkAttempt(take,other).pass,false,`${rule.signId} take ${take.take} → ${other.signId}`)
    }
    assert.ok(sameSign>=2,rule.signId)
  }
})

test('a close shape and zone can pass while palm orientation remains optional', () => {
  const hello = bySign('hello')
  const observation = { hands:'one',dominant:{ ...hello.dominant,handshape:'OPEN',end:'FACE',palm:'TOWARD_BODY' } }
  const assessment = checkAttempt(observation,{...hello,useTakeVariants:false})
  assert.equal(assessment.pass,true)
  assert.deepEqual(assessment.checks,{handshape:'close',location:'close',movement:'match',palm:'wrong'})
  observation.dominant.movement = 'DOWN'
  assert.equal(checkAttempt(observation,hello).pass,false)
})

test('movement uses body-relative axes and recognizes circles', () => {
  assert.equal(extractMovement(Array.from({length:10},(_,i)=>[0,-i*.05,null])),'UP')
  assert.equal(extractMovement(Array.from({length:10},(_,i)=>[i*.05,0,null])),'SIDEWAYS')
  assert.equal(extractMovement(Array.from({length:10},(_,i)=>[0,0,i*.05])),'TOWARD_CAMERA')
  assert.equal(extractMovement(Array.from({length:24},(_,i)=>[.25*Math.cos(i*2*Math.PI/23),.25*Math.sin(i*2*Math.PI/23),null])),'CIRCULAR')
})

test('still hands never start an attempt, and one moving attempt finishes only once', () => {
  const tracker = createAttempt()
  for (let t=0;t<900;t+=60) assert.equal(tracker.step(fresh(.5),t),null)
  assert.equal(tracker.live,null)
  for(let i=1;i<=5;i++) assert.equal(tracker.step(fresh(.5-i*.1),900+i*60),null)
  assert.ok(tracker.live)
  const events = Array.from({length:14},(_,i)=>tracker.step(fresh(0),1260+i*60)).filter(Boolean)
  assert.equal(events.length,1)
  assert.equal(tracker.live,null)
})
