import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { compactTemplate, DEMO_SIGNS, scoreWindow } from '../src/checker/levelOne.js'

const library = Object.fromEntries(DEMO_SIGNS.map(id => [
  id, JSON.parse(readFileSync(new URL(`../public/signs/checker/${id}.json`, import.meta.url))).takes
    .map(take => compactTemplate(take.frames)),
]))
const asRows = frames => frames.map(([primary, secondary]) => ({
  right: primary, ...(secondary && { left: secondary }),
}))

test('each demonstration matches its own sign', () => {
  for (const sign of DEMO_SIGNS) {
    const result = scoreWindow(asRows(library[sign][0]), 'right', library, sign)
    assert.equal(result.pass, true, sign)
  }
})

test('Good cannot verify as Bad even with a score above the basic threshold', () => {
  for (const take of library.good) {
    const result = scoreWindow(asRows(take), 'right', library, 'bad')
    assert.equal(result.pass, false)
    assert.ok(result.scores.good.score > result.scores.bad.score)
  }
})

test('a still hand can display a score but cannot verify, including small landmark noise', () => {
  for (const sign of DEMO_SIGNS) {
    const hand = library[sign][0][16][0]
    const rows = Array.from({ length: 37 }, (_, i) => ({
      right: {
        shape: hand.shape.map((value,j) => value + .006*Math.sin(i+j)),
        location: [hand.location[0]+.012*Math.sin(i),hand.location[1]+.004*Math.cos(i)],
      },
    }))
    const result = scoreWindow(rows, 'right', library, sign)
    assert.ok(Number.isFinite(result.match.score), sign)
    assert.equal(result.pass,false, sign)
  }
})
