import { makeNet } from './net.ts'
import { textLimits, validEditions, type Edition } from './editions.ts'
export { textLimits } from './editions.ts'
import type { Face, Size } from './types.ts'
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
export type Placement = {
  src: string
  fit: 'cover' | 'contain'
  zoom: number
  x: number
  y: number
  rotation: 0 | 90 | 180 | 270
  background?: 'paper' | 'design'
}
export type Project = Size &
  (typeof templates)[number] & {
    template: number
    editions?: Edition[]
    activeEdition?: number
    scale: number
    image?: string
    panels?: Partial<Record<Face, Placement>>
  }
export const start: Project = { ...templates[0], w: 76, d: 43, h: 125, template: 0, scale: 100 }
// Тринадцать отдельных изображений и общий мотив должны помещаться в один переносимый файл.
export const maxImageLength = 2_900_000
export const maxProjectBytes = 42_000_000
const faces = new Set<string>(makeNet(start).panels.map(({ id }) => id))
export const limits = { w: [28, 155], d: [18, 110], h: [50, 245], scale: [50, 145] } as const
export function normalize(key: keyof typeof limits, x: number) {
  const [a, b] = limits[key]
  return Math.round(Math.max(a, Math.min(b, Number.isFinite(x) ? x : start[key])))
}
function validImage(data: unknown): data is string {
  if (typeof data !== 'string' || data.length > maxImageLength) return false
  const prefix = /^data:image\/(?:webp|png|jpeg);base64,/.exec(data)
  return (
    !!prefix &&
    (data.length - prefix[0].length) % 4 === 0 &&
    /^[a-zA-Z0-9+/]+={0,2}$/.test(data.slice(prefix[0].length))
  )
}
function inRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && value >= min && value <= max
}
function validPlacement(value: unknown): value is Placement {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const p = value as Partial<Placement>
  return (
    validImage(p.src) &&
    (p.fit === 'cover' || p.fit === 'contain') &&
    inRange(p.zoom, 0.1, 4) &&
    inRange(p.x, -100, 100) &&
    inRange(p.y, -100, 100) &&
    (p.rotation === 0 || p.rotation === 90 || p.rotation === 180 || p.rotation === 270) &&
    (p.background === undefined || p.background === 'paper' || p.background === 'design') &&
    Object.keys(p).every((key) => ['src', 'fit', 'zoom', 'x', 'y', 'rotation', 'background'].includes(key))
  )
}
export function parseProject(input: string): Project | null {
  if (!input || input.length > maxProjectBytes) return null
  try {
    const x = JSON.parse(input)
    if (!x || (x.version !== 1 && x.version !== 2) || !Number.isInteger(x.template) || !templates[x.template])
      return null
    const saved: Project = { ...start, template: x.template }
    if (x.editions !== undefined) {
      if (!validEditions(x.editions)) return null
      saved.editions = x.editions
    }
    if (x.activeEdition !== undefined) {
      if (
        !saved.editions ||
        !Number.isInteger(x.activeEdition) ||
        x.activeEdition < 0 ||
        x.activeEdition >= saved.editions.length
      )
        return null
      saved.activeEdition = x.activeEdition
    }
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
      if (!validImage(x.image)) return null
      saved.image = x.image
    }
    if (x.version === 2) {
      if (!x.panels || typeof x.panels !== 'object' || Array.isArray(x.panels)) return null
      const entries = Object.entries(x.panels)
      if (!entries.length || entries.length > faces.size) return null
      saved.panels = {}
      for (const [face, placement] of entries) {
        if (!faces.has(face) || !validPlacement(placement)) return null
        saved.panels[face as Face] = placement
      }
    } else if (x.panels !== undefined) return null
    return saved
  } catch {
    return null
  }
}
function hasPanels(panels: Project['panels']) {
  return !!panels && Object.values(panels).some(Boolean)
}
export function hasImages(project: Project) {
  return !!project.image || hasPanels(project.panels)
}
export function serialize({ panels, ...project }: Project) {
  return hasPanels(panels)
    ? JSON.stringify({ version: 2, ...project, panels })
    : JSON.stringify({ version: 1, ...project })
}
export function toHash(project: Project) {
  if (hasImages(project)) throw Error('Use a project file for uploaded images')
  return (
    'c1.' +
    btoa(
      String.fromCharCode(
        ...new TextEncoder().encode(serialize({ ...project, editions: undefined, activeEdition: undefined })),
      ),
    )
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
    return project && (hasImages(project) || project.editions) ? null : project
  } catch {
    return null
  }
}
