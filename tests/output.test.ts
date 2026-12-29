import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inflateSync } from 'node:zlib'
import pdf, { type PDFPage } from 'pdf-lib'
import { makeNet } from '../src/net.ts'
import { pageCount, printPlan, toPdf, toSvg } from '../src/output.ts'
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

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} mm instead of ${expected} mm`)
}

test('print preview shows full paper bounds and centres the net inside printable margins', () => {
  const yuzu = makeNet({ w: 76, d: 43, h: 125 })
  assert.deepEqual(printPlan(yuzu), printPlan(yuzu, 'A4'))
  assert.deepEqual(printPlan(yuzu).tiles, [
    { x: -69, y: -24, width: 210, height: 297 },
    { x: 111, y: -24, width: 210, height: 297 },
  ])
  assert.deepEqual(printPlan(yuzu, 'A3').tiles, [{ x: -22.5, y: -85.5, width: 297, height: 420 }])
  const letter = printPlan(yuzu, 'Letter')
  assert.equal(letter.pages, 2)
  assert.equal(letter.width, 279.4)
  assert.equal(letter.height, 215.9)
  near(letter.tiles[0].x, -13.7)
  near(letter.tiles[0].y, -68.4)
  near(letter.tiles[1].y, 101.5)
})

test('Letter keeps the 1 mm safety margin at fractional millimetre boundaries', () => {
  const exact = { w: 73.95, d: 18, h: 185.4 }
  assert.equal(pageCount(makeNet(exact), 'Letter'), 1)
  assert.equal(pageCount(makeNet({ ...exact, w: 73.96 }), 'Letter'), 2)
  assert.equal(pageCount(makeNet({ ...exact, h: 185.41 }), 'Letter'), 2)
})

test('PDF pages reproduce the preview at 1:1, including overlaps, clipping and registration marks', async () => {
  const large = makeNet({ w: 155, d: 110, h: 245 })
  const yuzu = makeNet({ w: 76, d: 43, h: 125 })
  for (const [net, paper, width, height, cols, rows] of [
    [large, 'A4', 210, 297, 3, 2],
    [large, 'A3', 420, 297, 2, 2],
    [large, 'Letter', 215.9, 279.4, 3, 3],
    [yuzu, 'A3', 297, 420, 1, 1],
    [yuzu, 'Letter', 279.4, 215.9, 1, 2],
  ] as const) {
    const plan = printPlan(net, paper)
    const { tiles, w, h, top, side, bottom, overlap } = plan
    assert.deepEqual([side, top, bottom, overlap], [10, 17, 19, 10])
    assert.deepEqual([plan.cols, plan.rows, plan.pages], [cols, rows, cols * rows])
    assert.equal(pageCount(net, paper), tiles.length)
    near(w, width - 20)
    near(h, height - 36)
    const file = await PDFDocument.load(await toPdf(net, art, 'a4', paper))
    assert.equal(file.getPageCount(), cols * rows)
    for (const [n, page] of file.getPages().entries()) {
      const tile = tiles[n]
      size(page, width, height)
      assert.equal(tile.width, width)
      assert.equal(tile.height, height)
      const col = n % cols
      const row = Math.floor(n / cols)
      near(tile.x - tiles[0].x, col * (w - overlap))
      near(tile.y - tiles[0].y, row * (h - overlap))

      // Читаем команды PDF в пунктах с началом снизу. Возвращаем линии
      // в систему координат миниатюры и сравниваем с исходной развёрткой.
      const ops = inspect(page)
      const clip = ops.split('W')[0]
      const corners = [...clip.matchAll(/([\d.]+) ([\d.]+) [ml]/g)]
      near(Number(corners[0][1]) / pt, side)
      near(height - Number(corners[0][2]) / pt, top)
      near(Number(corners[2][1]) / pt, side + w)
      near(height - Number(corners[2][2]) / pt, top + h)
      const lines = [...ops.matchAll(/(-?[\d.]+) (-?[\d.]+) m\s+(-?[\d.]+) (-?[\d.]+) l\s+S/g)].map(
        ([, x, y, x2, y2]) => [
          Number(x) / pt,
          height - Number(y) / pt,
          Number(x2) / pt,
          height - Number(y2) / pt,
        ],
      )
      for (const [i, [[x, y], [x2, y2]]] of [...net.cuts, ...net.folds].entries()) {
        const [ax, ay, bx, by] = lines[i]
        near(ax + tile.x, x)
        near(ay + tile.y, y)
        near(bx + tile.x, x2)
        near(by + tile.y, y2)
      }
      const hasLine = (...coords: number[]) =>
        lines.some((line) => line.every((value, i) => Math.abs(value - coords[i]) < 1e-6))
      const cross = (x: number, y: number) => {
        assert.ok(hasLine(x - 1.6, y, x + 1.6, y))
        assert.ok(hasLine(x, y - 1.6, x, y + 1.6))
      }
      for (const y of [top - 3, top + h + 3]) {
        if (col > 0) cross(side + 5, y)
        if (col < cols - 1) cross(side + w - 5, y)
      }
      for (const x of [side - 3, side + w + 3]) {
        if (row > 0) cross(x, top + 5)
        if (row < rows - 1) cross(x, top + h - 5)
      }
      assert.ok(hasLine(side, height - 10, side + 50, height - 10))
    }
  }
})

test('custom full-size sheet ignores the tiled paper preference', async () => {
  const file = await PDFDocument.load(await toPdf(demo, null, 'sheet', 'Letter'))
  assert.equal(file.getPageCount(), 1)
  size(file.getPage(0), demo.width + 22, demo.height + 38)
})
