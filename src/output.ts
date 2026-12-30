import type { PDFImage } from 'pdf-lib'
import type { Artwork, Face, Net, Point } from './types.ts'
import { maxCopies, maxSheets, printBudget } from './editions.ts'

export type Paper = 'A4' | 'A3' | 'Letter'
const sizes: Record<Paper, [number, number]> = {
  A4: [210, 297],
  A3: [297, 420],
  Letter: [215.9, 279.4],
}

const pt = 72 / 25.4
const side = 10
const top = 17
const bottom = 19
const overlap = 10
const tileCount = (length: number, span: number) =>
  Math.max(1, Math.ceil((length + 2 - overlap) / (span - overlap) - 1e-10))

function layout(net: Net, width: number, height: number) {
  const w = width - 2 * side
  const h = height - top - bottom
  const cols = tileCount(net.width, w)
  const rows = tileCount(net.height, h)
  return { width, height, w, h, cols, rows, pages: cols * rows, side, top, bottom, overlap }
}

// Одинаковая ориентация всех листов упрощает сборку. Миллиметр запаса
// с каждой стороны оставляет целым внешний штрих у границы плитки.
function chooseLayout(net: Net, paper: Paper) {
  const [short, long] = sizes[paper]
  const portrait = layout(net, short, long)
  const landscape = layout(net, long, short)
  return landscape.pages < portrait.pages ? landscape : portrait
}

export function pageCount(net: Net, paper: Paper = 'A4') {
  return chooseLayout(net, paper).pages
}

// Центрируем развёртку в общей печатной области. Рамки полных листов
// отсчитываем от левого верхнего угла развёртки в мм, ось Y идёт вниз.
function withTiles(net: Net, plan: ReturnType<typeof layout>) {
  const { width, height, w, h, cols, rows, pages } = plan
  const stepX = w - overlap
  const stepY = h - overlap
  const left = (net.width - w - (cols - 1) * stepX) / 2 - side
  const firstY = (net.height - h - (rows - 1) * stepY) / 2 - top
  const tiles = Array.from({ length: pages }, (_, n) => ({
    x: left + (n % cols) * stepX,
    y: firstY + Math.floor(n / cols) * stepY,
    width,
    height,
  }))
  return { ...plan, tiles }
}

export function printPlan(net: Net, paper: Paper = 'A4') {
  return withTiles(net, chooseLayout(net, paper))
}

export function toSvg(net: Net, art: Artwork | null): string {
  const { width, height, panels } = net
  const groups = [
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"' +
      ` width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}">`,
    '<title>Cartonist · Cut solid lines, fold dashed lines</title>',
  ]
  if (art) {
    groups.push('<defs>')
    for (const { id, points } of panels) {
      groups.push(`<clipPath id="clip-${id}"><polygon points="${points.join(' ')}"/></clipPath>`)
    }
    groups.push('</defs>', '<g id="artwork">')
    for (const { id, x, y, w, h } of panels) {
      const png = art[id].toDataURL('image/png')
      groups.push(
        `<image id="${id}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="none"` +
          ` clip-path="url(#clip-${id})" xlink:href="${png}"/>`,
      )
    }
    groups.push('</g>')
  }
  for (const kind of ['cut', 'fold'] as const) {
    const style = kind === 'cut' ? 'stroke="#c63d28"' : 'stroke="#175aab" stroke-dasharray="2 1.5"'
    groups.push(`<g id="${kind}" fill="none" stroke-width="0.22" ${style}>`)
    if (kind === 'cut') {
      // Замкнутый путь позволяет плоттеру пройти весь периметр
      // без подъёма ножа в каждой вершине.
      groups.push(`<path d="M${net.cuts.map(([a]) => a).join(' L')} Z"/>`)
    } else {
      for (const [a, b] of net.folds) groups.push(`<path d="M${a} L${b}"/>`)
    }
    groups.push('</g>')
  }
  return [...groups, '</svg>'].join('\n')
}

export async function toPdf(
  net: Net,
  art: Artwork | null,
  mode: 'sheet' | 'a4',
  paper: Paper = 'A4',
): Promise<Uint8Array<ArrayBuffer>> {
  return writePdf(net, mode, paper, [{ copies: 1, artwork: () => art }])
}

type PrintRun = { copies: number; artwork: () => Artwork | null }
type Progress = { signal: AbortSignal; report: (done: number, total: number) => void }

export async function editionsPdf(net: Net, paper: Paper, runs: PrintRun[], progress: Progress) {
  if (
    !runs.length ||
    runs.length > printBudget(net) ||
    runs.some(({ copies }) => !Number.isInteger(copies) || copies < 1 || copies > maxCopies) ||
    runs.reduce((n, r) => n + r.copies, 0) * pageCount(net, paper) > maxSheets
  )
    throw new RangeError('Print run too large')
  return writePdf(net, 'a4', paper, runs, progress)
}

async function writePdf(
  net: Net,
  mode: 'sheet' | 'a4',
  paper: Paper,
  runs: PrintRun[],
  progress?: Progress,
): Promise<Uint8Array<ArrayBuffer>> {
  // Vite берёт ESM-сборку, а Node читает ту же библиотеку как CommonJS.
  const lib = await import('pdf-lib')
  const {
    PDFDocument,
    StandardFonts,
    rgb,
    pushGraphicsState,
    popGraphicsState,
    moveTo,
    lineTo,
    closePath,
    clip,
    endPath,
  } = 'PDFDocument' in lib ? lib : (lib as { default: typeof import('pdf-lib') }).default
  const doc = await PDFDocument.create()
  doc.setTitle('Cartonist - carton dieline at actual size')
  doc.setCreator('Cartonist')
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const plan =
    mode === 'a4'
      ? printPlan(net, paper)
      : withTiles(net, layout(net, Math.max(170, net.width + 2 * side + 2), net.height + top + bottom + 2))
  const { width, height, w, h, rows, cols, pages } = plan
  const ink = rgb(0.13, 0.15, 0.19)
  const cut = rgb(0.78, 0.24, 0.16)
  const fold = rgb(0.09, 0.35, 0.67)
  async function breathe() {
    if (!progress) return
    await new Promise((resolve) => setTimeout(resolve, 0))
    progress.signal.throwIfAborted()
  }
  for (const [index, run] of runs.entries()) {
    await breathe()
    const art = run.artwork()
    const images = new Map<Face, PDFImage>()
    // На стыке листов обе половины используют одну картинку и одну
    // геометрию. Так и размер файла, и позиция рисунка остаются стабильными.
    if (art) {
      try {
        for (const { id } of net.panels) {
          await breathe()
          const image = await doc.embedPng(art[id].toDataURL('image/png'))
          if (progress) {
            // После встраивания в документ pdf-lib отпускает несжатые пиксели.
            // У тиража свои временные холсты, обычное превью не изменяем.
            await image.embed()
            art[id].width = 0
          }
          images.set(id, image)
        }
      } finally {
        if (progress) for (const { id } of net.panels) art[id].width = 0
      }
    }

    for (let copy = 1; copy <= run.copies; copy++) {
      for (const [n, tile] of plan.tiles.entries()) {
        const col = n % cols,
          row = Math.floor(n / cols)
        const page = doc.addPage([width * pt, height * pt])
        const dx = -tile.x
        const dy = -tile.y
        // Все размеры в миллиметрах, начало в левом верхнем углу.
        const xy = (x: number, y: number) => ({ x: x * pt, y: (height - y) * pt })
        const line = (a: Point, b: Point, color = ink, dashed = false) =>
          page.drawLine({
            start: xy(...a),
            end: xy(...b),
            color,
            thickness: 0.22 * pt,
            dashArray: dashed ? [2 * pt, 1.5 * pt] : undefined,
          })
        const label = (text: string, x: number, y: number, size = 8) =>
          page.drawText(text, { ...xy(x, y), size, font, color: ink })
        const startClip = (points: Point[]) => {
          page.pushOperators(
            pushGraphicsState(),
            ...points.map(([x, y], i) => (i === 0 ? moveTo : lineTo)(x * pt, (height - y) * pt)),
            closePath(),
            clip(),
            endPath(),
          )
        }
        const offset = ([x, y]: Point): Point => [x + dx, y + dy]

        startClip([
          [side, top],
          [side + w, top],
          [side + w, top + h],
          [side, top + h],
        ])
        if (art) {
          for (const panel of net.panels) {
            const { id, x, y, w: pw, h: ph } = panel
            if (x + dx >= side + w || x + dx + pw <= side || y + dy >= top + h || y + dy + ph <= top) continue
            startClip(panel.points.map(offset))
            page.drawImage(images.get(id)!, { ...xy(x + dx, y + dy + ph), width: pw * pt, height: ph * pt })
            page.pushOperators(popGraphicsState())
          }
        }
        for (const [a, b] of net.cuts) line(offset(a), offset(b), cut)
        for (const [a, b] of net.folds) line(offset(a), offset(b), fold, true)
        page.pushOperators(popGraphicsState())

        // Совмещаем кресты в середине зоны нахлёста. Метки расположены
        // за пределами выкройки и не остаются на готовой коробке.
        const cross = (x: number, y: number) => {
          line([x - 1.6, y], [x + 1.6, y])
          line([x, y - 1.6], [x, y + 1.6])
        }
        for (const y of [top - 3, top + h + 3]) {
          if (col > 0) cross(side + overlap / 2, y)
          if (col < cols - 1) cross(side + w - overlap / 2, y)
        }
        for (const x of [side - 3, side + w + 3]) {
          if (row > 0) cross(x, top + overlap / 2)
          if (row < rows - 1) cross(x, top + h - overlap / 2)
        }
        label('CARTONIST', side, 10, 10)
        label(`${+net.width.toFixed(2)} x ${+net.height.toFixed(2)} mm`, side + 30, 10)
        if (pages > 1) label(`Overlap ${overlap} mm`, side + 68, 10)
        label(`Row ${row + 1}/${rows}   Col ${col + 1}/${cols}     ${n + 1}/${pages}`, width - side - 45, 10)
        const y = height - 10
        if (progress)
          label(`Design ${index + 1}/${runs.length}    Copy ${copy}/${run.copies}`, side + 104, 10)
        line([side, y], [side + 50, y])
        for (let i = 0; i <= 50; i += 10) line([side + i, y - 1.5], [side + i, y + 1.5])
        label('50 mm  /  Print at 100%', side + 54, y + 1)
        line([width - side - 55, y], [width - side - 44, y], cut)
        label('Cut', width - side - 42, y + 1)
        line([width - side - 27, y], [width - side - 16, y], fold, true)
        label('Fold', width - side - 14, y + 1)
      }
    }
    progress?.report(index + 1, runs.length)
  }

  await breathe()
  const bytes = new Uint8Array(await doc.save())
  progress?.signal.throwIfAborted()
  return bytes
}
