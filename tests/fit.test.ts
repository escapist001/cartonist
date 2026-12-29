import test from 'node:test'
import assert from 'node:assert/strict'
import { fitA4, fitPaper } from '../src/fit.ts'
import { makeNet } from '../src/net.ts'
import { pageCount } from '../src/output.ts'

test('single-sheet fit respects the exact imposition margins', () => {
  for (const box of [
    { w: 76, d: 43, h: 125 },
    { w: 155, d: 110, h: 245 },
    { w: 64, d: 29, h: 90 },
  ]) {
    const fit = fitA4(box)!
    assert.ok(fit)
    assert.equal(pageCount(makeNet(fit)), 1)
    assert.deepEqual(fitA4(fit), fit)
    assert.ok(Math.abs(fit.w - (box.w * fit.h) / box.h) < 1.5)
  }
})
test('no fit when preserving proportions would exceed manufacturing input limits', () => {
  assert.equal(fitA4({ w: 28, d: 110, h: 245 }), null)
})

test('fit respects the selected paper and leaves a box that already fits unchanged', () => {
  const yuzu = { w: 76, d: 43, h: 125 }
  assert.deepEqual(fitPaper(yuzu), fitA4(yuzu))
  assert.deepEqual(fitPaper(yuzu, 'A3'), yuzu)
  assert.notDeepEqual(fitPaper(yuzu, 'Letter'), fitA4(yuzu))
  for (const paper of ['A4', 'A3', 'Letter'] as const) {
    const result = fitPaper({ w: 155, d: 110, h: 245 }, paper)
    assert.ok(result)
    assert.equal(pageCount(makeNet(result), paper), 1)
    assert.deepEqual(fitPaper(result, paper), result)
    assert.equal(fitPaper({ w: 28, d: 110, h: 245 }, paper), null)
  }
})
