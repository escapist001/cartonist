import test from 'node:test'
import assert from 'node:assert/strict'
import { normalize, parseProject, serialize, fromHash, toHash, start } from '../src/project.ts'
test('a shared link preserves exact dimensions and bilingual typography', () => {
  const p = { ...start, title: 'Лес / São 真', w: 100 }
  assert.deepEqual(fromHash(toHash(p)), p)
  assert.deepEqual(parseProject(serialize(p)), p)
})
test('uploaded images stay in the file and cannot be shared in a fragment', () => {
  const p = { ...start, image: 'data:image/webp;base64,ZW5jb2RlZA==' }
  assert.throws(() => toHash(p))
  assert.deepEqual(parseProject(serialize(p)), p)
  assert.equal(fromHash('c1.' + Buffer.from(serialize(p)).toString('base64url')), null)
})
test('invalid input and external image references are rejected', () => {
  for (const patch of [
    { template: -1 },
    { title: 'x'.repeat(23) },
    { note: null },
    { accent: 'url()' },
    { w: 900 },
    { d: 0 },
    { image: 'https://example.org/a.png' },
    { scale: 123.9 },
    { version: 2 },
  ]) {
    assert.equal(parseProject(JSON.stringify({ ...start, version: 1, ...patch })), null)
  }
  for (const s of ['', 'c2.abc', 'c1.000(((', 'c1.' + 'a'.repeat(2001)]) assert.equal(fromHash(s), null)
})
test('dimension controls clamp and round consistently', () => {
  assert.equal(normalize('w', 0), 28)
  assert.equal(normalize('d', Infinity), start.d)
  assert.equal(normalize('h', 245.4), 245)
  assert.equal(normalize('w', 47.75), 48)
})
