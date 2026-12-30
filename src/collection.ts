import type { Edition } from './editions.ts'
import { font } from './artwork.ts'
import { drawBox, type EditionSource } from './EditionPreview.tsx'

// У заказчика на одном листе все варианты и палитры. Любая тиражность даёт
// один образец, без загруженных исходников, количества экземпляров и цены.
export async function collection(
  source: EditionSource,
  rows: Edition[],
  ru: boolean,
  signal: AbortSignal,
  report: (done: number) => void,
) {
  const columns = rows.length === 1 ? 1 : rows.length <= 4 && rows.length !== 3 ? 2 : rows.length <= 9 ? 3 : 4
  const lines = Math.ceil(rows.length / columns)
  const w = columns === 1 ? 1800 : 2880,
    h = lines === 1 ? 1800 : lines === 2 ? 2760 : 3240
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  const margin = w * 0.052,
    col = (w - 2 * margin) / columns,
    row = (h - 244) / lines
  const px = Math.min(1, col / 810)
  const unit = ru ? 'мм' : 'mm'
  const { w: width, h: height, d } = source.project
  const common = rows.every((r) => r.brand === rows[0].brand) ? rows[0].brand : ''
  const color = '#21251f'
  const mono = '"IBM Plex Mono",' + font
  const label = (
    title: string,
    x: number,
    y: number,
    face: string,
    size: number,
    weight: number,
    limit: number,
    align: CanvasTextAlign = 'left',
  ) => {
    ctx.font = weight + ' ' + size + 'px ' + face
    ctx.textAlign = align
    ctx.textBaseline = 'middle'
    ctx.fillStyle = color
    ctx.fillText(title, x, y, limit)
  }
  try {
    const shade = ctx.createRadialGradient(w * 0.4, 0, 0, w * 0.5, 0, h * 1.35)
    shade.addColorStop(0, '#fffcf6')
    shade.addColorStop(1, '#eae6dc')
    ctx.fillStyle = shade
    ctx.fillRect(0, 0, w, h)
    label(common || (ru ? 'Коллекция' : 'Collection'), margin, 108, font, 71, 800, w - 2 * margin - 650)
    label(width + ' × ' + d + ' × ' + height + ' ' + unit, w - margin, 108, mono, 38, 500, 630, 'right')
    ctx.fillStyle = '#50493950'
    ctx.fillRect(margin, 196, w - 2 * margin, 2)
    for (const [i, r] of rows.entries()) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      signal.throwIfAborted()
      const line = Math.floor(i / columns),
        items = Math.min(columns, rows.length - line * columns)
      const x = w / 2 + ((i % columns) + 0.5 - 0.5 * items) * col,
        y = 200 + row * line
      const maxW = col * 0.78,
        maxH = row * 0.68
      const obj = document.createElement('canvas')
      drawBox(obj, source, r, Math.ceil(Math.max(maxW, maxH)))
      const k = Math.min(maxW / obj.width, maxH / obj.height)
      const bw = obj.width * k,
        bh = obj.height * k,
        base = y + row * 0.758
      ctx.save()
      ctx.translate(x, base)
      ctx.scale(1, 0.125)
      const drop = ctx.createRadialGradient(0, 0, 0, 0, 0, bw * 0.62)
      drop.addColorStop(0, '#271d1440')
      drop.addColorStop(1, '#271d1400')
      ctx.fillStyle = drop
      ctx.fillRect(-bw, -bw, bw * 2, bw * 2)
      ctx.restore()
      ctx.save()
      ctx.shadowColor = '#44302438'
      ctx.shadowBlur = 36
      ctx.shadowOffsetX = 21
      ctx.shadowOffsetY = 21
      ctx.drawImage(obj, x - bw * 0.5, base - bh, bw, bh)
      ctx.restore()
      obj.width = 0
      const title = r.title || (ru ? 'Вариант ' : 'Design ') + String(i + 1).padStart(2, '0')
      label(title, x, y + row * 0.855, font, 44 * px, 800, col * 0.9, 'center')
      const cy = y + row * 0.923
      for (const [j, ink] of [r.paper, r.ink, r.accent].entries()) {
        ctx.beginPath()
        ctx.arc(x + (j - 1) * 49 * px, cy, 19 * px, 0, Math.PI * 2)
        ctx.fillStyle = ink
        ctx.fill()
        ctx.strokeStyle = '#00000020'
        ctx.lineWidth = 1.5
        ctx.stroke()
      }
      report(i + 1)
    }
    signal.throwIfAborted()
    return await new Promise<Blob>((resolve, reject) =>
      c.toBlob((blob) => (blob ? resolve(blob) : reject(Error())), 'image/png'),
    )
  } finally {
    c.width = 0
  }
}
