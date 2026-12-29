import type { Size } from './types.ts'
export const templates = [
  {
    title: 'Yuzu',
    sub: 'CITRUS GREEN TEA',
    brand: 'HINOKI',
    note: '12 SACHETS    /    36 G',
    paper: '#fff4d8',
    ink: '#103d33',
    accent: '#ff8a28',
  },
  {
    title: 'Orbit',
    sub: 'SINGLE ORIGIN',
    brand: 'ROAST LAB',
    note: 'WHOLE BEAN    /    120 G',
    paper: '#2b3286',
    ink: '#fff4da',
    accent: '#b3caff',
  },
  {
    title: 'Riso',
    sub: 'BATH SALTS',
    brand: 'CASA',
    note: 'SEA SALT    /    90 G',
    paper: '#f8cacf',
    ink: '#9d1c23',
    accent: '#f94829',
  },
  {
    title: 'Grove',
    sub: 'BOTANICAL SOAP',
    brand: 'FIELD',
    note: 'HANDMADE    /    80 G',
    paper: '#d1e1b5',
    ink: '#173e34',
    accent: '#70a644',
  },
]
export type Project = Size & (typeof templates)[number] & { template: number; scale: number; image?: string }
export const start: Project = { ...templates[0], w: 76, d: 43, h: 125, template: 0, scale: 100 }
export const limits = { w: [28, 155], d: [18, 110], h: [50, 245], scale: [50, 145] } as const
export const textLimits = { title: 22, brand: 34, sub: 45, note: 45 }
export function normalize(key: keyof typeof limits, x: number) {
  const [a, b] = limits[key]
  return Math.round(Math.max(a, Math.min(b, Number.isFinite(x) ? x : start[key])))
}
export function parseProject(input: string): Project | null {
  if (!input || input.length > 3000000) return null
  try {
    const x = JSON.parse(input)
    if (!x || x.version !== 1 || !Number.isInteger(x.template) || !templates[x.template]) return null
    const saved = { ...start, template: x.template }
    for (const k of Object.keys(textLimits) as (keyof typeof textLimits)[]) {
      if (typeof x[k] !== 'string' || x[k].length > textLimits[k] || /[\u0000-\u001F]/.test(x[k])) return null
      saved[k] = x[k]
    }
    for (const k of Object.keys(limits) as (keyof typeof limits)[]) {
      if (normalize(k, x[k]) !== x[k]) return null
      saved[k] = x[k]
    }
    for (const k of ['paper', 'ink', 'accent'] as const) {
      if (typeof x[k] !== 'string' || !/^#[0-9a-f]{6}$/i.test(x[k])) return null
      saved[k] = x[k]
    }
    if (x.image !== undefined) {
      if (
        typeof x.image !== 'string' ||
        !/^data:image\/(?:webp|png|jpeg);base64,[a-zA-Z0-9+/]+=*$/.test(x.image)
      )
        return null
      saved.image = x.image
    }
    return saved
  } catch {
    return null
  }
}
export const serialize = (project: Project) => JSON.stringify({ version: 1, ...project })
export function toHash(project: Project) {
  if (project.image) throw Error('Use a project file for uploaded images')
  return (
    'c1.' +
    btoa(String.fromCharCode(...new TextEncoder().encode(serialize(project))))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replaceAll('=', '')
  )
}
export function fromHash(hash: string) {
  if (!hash.startsWith('c1.') || hash.length > 2000) return null
  try {
    const x = atob(hash.slice(3).replaceAll('-', '+').replaceAll('_', '/'))
    const project = parseProject(
      new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(x, (c) => c.charCodeAt(0))),
    )
    return project?.image ? null : project
  } catch {
    return null
  }
}
