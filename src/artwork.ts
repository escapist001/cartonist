import type { Artwork, Face, Net } from './types.ts'
import { maxImageLength, type Placement, type Project } from './project.ts'
const serif = '"DM Serif Display", Georgia, serif'
export const font = '"Manrope Variable", Arial, sans-serif'
const mono = '"IBM Plex Mono",monospace'
const edge = 1600

export async function picture(src: string) {
  const image = new Image()
  if (src.startsWith('data:')) {
    // В переносимом файле должны быть только уже уменьшенные картинки.
    // Размер проверяем до явной распаковки пикселей недоверенного файла.
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('Invalid project image'))
      image.src = src
    })
    image.onload = image.onerror = null
    if (Math.max(image.naturalWidth, image.naturalHeight) > edge)
      throw new Error('Image exceeds the project resolution')
  } else image.src = src
  await image.decode()
  return image
}
export async function upload(file: File) {
  if (file.size > 8 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
    throw Error()
  const url = URL.createObjectURL(file)
  try {
    const img = await picture(url)
    let scale = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    // У логотипов и текста оставляем резкие края и прозрачность PNG. Для шумных
    // фотографий и браузеров без WebP постепенно уменьшаем размер от оригинала.
    for (let attempt = 0; attempt < 6; attempt++, scale *= 0.8) {
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
      const ctx = canvas.getContext('2d')!
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      if (attempt === 0 && file.type === 'image/png') {
        const png = canvas.toDataURL('image/png')
        if (png.startsWith('data:image/png;') && png.length <= maxImageLength) return png
      }
      const data = canvas.toDataURL('image/webp', 0.92)
      if (data.startsWith('data:image/') && data.length <= maxImageLength) return data
    }
    throw new Error('Image cannot be encoded within the project limits')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function drawPlacement(
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  image: HTMLImageElement,
  placement: Placement,
) {
  const { naturalWidth: iw, naturalHeight: ih } = image
  const { fit, zoom, rotation, x, y } = placement
  // Положение хранится в долях панели. Один кадр подходит и для экрана, и для печати в миллиметрах.
  const sideways = rotation === 90 || rotation === 270
  const adapt = fit === 'cover' ? Math.max : Math.min
  const scale = adapt(w / (sideways ? ih : iw), h / (sideways ? iw : ih)) * zoom
  c.save()
  c.beginPath()
  c.rect(0, 0, w, h)
  c.clip()
  c.translate(w * (0.5 + x / 100), h * (0.5 + y / 100))
  c.rotate((rotation * Math.PI) / 180)
  c.imageSmoothingEnabled = true
  c.imageSmoothingQuality = 'high'
  c.drawImage(image, (-iw * scale) / 2, (-ih * scale) / 2, iw * scale, ih * scale)
  c.restore()
}

type Frame = {
  canvas: HTMLCanvasElement
  image?: HTMLImageElement
  framing?: string
}
type Cache = {
  design: string
  motif: HTMLImageElement | null
  frames: Partial<Record<Face, Frame>>
}
const screens = new WeakMap<Net, Cache>()

export function printArt(
  p: Project,
  net: Net,
  img: HTMLImageElement | null,
  density = 7,
  images: Map<string, HTMLImageElement> = new Map(),
): Artwork {
  const result = {} as Artwork
  const { ink, paper, accent, template } = p
  // Во время перетаскивания меняется одна текстура. Остальные можно передать
  // в Three.js по прежней ссылке. Тяжёлые холсты для печати не удерживаем.
  let cache: Cache | undefined
  if (density === 7 && p.panels) {
    const design = JSON.stringify({ ...p, image: undefined, panels: undefined })
    cache = screens.get(net)
    if (!cache || cache.design !== design || cache.motif !== img) {
      cache = { design, motif: img, frames: {} }
      screens.set(net, cache)
    }
  } else if (density === 7) screens.delete(net)
  for (const { id, w, h } of net.panels) {
    const placement = p.panels?.[id]
    const image = placement && images.get(placement.src)
    const framing = cache && placement ? JSON.stringify({ ...placement, src: undefined }) : undefined
    const previous = cache?.frames[id]
    if (previous && previous.framing === framing && previous.image === image) {
      result[id] = previous.canvas
      continue
    }
    const node = document.createElement('canvas')
    node.width = Math.ceil(w * density)
    node.height = Math.ceil(h * density)
    const c = node.getContext('2d')!
    result[id] = node
    c.scale(node.width / w, node.height / h)
    if (cache) cache.frames[id] = { canvas: node, image, framing }
    if (placement && image && placement.background !== 'design') {
      c.fillStyle = paper
      c.fillRect(0, 0, w, h)
      drawPlacement(c, w, h, image, placement)
      continue
    }
    const invert = ['right', 'top', 'bottom', 'topLip', 'bottomLip'].includes(id)
    const ground = invert ? ink : paper
    const printed = invert ? paper : ink
    const unit = Math.min(w, h)
    c.fillStyle = ground
    c.fillRect(0, 0, w, h)
    function type(
      value: string,
      y: number,
      sz: number,
      face = font,
      weight = 800,
      track = 0,
      max = 0.87,
      color = printed,
    ) {
      c.fillStyle = color
      c.font = weight + ' ' + sz + 'px ' + face
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.letterSpacing = track + 'px'
      const width = c.measureText(value).width
      if (width > w * max) c.font = weight + ' ' + (sz * w * max) / width + 'px ' + face
      c.fillText(value, w / 2 + track / 2, y * h, w * max)
      c.letterSpacing = '0px'
    }
    function line(y: number, start = 0.09, end = 0.91) {
      c.fillStyle = printed
      c.fillRect(w * start, h * y, w * (end - start), Math.max(0.15, unit * 0.003))
    }
    function disc(x: number, y: number, r: number, col: string) {
      c.fillStyle = col
      c.beginPath()
      c.arc(x, y, r, 0, Math.PI * 2)
      c.fill()
    }
    function emblem(x: number, y: number, r: number, col: string) {
      c.save()
      c.translate(x, y)
      for (let i = 0; i < 10; i++) {
        c.rotate(Math.PI / 5)
        c.fillStyle = col
        c.beginPath()
        c.ellipse(0, -r * 0.59, r * 0.15, r * 0.45, 0, 0, Math.PI * 2)
        c.fill()
      }
      c.restore()
    }
    function motif(x: number, y: number, r: number) {
      c.save()
      c.translate(x, y)
      if (img) {
        const size = (r * 2) / Math.max(img.width, img.height)
        c.drawImage(
          img,
          (-img.width * size) / 2,
          (-img.height * size) / 2,
          img.width * size,
          img.height * size,
        )
      } else if (template === 1) {
        disc(0, 0, r, accent)
        for (let i = 0; i < 11; i++) {
          c.rotate(0.115)
          c.strokeStyle = paper
          c.lineWidth = r * 0.038
          c.beginPath()
          c.ellipse(0, 0, r * (1.3 - i * 0.086), r * 0.44, 0, 0, Math.PI * 2)
          c.stroke()
        }
        disc(0.58 * r, -0.55 * r, r * 0.18, ink)
      } else if (template === 2) {
        c.rotate(-0.27)
        for (let i = -3; i <= 3; i++) {
          c.strokeStyle = i === 0 ? ink : accent
          c.lineWidth = r * 0.175
          c.beginPath()
          c.moveTo(-r, i * r * 0.26)
          c.bezierCurveTo(-0.3 * r, (i * 0.26 - 1) * r, 0.3 * r, (i * 0.26 + 1) * r, r, i * r * 0.26)
          c.stroke()
        }
      } else {
        for (let a = 0; a < 5; a++) {
          c.fillStyle = a % 2 ? ink : accent
          c.rotate((2 * Math.PI) / 5)
          c.beginPath()
          c.ellipse(0, -r * 0.48, r * 0.36, r * 0.58, 0, 0, Math.PI * 2)
          c.fill()
        }
        disc(0, 0, 0.24 * r, paper)
      }
      c.restore()
    }
    if (id === 'front') {
      const k = Math.min(w, h * 0.72)
      type(p.brand, 0.082, k * 0.046, font, 800, k * 0.012)
      type(
        p.title,
        0.219,
        Math.min(w * 0.33, h * 0.187),
        template === 1 ? font : serif,
        template === 1 ? 800 : 400,
        -k * 0.009,
        0.92,
      )
      type(p.sub, 0.355, k * 0.04, font, 800, k * 0.007)
      c.save()
      c.beginPath()
      c.rect(0, h * 0.39, w, h * 0.49)
      c.clip()
      motif(w * 0.5, h * 0.624, (Math.min(w * 0.395, h * 0.233) * p.scale) / 100)
      c.restore()
      line(0.892)
      type(p.note, 0.94, k * 0.037, mono, 500, k * 0.001)
    } else if (id === 'right') {
      type(p.brand, 0.082, unit * 0.065, font, 800, unit * 0.009)
      line(0.138)
      c.save()
      c.translate(w / 2, h * 0.492)
      c.rotate(-Math.PI * 0.5)
      c.translate(-w / 2, -h / 2)
      type(p.title, 0.5, Math.min(w * 0.66, h * 0.25), serif, 400, 0, (h * 0.57) / w)
      c.restore()
      line(0.84)
      emblem(w / 2, h * 0.917, Math.min(w * 0.12, h * 0.055), accent)
    } else if (id === 'back') {
      const u = Math.min(w, h * 0.69)
      emblem(w / 2, h * 0.105, u * 0.073, ink)
      type(p.title, 0.246, u * 0.18, serif, 400)
      type(p.sub, 0.345, u * 0.04, font, 800, u * 0.005)
      line(0.415)
      motif(w * 0.5, h * 0.59, Math.min(w * 0.22, h * 0.136))
      line(0.777)
      type(p.brand, 0.84, u * 0.054, font, 800, u * 0.01)
      type(p.note, 0.93, u * 0.04, mono, 500)
    } else if (id === 'left') {
      type(p.brand, 0.08, unit * 0.073, font, 800, unit * 0.01)
      for (let i = 0; i < 3; i++)
        emblem(w * 0.5, h * (0.28 + i * 0.21), Math.min(w * 0.3, h * 0.086), i === 1 ? ink : accent)
      type(p.sub, 0.93, unit * 0.065, font, 800, unit * 0.003)
    } else if (id === 'top' || id === 'bottom') {
      c.save()
      if (id === 'top') {
        c.translate(w, h)
        c.rotate(Math.PI)
      }
      emblem(w * 0.5, h * 0.33, unit * 0.17, accent)
      type(p.brand, 0.713, unit * 0.125, font, 800, unit * 0.019)
      c.restore()
    } else if (id !== 'glue') {
      c.fillStyle = accent
      c.fillRect(0, 0, w, h)
    }
    if (placement && image) drawPlacement(c, w, h, image, placement)
  }
  return result
}
