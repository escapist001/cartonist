import { hasImages, parseProject, serialize, type Project } from './project.ts'

const key = 'cartonist.draft.1'
const fallbackLimit = 2 * 1024 * 1024
type Draft = { at: number; project: Project | null }

// Вкладка может получить доступ к хранилищам по очереди. Сравнение времени
// не даёт старой копии вытеснить изменения, сделанные при отключённой базе.
let latest = 0
let queue = Promise.resolve()
function ordered<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work)
  queue = result.then(
    () => {},
    () => {},
  )
  return result
}

function database(entry?: Draft): Promise<Draft | undefined> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('cartonist', 1)
    let blocked = false
    request.onupgradeneeded = () => request.result.createObjectStore('drafts')
    request.onerror = () => reject(request.error)
    request.onblocked = () => {
      blocked = true
      reject(new Error('Cartonist database blocked'))
    }
    request.onsuccess = () => {
      const db = request.result
      try {
        if (blocked) return
        const tx = db.transaction('drafts', entry ? 'readwrite' : 'readonly')
        const store = tx.objectStore('drafts')
        const read = entry ? null : store.get(key)
        // put может пройти успешно, даже если на этапе фиксации кончилась квота.
        tx.oncomplete = () => resolve(read?.result)
        tx.onabort = () => reject(tx.error ?? new Error('Cartonist transaction aborted'))
        if (entry) store.put(entry, key)
      } catch (error) {
        reject(error)
      } finally {
        db.close()
      }
    }
  })
}

function localDraft(): Draft | undefined {
  const raw = localStorage.getItem(key)
  if (!raw) return
  try {
    const data = JSON.parse(raw)
    const at = Number.isSafeInteger(data?.savedAt) ? data.savedAt : 0
    if (at && data.cleared === true) return { at, project: null }
    const project = parseProject(raw)
    if (project) return { at, project }
  } catch {
    // Повреждённая копия из старой версии не должна мешать открытию базы.
  }
}

export function loadDraft(): Promise<Project | null> {
  return ordered(async () => {
    const [db, local] = await Promise.allSettled([database(), Promise.resolve().then(localDraft)])
    if (db.status === 'rejected' && local.status === 'rejected') throw db.reason
    const record = db.status === 'fulfilled' ? db.value : undefined
    const backup = local.status === 'fulfilled' ? local.value : undefined
    if (record && Number.isSafeInteger(record.at) && (!backup || record.at >= backup.at)) {
      latest = Math.max(latest, record.at)
      if (record.project === null) return null
      const project = record.project && parseProject(serialize(record.project))
      if (project) return project
    }
    if (!backup) return null
    latest = Math.max(latest, backup.at)
    return backup.project
  })
}

function writeLocal({ project, at }: Draft) {
  // Метка очистки нужна, если вторая копия временно недоступна.
  const copy = project && { ...project, savedAt: at }
  const raw = copy ? serialize(copy) : JSON.stringify({ savedAt: at, cleared: true })
  if (raw.length > fallbackLimit) throw new Error('Draft requires IndexedDB')
  localStorage.setItem(key, raw)
}

function persist(project: Project | null): Promise<void> {
  return ordered(async () => {
    const at = Math.max(Date.now(), latest + 1)
    latest = at
    const entry = { at, project }
    // При закрытии вкладки браузер может не успеть открыть базу.
    // Лёгкие макеты сразу дублируем под ключом прежней версии.
    const light = project && !hasImages(project)
    let mirrored = false
    if (light) {
      try {
        writeLocal(entry)
        mirrored = true
      } catch {
        // Если локальное хранилище закрыто, остаётся IndexedDB.
      }
    }
    // Снимок хранится как объект. Не собираем огромную строку JSON при каждом
    // сдвиге картинки, пока основное хранилище доступно.
    try {
      await database(entry)
    } catch {
      if (!mirrored) writeLocal(entry)
      return
    }
    if (!light) {
      try {
        localStorage.removeItem(key)
      } catch {
        // Черновик в базе свежее недоступной копии.
      }
    }
  })
}

export function saveDraft(project: Project) {
  return persist(project)
}

export function clearDraft() {
  return persist(null)
}
