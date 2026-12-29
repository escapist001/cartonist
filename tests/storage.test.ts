import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { start, serialize } from '../src/project.ts'
import { clearDraft, loadDraft, saveDraft } from '../src/storage.ts'

const key = 'cartonist.draft.1'

function withoutDatabase(t: TestContext) {
  const items = new Map<string, string>()
  const storage = {
    getItem: (name: string) => items.get(name) ?? null,
    setItem: (name: string, value: string) => items.set(name, value),
    removeItem: (name: string) => items.delete(name),
  }
  for (const [name, value] of Object.entries({ indexedDB: undefined, localStorage: storage })) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => {
      if (saved) Object.defineProperty(globalThis, name, saved)
      else Reflect.deleteProperty(globalThis, name)
    })
  }
  return items
}

test('opens the original draft and ignores damaged local data', async (t) => {
  const items = withoutDatabase(t)
  items.set(key, serialize(start))
  assert.deepEqual(await loadDraft(), start)
  items.set(key, '{')
  assert.equal(await loadDraft(), null)
})

test('queued saves, reads and clear stay in order when IndexedDB is disabled', async (t) => {
  const items = withoutDatabase(t)
  const newer = { ...start, title: '檸檬' }
  const [, , opened, , cleared] = await Promise.all([
    saveDraft(start),
    saveDraft(newer),
    loadDraft(),
    clearDraft(),
    loadDraft(),
  ])
  assert.deepEqual(opened, newer)
  assert.equal(cleared, null)
  assert.ok(!items.get(key)?.includes('檸檬'))
})

test('a failed large save preserves the last good draft and releases the queue', async (t) => {
  withoutDatabase(t)
  await saveDraft(start)
  await assert.rejects(saveDraft({ ...start, image: 'data:image/png;base64,' + 'A'.repeat(2 ** 21) }))
  assert.deepEqual(await loadDraft(), start)
  await saveDraft({ ...start, title: 'Recovery' })
  assert.equal((await loadDraft())?.title, 'Recovery')
})

test('reports unavailable storage instead of silently marking the project saved', async (t) => {
  withoutDatabase(t)
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('Storage disabled')
    },
  })
  await assert.rejects(saveDraft(start), /Storage disabled/)
  await assert.rejects(loadDraft())
  await assert.rejects(clearDraft())
})
