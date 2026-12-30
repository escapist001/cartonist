import { test } from 'node:test'
import assert from 'node:assert/strict'
import pdf from 'pdf-lib'
import {
  labels,
  sample,
  parseCsv,
  toCsv,
  validEditions,
  withLabels,
  updateEdition,
  printBudget,
  maxSheets,
} from '../src/editions.ts'
import { start, fromHash, toHash, serialize, parseProject } from '../src/project.ts'
import { makeNet } from '../src/net.ts'
import { editionsPdf, pageCount } from '../src/output.ts'
import type { Artwork } from '../src/types.ts'
const base = labels(start)
test('CSV round trip keeps Cyrillic, spaces, quotes, formulas and commas intact', () => {
  const rows = sample(start)
  rows[0] = {
    ...rows[0],
    title: 'Привет, "朋友"',
    brand: "'=Not a formula",
    note: ' +123',
    sub: '  7  ',
    copies: 4,
  }
  rows[1].title = '=1+1'
  const text = toCsv(rows)
  assert.ok(text.includes('"\'=1+1"'))
  assert.deepEqual(parseCsv(text, start), rows)
  assert.deepEqual(parseCsv('copies;title;paper\r\n3;Чай;#abcdef', start), [
    { ...base, copies: 3, title: 'Чай', paper: '#abcdef' },
  ])
  assert.deepEqual(parseCsv('TITLE\tsub\nPomelo\t', start), [{ ...base, title: 'Pomelo', sub: '' }])
})
test('CSV rejects malformed or oversized files instead of silently dropping a row', () => {
  for (const csv of [
    '',
    'title',
    'title,title\nA,B',
    'title,madeup\nX,X',
    'copy\nX',
    'title,sub\nX',
    'title\n"lost',
    'title\n"bad"x',
    'title\nun"quoted',
    'title,ink\nTea,red',
    'title\n' + 'a'.repeat(23),
    'title\n' + 'X\n'.repeat(13),
    'title\n' + 'a'.repeat(65537),
    'title\nbad\0',
    ...['', '-1', '1.2', '26', '3e1', '0', 'Infinity'].map((q) => 'title,copies\nTea,' + q),
  ])
    assert.throws(() => parseCsv(csv, start), csv.slice(0, 40))
  assert.throws(() => parseCsv('title,copies\nA,1\nB,0', start), /Row 3.*copies/)
})
test('all editions and their counts stay in drafts but only the active one appears in a share link', () => {
  const rows = sample(start)
  rows[1].copies = 7
  const active = withLabels(start, rows[1])
  const project = { ...active, editions: rows, activeEdition: 1 }
  assert.deepEqual(parseProject(serialize(project)), project)
  assert.deepEqual(fromHash(toHash(project)), active)
  assert.equal(fromHash('c1.' + Buffer.from(serialize(project)).toString('base64url')), null)
  const edited = updateEdition({ ...project, title: 'Mint' })
  assert.equal(edited.editions?.[1].title, 'Mint')
  assert.equal(edited.editions?.[1].copies, 7)
  assert.deepEqual(edited.editions?.[0], rows[0])
  assert.equal(project.editions[1].title, 'Yuzu Mint')
  const fixture = { ...project, version: 1 }
  for (const patch of [
    { editions: [null] },
    { editions: [{ ...base, image: 'abc' }] },
    { editions: [{ ...base, copies: -1 }] },
    { activeEdition: 3 },
    { activeEdition: 1.5 },
    { editions: undefined },
  ]) {
    assert.equal(parseProject(JSON.stringify({ ...fixture, ...patch })), null)
  }
  assert.equal(validEditions([base]), true)
})
test('print budget binds to actual pixels, limit for copies uses physical tiles', async () => {
  const net = makeNet(start)
  const big = makeNet({ w: 155, h: 245, d: 110 })
  assert.equal(printBudget(net), 12)
  assert.equal(printBudget(big), 3)
  const atlas = { copies: 1, artwork: () => null }
  const opts = { signal: new AbortController().signal, report: () => {} }
  await assert.rejects(editionsPdf(big, 'A4', Array(4).fill(atlas), opts), RangeError)
  await assert.rejects(editionsPdf(net, 'A4', [], opts), RangeError)
  const copies = Math.floor(maxSheets / pageCount(big, 'A4')) + 1
  await assert.rejects(editionsPdf(big, 'A4', [{ ...atlas, copies }], opts), RangeError)
  await assert.rejects(editionsPdf(net, 'A3', [{ ...atlas, copies: 0 }], opts), RangeError)
})
test('one embedded set per design, numeric labels and a full set of actual-size pages per copy', async () => {
  const net = makeNet(start)
  const dot =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  let rendered = 0
  const artwork = () => {
    rendered++
    return Object.fromEntries(
      net.panels.map(({ id }) => [id, { toDataURL: () => dot }]),
    ) as unknown as Artwork
  }
  const progress: number[] = []
  const data = await editionsPdf(
    net,
    'A4',
    [
      { copies: 2, artwork },
      { copies: 1, artwork },
    ],
    { signal: new AbortController().signal, report: (n) => progress.push(n) },
  )
  const doc = await pdf.PDFDocument.load(data)
  assert.equal(rendered, 2)
  assert.equal(doc.getPageCount(), 6)
  assert.deepEqual(progress, [1, 2])
  for (const page of doc.getPages()) {
    assert.ok(Math.abs((page.getWidth() * 25.4) / 72 - 210) < 1e-6)
    assert.ok(Math.abs((page.getHeight() * 25.4) / 72 - 297) < 1e-6)
  }
})
test('cancel stops the print queue before the next design renders', async () => {
  const task = new AbortController()
  let draws = 0
  const item = {
    copies: 1,
    artwork: () => {
      draws++
      return null
    },
  }
  await assert.rejects(
    editionsPdf(makeNet(start), 'A3', [item, item], { signal: task.signal, report: () => task.abort() }),
    { name: 'AbortError' },
  )
  assert.equal(draws, 1)
})
