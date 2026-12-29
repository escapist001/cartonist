import type { Placement } from './project.ts'
import type { Panel } from './types.ts'

export const maxImageEdge = 1600
export const printPpi = 300

type Pixels = { naturalWidth: number; naturalHeight: number }
type Size = { w: number; h: number }

// Считаем размер одного пикселя по всему рисунку до обрезки. Если картинка
// выходит за сгибы, её невидимые пиксели не добавляют детализации на бумаге.
export function placementScale({ w, h }: Size, image: Pixels, placement: Placement) {
  const { naturalWidth: iw, naturalHeight: ih } = image
  const sideways = placement.rotation === 90 || placement.rotation === 270
  const adapt = placement.fit === 'cover' ? Math.max : Math.min
  return adapt(w / (sideways ? ih : iw), h / (sideways ? iw : ih)) * placement.zoom
}

export function assessImage(panel: Size | Panel, image: Pixels, placement: Placement) {
  const mm = placementScale(panel, image, placement)
  const density = 25.4 / mm
  const ppi = Math.min(printPpi, Math.floor(density + 1e-8))
  const { naturalWidth: iw, naturalHeight: ih } = image
  const needed = (pixels: number) => Math.ceil((pixels * printPpi) / density - 1e-8)
  const width = needed(iw)
  const height = needed(ih)
  const sideways = placement.rotation === 90 || placement.rotation === 270
  const halfW = (mm * (sideways ? ih : iw)) / 2
  const halfH = (mm * (sideways ? iw : ih)) / 2
  // На скошенном клапане рисунок может целиком попасть под обрез. Контуры
  // развёртки выпуклые и обходятся по часовой стрелке в координатах холста.
  const outside =
    (Math.abs(placement.x) / 100 - 0.5) * panel.w >= halfW ||
    (Math.abs(placement.y) / 100 - 0.5) * panel.h >= halfH ||
    ('points' in panel &&
      panel.points.some(([x, y], i, points) => {
        const [x2, y2] = points[(i + 1) % points.length]!
        const dx = x2 - x
        const dy = y2 - y
        const cx = panel.x + panel.w * (0.5 + placement.x / 100)
        const cy = panel.y + panel.h * (0.5 + placement.y / 100)
        return dx * (cy - y) - dy * (cx - x) + Math.abs(dx) * halfH + Math.abs(dy) * halfW <= 0
      }))
  return {
    ppi,
    width,
    height,
    outside,
    exceedsLimit: Math.max(width, height) > maxImageEdge,
    zoom: Math.min(400, Math.floor((100 * placement.zoom * density) / printPpi + 1e-8)),
  }
}
