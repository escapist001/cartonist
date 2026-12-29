import { useId, useMemo } from 'react'
import type { Net, Artwork } from './types.ts'
import { printPlan, type Paper } from './output.ts'
import './proof.css'

// Миниатюра не должна хранить вторую копию всех полноразмерных рисунков.
export function thumbnail(net: Net, art: Artwork) {
  const c = document.createElement('canvas')
  const scale = 820 / Math.max(net.width, net.height)
  c.width = Math.ceil(net.width * scale)
  c.height = Math.ceil(net.height * scale)
  const ctx = c.getContext('2d')!
  ctx.scale(scale, scale)
  for (const { id, x, y, w, h, points } of net.panels) {
    ctx.save()
    ctx.beginPath()
    for (const p of points) ctx.lineTo(...p)
    ctx.closePath()
    ctx.clip()
    ctx.drawImage(art[id], x, y, w, h)
    ctx.restore()
  }
  return c.toDataURL()
}

type Props = {
  net: Net
  paper: Paper
  art: Artwork | null
  ru: boolean
  disabled: boolean
  onSelect: (paper: Paper) => void
}

export function PaperProof({ net, paper, art, ru, disabled, onSelect }: Props) {
  const layout = printPlan(net, paper)
  const { width, height, cols, rows, w, h, side, top, pages } = layout
  const id = 'net-' + useId().replace(/:/g,'')
  const img = useMemo(() => art && thumbnail(net, art), [net, art])
  const options = ['A4','A3','Letter'] as const
  const gap = 16
  const aw = cols * (width + gap) - gap
  const ah = rows * (height + gap) - gap
  const orientation = width > height
    ? ru ? 'Альбомная' : 'Landscape'
    : ru ? 'Книжная' : 'Portrait'
  const description = `${pages} × ${paper} · ${orientation} · ${cols} × ${rows}`
  return (
    <div className="proof">
      <div className="proof-controls">
        <strong>{ru ? 'Бумага' : 'Paper'}</strong>
        <div role="group" aria-label={ru ? 'Формат бумаги' : 'Paper size'}>
          {options.map(p => (
            <button type="button" aria-pressed={p === paper} disabled={disabled}
              key={p} onClick={() => onSelect(p)}>{p}</button>
          ))}
        </div>
      </div>
      <div className="proof-table">
        <svg key={paper} data-print-plan="" data-pages={pages} role="img" aria-label={description}
          viewBox={`-2 -2 ${aw + 4} ${ah + 4}`}>
          <defs>
            <g id={id}>
              {img && <image href={img} width={net.width} height={net.height} preserveAspectRatio="none" />}
              <path d={'M'+net.cuts.map(([a])=>a.join(',')).join(' L')+' Z'} fill="none" stroke="#be4427" strokeWidth="1.25" />
              <path d={net.folds.map(([a,b])=>'M'+a+' L'+b).join(' ')} fill="none" stroke="#245d99" strokeWidth="1" strokeDasharray="4 2" />
            </g>
            <clipPath id={id+'-clip'}><rect x={side} y={top} width={w} height={h}/></clipPath>
          </defs>
          {layout.tiles.map((tile, i) => (
            <g key={i} transform={`translate(${(i%cols)*(width+gap)} ${Math.floor(i/cols)*(height+gap)})`}>
              <rect width={width} height={height} fill="white" rx="1.5" stroke="#bdbcb1" strokeWidth="1.2"/>
              <rect x={side} y={top} width={w} height={h} fill="none" stroke="#c6c7bc" strokeWidth="1" strokeDasharray="3 3"/>
              <g clipPath={`url(#${id}-clip)`}>
                <use href={'#'+id} x={-tile.x} y={-tile.y} />
              </g>
              <text x={side} y={height-4} fontFamily="var(--mono)" fontSize="12" fill="var(--ink)">{i+1}</text>
            </g>
          ))}
        </svg>
        <div className="proof-spec" aria-live="polite">
          <b>{pages} × {paper}</b>
          <span>{orientation}</span>
          <span>{width} × {height} {ru ? 'мм' : 'mm'}</span>
        </div>
      </div>
    </div>
  )
}
