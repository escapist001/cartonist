import test from 'node:test'
import assert from 'node:assert/strict'
import { fitA4 } from '../src/fit.ts'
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
