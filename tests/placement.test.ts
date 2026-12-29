import assert from 'node:assert/strict'
import test from 'node:test'
import { drawPlacement, printArt } from '../src/artwork.ts'
import { makeNet } from '../src/net.ts'
import {
  type Placement,
  type Project,
  fromHash,
  hasImages,
  maxImageLength,
  maxProjectBytes,
  parseProject,
  serialize,
  start,
  toHash,
} from '../src/project.ts'

const graphic: Placement = {
  src: 'data:image/png;base64,ZW5jb2RlZA==',
  fit: 'contain',
  zoom: 1,
  x: 0,
  y: 0,
  rotation: 0,
}

test('all 13 panel images and a global motif can round-trip in one version 2 file', () => {
  const project: Project = { ...start, image: graphic.src, panels: {} }
  const net = makeNet(project)
  for (const [i, panel] of net.panels.entries()) {
    project.panels![panel.id] = {
      ...graphic,
      src: 'data:image/webp;base64,' + String.fromCharCode(65 + i).repeat(256_000),
      zoom: 0.1 + i * 0.25,
      x: -100 + i,
      y: 100 - i,
      background: i % 2 ? 'paper' : 'design',
      rotation: i % 2 ? 270 : 90,
    }
  }
  const data = serialize(project)
  assert.ok(data.length > 3_000_000 && data.length < maxProjectBytes)
  assert.equal(JSON.parse(data).version, 2)
  assert.equal(Object.keys(project.panels!).length, 13)
  assert.deepEqual(parseProject(data), project)
  assert.equal(hasImages(project), true)
})

test('panel images stay out of public links, including forged fragments and removed placements', () => {
  const project = { ...start, panels: { front: graphic } }
  assert.throws(() => toHash(project))
  assert.equal(fromHash('c1.' + Buffer.from(serialize(project)).toString('base64url')), null)
  assert.equal(hasImages({ ...start, panels: {} }), false)
  assert.equal(serialize({ ...start, panels: { front: undefined } }), serialize(start))
  assert.equal(toHash({ ...start, panels: {} }), toHash(start))
})

test('invalid panel IDs, file versions and placements are rejected without losing the rest silently', () => {
  function parse(panels: unknown, version = 2) {
    return parseProject(JSON.stringify({ ...start, version, panels }))
  }
  for (const panels of [null, [], {}, { side: graphic }, { front: null }, { ['__proto__']: graphic }])
    assert.equal(parse(panels), null)
  assert.equal(parse({ front: graphic }, 1), null)
  for (const patch of [
    { zoom: 4.01 },
    { zoom: 0.09 },
    { x: -101 },
    { y: 100.1 },
    { y: false },
    { x: '10' },
    { rotation: 45 },
    { rotation: '90' },
    { fit: 'stretch' },
    { background: 'white' },
    { foo: 1 },
    { src: 'https://example.test/mark.png' },
    { src: 'data:image/svg+xml;base64,YQ==' },
    { src: 'data:image/png;base64,ABC' },
    { src: 'data:image/png;base64,AB==' + 'AB==' },
    { src: 'data:image/jpeg;base64,' + 'A'.repeat(maxImageLength) },
  ]) {
    assert.equal(parse({ right: graphic, left: { ...graphic, ...patch } }), null)
  }
  assert.ok(parse({ left: { ...graphic, fit: 'cover', zoom: 4, rotation: 180, x: 100, y: -100 } }))
})

const image = { naturalWidth: 400, naturalHeight: 200 } as HTMLImageElement
function recorder() {
  const calls: unknown[][] = []
  const ctx = new Proxy(
    { measureText: () => ({ width: 10 }) },
    {
      get: (target, key) => Reflect.get(target, key) ?? ((...args: unknown[]) => calls.push([key, ...args])),
    },
  ) as unknown as CanvasRenderingContext2D
  return { ctx, calls }
}

test('contain, cover, rotation and offsets use the exact same framing at every print density', () => {
  for (const f of [1, 7, 11.82]) {
    const { ctx, calls } = recorder()
    drawPlacement(ctx, 100 * f, 100 * f, image, { ...graphic, x: -25, y: 25, rotation: 90 })
    assert.deepEqual(calls, [
      ['save'],
      ['beginPath'],
      ['rect', 0, 0, 100 * f, 100 * f],
      ['clip'],
      ['translate', 25 * f, 75 * f],
      ['rotate', Math.PI / 2],
      ['drawImage', image, -50 * f, -25 * f, 100 * f, 50 * f],
      ['restore'],
    ])
  }
  const { ctx, calls } = recorder()
  drawPlacement(ctx, 60, 100, image, { ...graphic, fit: 'cover', zoom: 2 })
  assert.deepEqual(calls.at(-2), ['drawImage', image, -200, -100, 400, 200])
  drawPlacement(ctx, 60, 100, image, { ...graphic, fit: 'cover', rotation: 270 })
  assert.deepEqual(calls.at(-2), ['drawImage', image, -60, -30, 120, 60])
})

test('moving an image redraws only its panel, leaves other canvases intact and keeps the lid overlay upright', () => {
  const rendered = new Map<HTMLCanvasElement, unknown[][]>()
  const documentBefore = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement() {
        const { ctx, calls } = recorder()
        const node = { getContext: () => ctx } as unknown as HTMLCanvasElement
        rendered.set(node, calls)
        return node
      },
    },
  })
  try {
    const images = new Map([[graphic.src, image]])
    const net = makeNet(start)
    const project: Project = {
      ...start,
      panels: { front: graphic, top: { ...graphic, background: 'design' } },
    }
    const first = printArt(project, net, null, 7, images)
    assert.equal(
      rendered.get(first.front)!.some(([op]) => op === 'fillText'),
      false,
    )
    const lid = rendered.get(first.top)!
    assert.equal(
      lid.some(([op]) => op === 'fillText'),
      true,
    )
    assert.equal(lid.at(-2)![0], 'drawImage')
    assert.equal(lid.filter(([op]) => op === 'save').length, lid.filter(([op]) => op === 'restore').length)
    const next = { ...project, panels: { ...project.panels, front: { ...graphic, zoom: 1.5 } } }
    const moved = printArt(next, net, null, 7, images)
    assert.notEqual(moved.front, first.front)
    for (const { id } of net.panels) if (id !== 'front') assert.equal(moved[id], first[id])
    const printed = printArt(next, net, null, 11.82, images)
    assert.equal(printed.front.width, Math.ceil(start.w * 11.82))
    assert.notEqual(printed.top, first.top)
    assert.deepEqual(rendered.get(printed.front)!.slice(1), rendered.get(moved.front)!.slice(1))
    const recoloured = printArt({ ...next, paper: '#ffffff' }, net, null, 7, images)
    assert.notEqual(recoloured.front, moved.front)
    printArt(start, net, null)
    const restored = printArt({ ...next, paper: '#ffffff' }, net, null, 7, images)
    assert.notEqual(restored.front, recoloured.front)
    next.panels.front.rotation = 90
    const rotated = printArt({ ...next, paper: '#ffffff' }, net, null, 7, images)
    assert.notEqual(rotated.front, restored.front)
    assert.equal(rotated.top, restored.top)
  } finally {
    if (documentBefore) Object.defineProperty(globalThis, 'document', documentBefore)
    else Reflect.deleteProperty(globalThis, 'document')
  }
})
