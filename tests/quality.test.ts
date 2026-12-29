import test from 'node:test'
import assert from 'node:assert/strict'
import { assessImage } from '../src/quality.ts'
import { makeNet } from '../src/net.ts'
import type { Placement } from '../src/project.ts'

const panel = { w: 50.8, h: 25.4 }
const image = { naturalWidth: 600, naturalHeight: 300 }
const base: Placement = { src: '', fit: 'cover', zoom: 1, rotation: 0, x: 0, y: 0 }

test('a 2 × 1 inch print needs 600 × 300 pixels at 300 ppi', () => {
  assert.deepEqual(assessImage(panel, image, base), {
    ppi: 300,
    width: 600,
    height: 300,
    outside: false,
    exceedsLimit: false,
    zoom: 100,
  })
  const enlarged = assessImage(panel, image, { ...base, zoom: 2 })
  assert.equal(enlarged.ppi, 150)
  assert.equal(enlarged.width, 1200)
  assert.equal(enlarged.height, 600)
  assert.equal(enlarged.zoom, 100)
  assert.equal(assessImage(panel, image, { ...base, zoom: 4 }).exceedsLimit, true)
})

test('quarter turns swap the fitting axes, replacement sizes use source orientation', () => {
  for (const rotation of [90, 270] as const) {
    const filled = assessImage(panel, image, { ...base, rotation })
    assert.deepEqual([filled.ppi, filled.width, filled.height], [150, 1200, 600])
    const contained = assessImage(panel, image, { ...base, rotation, fit: 'contain' })
    assert.deepEqual([contained.ppi, contained.width, contained.height], [300, 300, 150])
  }
})

test('panning does not increase resolution and moving off the panel is detected', () => {
  const partial = assessImage(panel, image, { ...base, x: 50, zoom: 2 })
  assert.equal(partial.ppi, 150)
  assert.equal(partial.outside, false)
  assert.equal(assessImage(panel, image, { ...base, y: -100 }).outside, true)
})

test('a picture in a trimmed corner is off the flap even inside its rectangular bounds', () => {
  const panels = makeNet({ w: 76, h: 125, d: 43 }).panels
  for (const face of panels) assert.equal(assessImage(face, image, base).outside, false, face.id)
  const flap = panels.find((p) => p.id === 'topLeft')!
  const small = { ...base, fit: 'contain' as const, zoom: 0.1, x: -50, y: -50 }
  assert.equal(assessImage(flap, image, small).outside, true)
  assert.equal(assessImage(flap, image, { ...small, x: 0 }).outside, false)
})
