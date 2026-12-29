import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeNet } from '../src/net.ts'
import type { Face, Panel, Point, Size } from '../src/types.ts'

const sizes: Size[] = [
  { w: 70, d: 44, h: 142 },
  { w: 33.3, d: 28.7, h: 110.2 },
  ...[28, 155].flatMap((w) => [18, 110].flatMap((d) => [50, 245].map((h) => ({ w, d, h })))),
]
const eps = 1e-7
const pointKey = (p: number[]) => p.map((n) => Math.round(n / eps)).join(',')
const edgeKey = (a: number[], b: number[]) => [pointKey(a), pointKey(b)].sort().join('|')
const next = <T>(points: T[], i: number) => points[(i + 1) % points.length]!
function close(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < eps, `${actual} ≠ ${expected}`)
}
function area(points: Point[]) {
  return points.reduce((sum, [x, y], i) => {
    const [u, v] = next(points, i)
    return sum + (x * v - y * u) / 2
  }, 0)
}
function side([a, b]: Point, [c, d]: Point, [e, f]: Point) {
  return (c - a) * (f - b) - (d - b) * (e - a)
}

test('each hinge belongs to a parent and a child, each cut to exactly one panel', () => {
  for (const size of sizes) {
    const net = makeNet(size)
    assert.equal(net.panels.length, 13)
    assert.equal(net.folds.length, 12)
    assert.equal(net.cuts.length, 32)
    const edges = new Map<string, Face[]>()
    const seen = new Set<Face>()
    for (const p of net.panels) {
      assert.ok(!seen.has(p.id))
      if (p.id === 'front') assert.equal(p.parent, undefined)
      else {
        assert.ok(p.parent && seen.has(p.parent))
        assert.ok(p.hinge && net.folds.includes(p.hinge))
        assert.equal(Math.abs(p.angle!), Math.PI / 2)
        const [[x, y], [u, v]] = p.hinge
        assert.ok((x === u && y < v) || (y === v && x < u))
        assert.deepEqual(edges.get(edgeKey(...p.hinge)), [p.parent])
      }
      seen.add(p.id)
      assert.ok(area(p.points) > 0)
      p.points.forEach(([x, y], i) => {
        assert.ok(x >= p.x && x <= p.x + p.w + eps && y >= p.y && y <= p.y + p.h + eps)
        assert.ok(x >= 0 && x <= net.width && y >= 0 && y <= net.height)
        const key = edgeKey([x, y], next(p.points, i))
        edges.set(key, [...(edges.get(key) ?? []), p.id])
      })
    }
    for (const [parts, count] of [
      [net.cuts, 1],
      [net.folds, 2],
    ] as const) {
      for (const [a, b] of parts) {
        const key = edgeKey(a, b)
        assert.notDeepEqual(a, b)
        assert.equal(edges.get(key)?.length, count)
        edges.delete(key)
      }
    }
    assert.equal(edges.size, 0)
  }
})

test('one simple cutting contour covers all material without gaps or double-counted flaps', () => {
  for (const size of sizes) {
    const { w, h, d } = size
    const { panels, cuts, width, height } = makeNet(size)
    const glue = width - 2 * (w + d)
    const lip = (height - h) / 2 - d
    assert.ok(glue >= 10 - eps && glue <= 14 + eps)
    assert.ok(lip >= 10 - eps && lip <= 18 + eps)
    const byStart = new Map(cuts.map(([a, b]) => [pointKey(a), b]))
    assert.equal(byStart.size, cuts.length)
    cuts.forEach(([, b], i) => assert.deepEqual(b, next(cuts, i)[0]))
    const loop = [cuts[0]![0]]
    while (byStart.size) {
      const key = pointKey(loop.at(-1)!)
      const vertex = byStart.get(key)
      assert.ok(vertex)
      byStart.delete(key)
      loop.push(vertex)
    }
    assert.deepEqual(loop.pop(), loop[0])
    for (const [a, b] of cuts) {
      for (const [c, e] of cuts) {
        const crosses = side(a, b, c) * side(a, b, e) < -eps && side(c, e, a) * side(c, e, b) < -eps
        assert.ok(!crosses)
      }
    }
    const flaps = panels.filter((p) => p.id.endsWith('Left') || p.id.endsWith('Right'))
    assert.equal(flaps.length, 4)
    for (const flap of flaps) assert.ok(flap.h * 2 <= w - 2 + eps)
    const box = 2 * (w * h + d * h + w * d)
    const tongues = 2 * ((w - 1.5) * (lip - 3) + (w - 6) * 3)
    const dust = 4 * (d - Math.min(5, Math.round(d * 0.2))) * flaps[0]!.h
    close(area(loop), box + glue * (h - 5) + tongues + dust)
    close(
      area(loop),
      panels.reduce((sum, panel) => sum + area(panel.points), 0),
    )
  }
})

// Проверяем сборку без рендерера. Сначала поворачиваем точку относительно
// своей оси, затем последовательно применяем сгибы всех предков.
function fold(panel: Panel, [x, down]: Point, panels: Map<Face, Panel>) {
  let y = -down,
    z = 0
  while (panel.parent) {
    const [[a, b], [c]] = panel.hinge!
    const sign = Math.sign(panel.angle!)
    if (a === c) [x, z] = [a - sign * z, sign * (x - a)]
    else [y, z] = [-b - sign * z, sign * (y + b)]
    panel = panels.get(panel.parent)!
  }
  return [x, y, z] as const
}

test('six outward faces form a watertight cuboid and every tuck tab fits inside it', () => {
  const skins: Face[] = ['left', 'front', 'right', 'back', 'top', 'bottom']
  for (const size of sizes) {
    const { w, h, d } = size
    const { panels } = makeNet(size)
    const index = new Map(panels.map((p) => [p.id, p]))
    const min = [d, -index.get('front')!.y - h, -d]
    const max = [d + w, -index.get('front')!.y, 0]
    const edges = new Map<string, string[]>()
    const vertices = new Map<string, number>()
    for (const panel of panels) {
      const face = panel.id
      const axis =
        face === 'left' || face === 'right' || face === 'glue'
          ? 0
          : face.endsWith('Lip') || face === 'front' || face === 'back'
            ? 2
            : 1
      const target =
        face === 'right' || face === 'front' || face.endsWith('Lip') || face.startsWith('top') ? max : min
      const corners = panel.points.map((p) => [...fold(panel, p, index)])
      for (const vertex of corners) {
        vertex.forEach((v, i) => assert.ok(v >= min[i]! - eps && v <= max[i]! + eps))
        close(vertex[axis]!, target[axis]!)
      }
      if (!skins.includes(face)) continue
      corners.forEach((a, i) => {
        const b = next(corners, i)
        const key = edgeKey(a, b)
        vertices.set(pointKey(a), 1 + (vertices.get(pointKey(a)) ?? 0))
        edges.set(key, [...(edges.get(key) ?? []), pointKey(a)])
      })
    }
    assert.equal(vertices.size, 8)
    for (const count of vertices.values()) assert.equal(count, 3)
    assert.equal(edges.size, 12)
    for (const [key, starts] of edges) {
      assert.equal(starts.length, 2)
      assert.equal(starts.sort().join('|'), key)
    }
  }
})

test('unsupported measurements cannot produce an invalid print file', () => {
  for (const bad of [{ w: NaN }, { h: 49 }, { d: 111 }, { w: 156 }, { h: Infinity }, { d: -1 }]) {
    assert.throws(() => makeNet({ ...sizes[0]!, ...bad }), RangeError)
  }
})
