import type { Face, Net, Panel, Point, Size } from './types.ts'

type Edge = [Point, Point]
type Joint = [parent: Face, hinge: Edge, angle: number]
const quarter = Math.PI / 2

function rectangle(left: number, top: number, right: number, bottom: number): Point[] {
  return [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ]
}

export function makeNet({ w, h, d }: Size): Net {
  if (![w, h, d].every(Number.isFinite) || w < 28 || w > 155 || d < 18 || d > 110 || h < 50 || h > 245)
    throw new RangeError('Carton size outside the supported range')

  const glue = Math.max(10, Math.min(14, Math.round(d * 0.4)))
  const lip = Math.max(10, Math.min(18, Math.round(d * 0.45)))
  // Между парой пыльников остаются хотя бы 2 мм даже у узкой коробки.
  const reach = Math.min(Math.floor(w / 2) - 1, Math.round(d * 0.7))
  const bevel = Math.min(5, Math.round(d * 0.2))

  // У смежных контуров должны совпасть обе координаты общей кромки, в том числе
  // при дробных размерах. Поэтому все панели опираются на одни линии сгиба.
  const front = d
  const right = d + w
  const back = 2 * d + w
  const seam = 2 * (w + d)
  const width = seam + glue
  const top = d + lip
  const bottom = top + h
  const height = h + 2 * top
  const lowerLip = height - lip
  const panels: Panel[] = []
  const folds: Edge[] = []
  const outline = new Map<string, Edge>()

  function add(id: Face, points: Point[], joint?: Joint) {
    const xs = points.map((p) => p[0])
    const ys = points.map((p) => p[1])
    const x = Math.min(...xs)
    const y = Math.min(...ys)
    const panel: Panel = { id, points, x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
    if (joint) {
      ;[panel.parent, panel.hinge, panel.angle] = joint
      folds.push(panel.hinge)
    }
    panels.push(panel)
    // Контуры идут по часовой стрелке. Соседи проходят общее ребро в разных
    // направлениях, поэтому после взаимного исключения остаётся линия реза.
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length]!
      if (!outline.delete(`${b}|${a}`)) outline.set(`${a}|${b}`, [a, b])
    })
  }

  const vertical = (x: number): Edge => [
    [x, top],
    [x, bottom],
  ]
  const lidEdge = (y: number): Edge => [
    [back, y],
    [seam, y],
  ]
  add('front', rectangle(front, top, right, bottom))
  add('left', rectangle(0, top, front, bottom), ['front', vertical(front), quarter])
  add('right', rectangle(right, top, back, bottom), ['front', vertical(right), -quarter])
  add('back', rectangle(back, top, seam, bottom), ['right', vertical(back), -quarter])
  add(
    'glue',
    [
      [seam, top],
      [width, top + 5],
      [width, bottom - 5],
      [seam, bottom],
    ],
    ['back', vertical(seam), -quarter],
  )
  add('top', rectangle(back, lip, seam, top), ['back', lidEdge(top), -quarter])
  add('bottom', rectangle(back, bottom, seam, lowerLip), ['back', lidEdge(bottom), quarter])

  // Оба язычка заправляются за переднюю стенку. Сужение у основания и
  // фаски на кончике дают запас при вставке между боковыми стенками.
  function tongue(y: number, tip: number, sign: -1 | 1): Point[] {
    const shoulder = tip - sign * 3
    const points: Point[] = [
      [back, y],
      [back + 1.5, shoulder],
      [back + 4.5, tip],
      [seam - 4.5, tip],
      [seam - 1.5, shoulder],
      [seam, y],
    ]
    return sign < 0 ? points : points.reverse()
  }
  add('topLip', tongue(lip, 0, -1), ['top', lidEdge(lip), -quarter])
  add('bottomLip', tongue(lowerLip, height, 1), ['bottom', lidEdge(lowerLip), quarter])

  function dust(id: Face, side: 'left' | 'right', above: boolean) {
    const [a, b] = side === 'left' ? [0, front] : [right, back]
    const y = above ? top : bottom
    const tip = y + (above ? -reach : reach)
    const points: Point[] = [
      [a, y],
      [a + bevel, tip],
      [b - bevel, tip],
      [b, y],
    ]
    add(id, above ? points : points.reverse(), [
      side,
      [
        [a, y],
        [b, y],
      ],
      above ? -quarter : quarter,
    ])
  }
  dust('topLeft', 'left', true)
  dust('topRight', 'right', true)
  dust('bottomLeft', 'left', false)
  dust('bottomRight', 'right', false)

  // Векторный редактор сможет пройти контур непрерывно, без прыжков между клапанами.
  const outgoing = new Map(Array.from(outline.values(), (edge) => [String(edge[0]), edge] as const))
  const cuts: Edge[] = []
  let vertex: Point = [front, top]
  for (let i = 0; i < outline.size; i++) {
    const edge = outgoing.get(String(vertex))!
    cuts.push(edge)
    vertex = edge[1]
  }
  return { panels, width, height, cuts, folds }
}
