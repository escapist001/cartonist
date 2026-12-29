import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, sep } from 'node:path'

// Список ресурсов появляется после Vite. В него попадёт и ленивый модуль PDF,
// даже если пользователь ещё не открывал диалог экспорта.
function installStudio({ revision, files }) {
  const root = self.registration.scope
  const prefix = 'cartonist:' + root + ':'
  const name = prefix + revision
  const urls = new Set(files.map((path) => new URL(path, root).href))
  const home = new URL('index.html', root).href
  self.addEventListener('install', (event) => {
    event.waitUntil(
      caches
        .open(name)
        .then((cache) => cache.addAll(Array.from(urls, (url) => new Request(url, { cache: 'reload' })))),
    )
  })
  self.addEventListener('activate', (event) => {
    // Все проекты на одном github.io делят пространство имён кэшей.
    event.waitUntil(
      (async () => {
        const keys = await caches.keys()
        const old = keys.filter(
          (key) => key !== name && key.startsWith(prefix) && /^[a-f0-9]{64}$/.test(key.slice(prefix.length)),
        )
        await Promise.all(old.map((key) => caches.delete(key)))
        await self.clients.claim()
      })(),
    )
  })
  self.addEventListener('fetch', (event) => {
    const request = event.request
    if (request.method !== 'GET' || request.headers.has('range')) return
    const target = new URL(request.url)
    target.hash = ''
    if (request.mode === 'navigate') target.search = ''
    const file = target.href === root ? home : target.href
    if (!urls.has(file)) return
    event.respondWith(
      caches
        .match(file, { cacheName: name })
        .catch(() => undefined)
        .then((cached) => cached || fetch(request)),
    )
  })
}
const assets = await readdir('dist/assets', { recursive: true, withFileTypes: true })
const files = [
  'index.html',
  'mark.svg',
  'yuzu.png',
  ...assets.filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name).split(sep).slice(1).join('/')),
].sort()
const hash = createHash('sha256').update(installStudio.toString()).update(JSON.stringify(files))
for (const file of files) hash.update(await readFile(join('dist', file)))
const revision = hash.digest('hex')
await writeFile(
  'dist/sw.js',
  '(' + installStudio.toString() + ')(' + JSON.stringify({ revision, files }) + ')\n',
)
