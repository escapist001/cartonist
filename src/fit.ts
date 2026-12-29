import { makeNet } from './net.ts'
import { pageCount, type Paper } from './output.ts'
import { limits } from './project.ts'
import type { Size } from './types.ts'

// Размеры меняются дискретно. Ищем наибольший допустимый коэффициент,
// сохраняя соотношения с точностью до одного миллиметра.
export function fitPaper({ w, d, h }: Size, paper: Paper = 'A4'): Size | null {
  if (pageCount(makeNet({ w, d, h }), paper) === 1) return { w, d, h }
  const size = (ratio: number) => ({
    w: Math.round(w * ratio),
    d: Math.round(d * ratio),
    h: Math.round(h * ratio),
  })
  let low = Math.max((limits.w[0] - 0.499) / w, (limits.d[0] - 0.499) / d, (limits.h[0] - 0.499) / h)
  let high = 1
  if (pageCount(makeNet(size(low)), paper) > 1) return null
  for (let i = 0; i < 24; i++) {
    const k = (low + high) / 2
    if (pageCount(makeNet(size(k)), paper) === 1) low = k
    else high = k
  }
  return size(low)
}

export function fitA4(size: Size): Size | null {
  return fitPaper(size, 'A4')
}
