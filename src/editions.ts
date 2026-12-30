import type { Project } from './project.ts'
import type { Net } from './types.ts'

export const textLimits = { title: 22, brand: 34, sub: 45, note: 45 }
export const maxEditions = 12
export const maxCopies = 25
export const maxSheets = 72
export const csvBytes = 64 * 1024
export const printDensity = 11.82
export const colors = ['paper', 'ink', 'accent'] as const
const keys = ['title', 'sub', 'brand', 'note', ...colors, 'copies'] as const
type Column = (typeof keys)[number]
export type Edition = Record<Exclude<Column, 'copies'>, string> & { copies: number }

export function labels({ title, sub, brand, note, paper, ink, accent }: Project): Edition {
  return { title, sub, brand, note, paper, ink, accent, copies: 1 }
}
export function withLabels(p: Project, edition: Edition): Project {
  const { copies: _, ...fields } = edition
  return { ...p, ...fields }
}
// Правки в основном редакторе меняют выбранную этикетку, но не соседние варианты.
export function updateEdition(p: Project): Project {
  if (!p.editions) return p
  const index = p.activeEdition ?? 0,
    current = p.editions[index]
  const next = { ...labels(p), copies: current.copies }
  if (keys.every((k) => current[k] === next[k])) return p
  return { ...p, editions: p.editions.map((row, i) => (i === index ? next : row)) }
}

export function sample(p: Project): Edition[] {
  const first = labels(p)
  const yuzu = p.title === 'Yuzu' && p.template === 0 && !p.image
  const alt = (name: string, suffix: string) =>
    yuzu ? name : first.title.slice(0, textLimits.title - 3).replace(/[\ud800-\udbff]$/, '') + ' ' + suffix
  return [
    first,
    {
      ...first,
      title: alt('Yuzu Mint', '02'),
      sub: yuzu ? 'CITRUS MINT TEA' : first.sub,
      paper: '#164d43',
      ink: '#ffedaf',
      accent: '#fab362',
    },
    {
      ...first,
      title: alt('Yuzu Noir', '03'),
      sub: yuzu ? 'CITRUS BLACK TEA' : first.sub,
      paper: '#f5b5b1',
      ink: '#691925',
      accent: '#ee5228',
    },
  ]
}
function valid(key: Column, value: unknown) {
  if (key === 'copies')
    return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= maxCopies
  if (typeof value !== 'string') return false
  return Object.hasOwn(textLimits, key)
    ? value.length <= textLimits[key as keyof typeof textLimits] && !/[\u0000-\u001f]/.test(value)
    : /^#[\da-f]{6}$/i.test(value)
}
export function validEditions(payload: unknown): payload is Edition[] {
  return (
    Array.isArray(payload) &&
    !!payload.length &&
    payload.length <= maxEditions &&
    payload.every(
      (row) =>
        !!row &&
        typeof row === 'object' &&
        !Array.isArray(row) &&
        Object.keys(row).length === keys.length &&
        keys.every((k) => valid(k, row[k])),
    )
  )
}

export function printBudget(net: Net) {
  // Копии используют те же изображения. Лимит нужен для разных комплектов
  // 300 ppi, чтобы на больших коробках в памяти не росли десятки растров.
  const pixels = net.panels.reduce(
    (s, p) => s + Math.ceil(p.w * printDensity) * Math.ceil(p.h * printDensity),
    0,
  )
  return Math.min(maxEditions, Math.floor(88_000_000 / pixels))
}

// Экранируем текст, похожий на формулу, перед открытием в электронных таблицах.
// Апостроф в начале самой надписи тоже сохраняем при повторном импорте.
const protectedCell = /^\s*[=+\-@'＝＋－＠]/
function encode(value: string | number) {
  const raw = String(value)
  const text = protectedCell.test(raw) ? "'" + raw : raw
  return '"' + text.replaceAll('"', '""') + '"'
}
export function toCsv(rows: Edition[]) {
  return (
    '\ufeff' +
    keys.join(',') +
    '\r\n' +
    rows.map((row) => keys.map((k) => encode(row[k])).join(',')).join('\r\n') +
    '\r\n'
  )
}
type T = (en: string, ru: string) => string
export function parseCsv(input: string, p: Project, t: T = (en) => en): Edition[] {
  if (input.length > csvBytes) throw Error(t('Choose a CSV up to 64 KB.', 'Выбери CSV до 64 КБ.'))
  const source = input.replace(/^\ufeff/, '')
  const header = source.split(/\r\n|\r|\n/).find((line) => line.trim()) ?? ''
  const sep = header.includes(';') ? ';' : header.includes('\t') ? '\t' : ','
  const result: Edition[] = []
  let cols: Column[] | undefined
  const error = (row: number, message: string) => new Error(t('Row ', 'Строка ') + row + ' · ' + message)
  for (const [i, line] of source.split(/\r\n|\r|\n/).entries()) {
    if (!line.trim()) continue
    const n = i + 1
    const fields: string[] = []
    // Надписи на коробке однострочные. Запятые, двойные кавычки и пробелы
    // внутри поля в кавычках — часть надписи, а не разделители.
    for (let j = 0; j <= line.length; j++) {
      const start = j
      if (line[j] === '"') {
        j++
        let value = ''
        while (j < line.length) {
          if (line[j] === '"') {
            if (line[j + 1] !== '"') break
            j++
          }
          value += line[j++]
        }
        if (j === line.length || (++j < line.length && line[j] !== sep))
          throw error(n, t('Check the quotes.', 'Проверь кавычки.'))
        fields.push(value)
      } else {
        while (j < line.length && line[j] !== sep) j++
        const value = line.slice(start, j).trim()
        if (value.includes('"')) throw error(n, t('Check the quotes.', 'Проверь кавычки.'))
        fields.push(value)
      }
      if (fields.length > keys.length) throw error(n, t('Too many columns.', 'Слишком много столбцов.'))
    }
    if (!cols) {
      const names = fields.map((k) => k.trim().toLowerCase())
      if (
        !names.includes('title') ||
        new Set(names).size !== names.length ||
        names.some((k) => !keys.includes(k as Column))
      )
        throw error(
          n,
          t(
            'Check column names against the template. Include title.',
            'Проверь заголовки по образцу. Нужен столбец title.',
          ),
        )
      cols = names as Column[]
      continue
    }
    if (fields.length !== cols.length)
      throw error(n, t('Column count differs from the header.', 'Число столбцов отличается от заголовка.'))
    const row = labels(p)
    for (const [col, k] of cols.entries()) {
      const raw = fields[col]
      if (k === 'copies') {
        row.copies = /^[0-9]+$/.test(raw) ? Number(raw) : 0
      } else row[k] = raw.startsWith("'") && protectedCell.test(raw.slice(1)) ? raw.slice(1) : raw
      if (!valid(k, row[k])) {
        const limit = textLimits[k as keyof typeof textLimits]
        const expected =
          k === 'copies'
            ? '1–' + maxCopies
            : limit
              ? t('max. length ', 'максимальная длина ') + limit
              : '#RRGGBB'
        throw error(n, k + ' · ' + expected)
      }
    }
    result.push(row)
    if (result.length > maxEditions)
      throw error(n, t('Up to 12 designs per series.', 'В тираже максимум 12 вариантов.'))
  }
  if (!result.length)
    throw Error(t('Add a design below the CSV header.', 'Добавь вариант под заголовками CSV.'))
  return result
}
