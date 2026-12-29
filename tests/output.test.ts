import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inflateSync } from 'node:zlib'
import pdf, { type PDFPage } from 'pdf-lib'
import { makeNet } from '../src/net.ts'
import { pageCount, toPdf, toSvg } from '../src/output.ts'
import type { Artwork } from '../src/types.ts'

const { PDFArray, PDFDocument, PDFRawStream } = pdf
const pt = 72 / 25.4
const demo = makeNet({ w: 80, h: 140, d: 60 })
const dot =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const art = Object.fromEntries(
  demo.panels.map(({ id }) => [id, { toDataURL: () => dot }]),
) as unknown as Artwork

function inspect(page: PDFPage) {
  const streams = page.node.Contents()
  assert.ok(streams instanceof PDFArray)
  const stream = streams.lookup(0, PDFRawStream)
  return inflateSync(stream.contents).toString('ascii')
}

function size(page: PDFPage, width: number, height: number) {
  assert.ok(Math.abs(page.getWidth() / pt - width) < 1e-6)
  assert.ok(Math.abs(page.getHeight() / pt - height) < 1e-6)
}

test('standalone SVG has millimetres, separate plotter layers and all original segments', () => {
  const svg = toSvg(demo, null)
  assert.ok(svg.includes('width="294mm" height="296mm" viewBox="0 0 294 296"'))
  assert.doesNotMatch(svg, /<image|<clipPath/)
  const [cut, fold] = svg.split('<g id="fold"')
  assert.match(cut, /<g id="cut"/)
  assert.doesNotMatch(cut, /stroke-dasharray/)
  assert.match(fold, /stroke-dasharray="2 1.5"/)
  const outline = cut
    .match(/<path d="M([^"]+) Z"/)?.[1]
    .split(' L')
    .map((p) => p.split(',').map(Number))
  assert.deepEqual(
    outline,
    demo.cuts.map(([a]) => a),
  )
  for (const [a, b] of demo.folds) assert.ok(fold.includes('M' + a + ' L' + b + '"'))
  assert.equal(svg.match(/<path /g)?.length, 1 + demo.folds.length)
})

test('SVG embeds one clipped PNG per panel without external image requests', () => {
  const svg = toSvg(demo, art)
  assert.equal(svg.split(dot).length - 1, demo.panels.length)
  for (const { id, points } of demo.panels) {
    assert.ok(svg.includes('<clipPath id="clip-' + id + '"><polygon points="' + points.join(' ') + '"'))
    assert.ok(svg.includes('clip-path="url(#clip-' + id + ')"'))
  }
})

test('sheet PDF remains 1:1 with a 50 mm scale, clipped artwork and no missing panels', async () => {
  const file = await PDFDocument.load(await toPdf(demo, art, 'sheet'))
  assert.equal(file.getPageCount(), 1)
  const page = file.getPage(0)
  size(page, demo.width + 22, demo.height + 38)
  const ops = inspect(page)
  assert.equal(ops.match(/\/Image-[^\s]+ Do/g)?.length, demo.panels.length)
  assert.equal(ops.match(/\bW\b/g)?.length, demo.panels.length + 1)
  assert.match(ops, /<3530206[Dd]6[Dd]/)
  const scale = [...ops.matchAll(/([\d.]+) ([\d.]+) m\s+([\d.]+) ([\d.]+) l/g)].some(
    ([, x, y, end, bottom]) => y === bottom && Math.abs((Number(end) - Number(x)) / pt - 50) < 1e-6,
  )
  assert.ok(scale)
})

test('A4 uses the orientation with fewer pages and always prints in actual millimetres', async () => {
  for (const [net, count, width, height] of [
    [makeNet({ w: 28, h: 50, d: 18 }), 1, 210, 297],
    [makeNet({ w: 80, h: 60, d: 20 }), 1, 297, 210],
    [demo, 4, 210, 297],
    [makeNet({ w: 155, h: 245, d: 110 }), 6, 210, 297],
  ] as const) {
    assert.equal(pageCount(net), count)
    const file = await PDFDocument.load(await toPdf(net, null, 'a4'))
    assert.equal(file.getPageCount(), count)
    for (const [i, page] of file.getPages().entries()) {
      size(page, width, height)
      const commands = inspect(page)
      assert.doesNotMatch(commands, /\/Image-/)
      assert.match(commands, /<3530206[Dd]6[Dd]/)
      assert.ok(commands.toLowerCase().includes(Buffer.from(i + 1 + '/' + count).toString('hex') + '>'))
      if (count > 1) assert.ok(commands.toLowerCase().includes(Buffer.from('Overlap 10 mm').toString('hex')))
    }
  }
})
