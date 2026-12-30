import { useEffect, useRef } from 'react'
import { printArt } from './artwork.ts'
import { printDensity, withLabels, type Edition } from './editions.ts'
import type { Project } from './project.ts'
import type { Net } from './types.ts'

export type EditionSource = {
  project: Project
  net: Net
  motif: HTMLImageElement | null
  images: Map<string, HTMLImageElement>
}

// На полке один и тот же ракурс для всей серии. Проецируем три грани
// по размерам коробки, без дополнительных WebGL-контекстов для каждой копии.
export function EditionPreview({ source, edition }: { source: EditionSource; edition: Edition }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { project, net, motif, images } = source
  useEffect(() => {
    drawBox(ref.current!, { project, net, motif, images }, edition)
  }, [project, net, motif, images, edition])
  return <canvas aria-hidden="true" ref={ref} />
}
export function drawBox(
  c: HTMLCanvasElement,
  { project, net, motif, images }: EditionSource,
  edition: Edition,
  resolution = 720,
) {
  const ctx = c.getContext('2d')!
  const { w, h, d } = project
  const yaw = 0.37,
    pitch = 0.19
  const fx = Math.cos(yaw) * w,
    fy = Math.sin(yaw) * Math.sin(pitch) * w
  const sx = Math.sin(yaw) * d,
    sy = Math.cos(yaw) * Math.sin(pitch) * d
  const height = Math.cos(pitch) * h
  const k = resolution / Math.max(fx + sx, height + fy + sy)
  // Остальные десять развёрнутых деталей не видны в этом ракурсе.
  // Упрощённая сетка ещё и изолирует временные холсты от кеша 3D-редактора.
  const visible = {
    ...net,
    panels: net.panels.filter(({ id }) => id === 'front' || id === 'top' || id === 'right'),
  }
  const panels = printArt(withLabels(project, edition), visible, motif, Math.min(printDensity, k), images)
  c.width = Math.ceil((fx + sx) * k) + 2
  c.height = Math.ceil((height + fy + sy) * k) + 2
  ctx.translate(1, 1)
  ctx.scale(k, k)
  const face = (
    id: 'front' | 'right' | 'top',
    x: number,
    y: number,
    ax: number,
    ay: number,
    bx: number,
    by: number,
    shade: number,
  ) => {
    const panel = panels[id]
    ctx.save()
    ctx.transform(ax, ay, bx, by, x, y)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(panel, -0.0006, -0.0006, 1.0012, 1.0012)
    const grad = ctx.createLinearGradient(0, 0.15, 1, 0.8)
    grad.addColorStop(0, 'rgba(255,255,255,.085)')
    grad.addColorStop(1, 'rgba(70,50,23,.045)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 1, 1)
    if (shade) {
      ctx.fillStyle = shade > 0 ? 'rgba(26,22,18,' + shade + ')' : 'rgba(255,255,255,' + -shade + ')'
      ctx.fillRect(0, 0, 1, 1)
    }
    ctx.restore()
  }
  face('right', fx, sy + fy, sx, -sy, 0, height, 0.23)
  // Верхняя крышка примыкает к обороту, поэтому её локальная ось X направлена влево.
  face('top', fx + sx, fy, -fx, -fy, -sx, sy, -0.11)
  face('front', 0, sy, fx, fy, 0, height, 0)
  ctx.lineWidth = 1.2 / k
  ctx.beginPath()
  ctx.moveTo(0, sy)
  ctx.lineTo(fx, sy + fy)
  ctx.lineTo(fx, sy + fy + height)
  ctx.strokeStyle = '#ffffff60'
  ctx.stroke()
  for (const canvas of Object.values(panels)) canvas.width = 0
}
