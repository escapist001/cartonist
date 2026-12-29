import { useEffect, useRef, useState } from 'react'
import {
  Box,
  Scan,
  UnfoldHorizontal,
  Pause,
  Play,
  Rotate3D,
  RotateCcw,
  Move3d,
  PanelsTopLeft,
  Maximize2,
  Minimize2,
  ImagePlus,
} from 'lucide-react'
import { PanelMap, panelName } from './PanelEditor.tsx'
import { type Artwork, type Face, type Net } from './types.ts'
import { toSvg } from './output.ts'
import type { createStage } from './stage.ts'
type Props = {
  net: Net
  art: Artwork | null
  t: (en: string, ru: string) => string
  full: boolean
  expand: () => void
  edit: (face: Face) => void
}
export function Viewport({ net, art, t, full, expand, edit }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<ReturnType<typeof createStage> | null>(null)
  const [mounted, ready] = useState(false)
  const [fallback, setFallback] = useState(false)
  const [flat, showFlat] = useState(false)
  const [print, setPrint] = useState('')
  const [face, setFace] = useState<Face | null>(null)
  const [picked, pick] = useState<Face | null>(null)
  const [fold, setFold] = useState(100)
  const folded = useRef(true)
  const [running, run] = useState(false)
  const raf = useRef(0)
  const destination = useRef<number | null>(null)
  const previous = useRef<Net | null>(null)
  const faces: Partial<Record<Face, string>> = {
    front: t('Front', 'Лицевая'),
    right: t('Right', 'Правая'),
    left: t('Left', 'Левая'),
    back: t('Back', 'Задняя'),
    top: t('Top', 'Верх'),
    bottom: t('Bottom', 'Дно'),
  }
  useEffect(() => {
    let active = true
    import('./stage.ts')
      .then(({ createStage }) => {
        if (!active) return
        stage.current = createStage(canvas.current!, (id) => {
          pick(id)
          if (folded.current && faces[id]) {
            setFace(id)
            stage.current?.face(id)
          }
        })
        ready(true)
      })
      .catch(() => {
        if (active) {
          setFallback(true)
          showFlat(true)
        }
      })
    return () => {
      active = false
      stage.current?.dispose()
      cancelAnimationFrame(raf.current)
    }
  }, [])
  useEffect(() => {
    if (!mounted || !art) return
    if (previous.current !== net) {
      stage.current!.setNet(net, art)
      previous.current = net
    } else stage.current!.setArt(art)
    stage.current!.setFold(fold / 100)
  }, [net, art, mounted])
  useEffect(() => {
    if (!flat || !art) return
    const url = URL.createObjectURL(new Blob([toSvg(net, art)], { type: 'image/svg+xml' }))
    setPrint(url)
    return () => URL.revokeObjectURL(url)
  }, [flat, net, art])
  function halt(pause = false) {
    if (!pause) destination.current = null
    cancelAnimationFrame(raf.current)
    run(false)
  }
  function move(x: number) {
    pick(null)
    folded.current = x === 100
    setFace(null)
    setFold(x)
    stage.current?.setFold(x / 100)
  }
  function animate() {
    if (running) {
      halt(true)
      return
    }
    const end = destination.current ?? (fold > 50 ? 0 : 100)
    destination.current = null
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      move(end)
      return
    }
    const start = performance.now()
    destination.current = end
    run(true)
    function step(now: number) {
      const u = Math.min(1, (now - start) / Math.max(500, Math.abs(end - fold) * 20))
      move(Math.round(fold + (end - fold) * u * u * (3 - 2 * u)))
      if (u < 1) raf.current = requestAnimationFrame(step)
      else {
        destination.current = null
        run(false)
      }
    }
    raf.current = requestAnimationFrame(step)
  }
  function reset() {
    halt()
    setFace(null)
    move(100)
    stage.current?.reset()
  }
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape' && full && !document.querySelector('dialog[open]')) expand()
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [full, expand])
  const toggle = t('Dieline', 'Развёртка')
  const resetLabel = t('Reset view', 'Исходный вид')
  return (
    <section className={'viewport' + (full ? ' fullscreen' : '')} aria-label={t('Preview', 'Просмотр')}>
      <div className="views">
        <div className="segment">
          <button disabled={fallback} aria-pressed={!flat} onClick={() => showFlat(false)}>
            <Box />
            3D
          </button>
          <button
            aria-pressed={flat}
            onClick={() => {
              halt()
              showFlat(true)
            }}
          >
            <PanelsTopLeft />
            {toggle}
          </button>
        </div>
        <div className="view-buttons">
          {!flat && (
            <button className="iconbtn" aria-label={resetLabel} title={resetLabel} onClick={reset}>
              <RotateCcw />
            </button>
          )}
          <button
            className="iconbtn"
            onClick={expand}
            aria-label={full ? t('Exit focus', 'Свернуть') : t('Focus mode', 'На весь экран')}
            title={full ? 'Esc' : t('Focus mode', 'На весь экран')}
          >
            {full ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
      </div>
      <div className="scene" style={{ visibility: flat ? 'hidden' : 'visible' }}>
        <canvas ref={canvas} aria-label={t('Drag to rotate the carton', 'Потяни, чтобы повернуть коробку')} />
        {(!mounted || !art) && <div className="loading">{t('Preparing model…', 'Готовим модель…')}</div>}
      </div>
      {flat && (
        <div className="sheet">
          {print && (
            <div className="sheet-surface">
              <img src={print} alt={toggle} />
              <PanelMap net={net} select={edit} t={t} />
            </div>
          )}
          <div className="key">
            <span>
              {net.width} × {net.height} {t('mm', 'мм')}
            </span>
            <span>{t('Cut', 'Рез')}</span>
            <span>{t('Fold', 'Сгиб')}</span>
          </div>
          <button className="sheet-edit" onClick={() => edit('front')}>
            <ImagePlus />
            {t('Select a panel to add an image', 'Выбери деталь для картинки')}
          </button>
          {fallback && (
            <p>
              {t(
                '3D preview needs WebGL 2. Printing is still available.',
                'Для 3D нужен WebGL 2. Печать доступна.',
              )}
            </p>
          )}
        </div>
      )}
      {!flat && (
        <div className="transport">
          {picked && !running && (
            <button className="selected-panel" onClick={() => edit(picked)}>
              <ImagePlus />
              {t('Edit', 'Изменить')} · {panelName(picked, t)}
            </button>
          )}
          <div className="angle">
            <button
              className={!face ? 'on' : ''}
              onClick={() => {
                setFace(null)
                pick(null)
                stage.current?.reset()
              }}
              aria-label={t('Perspective', 'Перспектива')}
            >
              <Move3d />
            </button>
            {(['front', 'right', 'back', 'left', 'top'] as const).map((f) => (
              <button
                key={f}
                className={face === f ? 'on' : ''}
                onClick={() => {
                  halt()
                  move(100)
                  setFace(f)
                  pick(f)
                  stage.current?.face(f)
                }}
              >
                {faces[f]}
              </button>
            ))}
          </div>
          <div className="scrubber">
            <button
              className="round"
              disabled={!mounted}
              aria-label={running ? t('Pause', 'Пауза') : t('Animate folds', 'Анимация сгибов')}
              onClick={animate}
            >
              {running ? <Pause /> : <Play />}
            </button>
            <button
              title={toggle}
              aria-label={t('Unfold', 'Разложить')}
              onClick={() => {
                halt()
                move(0)
              }}
            >
              <UnfoldHorizontal />
            </button>
            <input
              aria-label={t('Fold', 'Сгиб')}
              type="range"
              min="0"
              max="100"
              value={fold}
              onChange={(e) => {
                halt()
                move(Number(e.target.value))
              }}
              style={{
                background: 'linear-gradient(to right,var(--ink) ' + fold + '%,#d1d1cb ' + fold + '%)',
              }}
            />
            <button
              title={t('Fold up', 'Сложить')}
              aria-label={t('Fold up', 'Сложить')}
              onClick={() => {
                halt()
                move(100)
              }}
            >
              <Box />
            </button>
            <output>{fold}%</output>
          </div>
          <div className="drag-tip">
            <Rotate3D />
            {t('Drag to rotate', 'Потяни для поворота')}
          </div>
        </div>
      )}
      <div className="corner-info">
        <Scan />
        {net.width} × {net.height} {t('mm sheet', 'мм • лист')}
      </div>
    </section>
  )
}
