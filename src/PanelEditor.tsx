import { useState, useRef, useMemo, useEffect, useLayoutEffect } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ImagePlus,
  Move,
  RotateCw,
  RotateCcw,
  Trash2,
  Upload,
  X,
  Copy,
} from 'lucide-react'
import type { Net, Face } from './types.ts'
import type { Project, Placement } from './project.ts'
import { picture, upload, drawPlacement, printArt } from './artwork.ts'
import './panels.css'

type T = (en: string, ru: string) => string
type Images = Map<string, HTMLImageElement>
type Panels = NonNullable<Project['panels']>

export function panelName(id: Face, t: T) {
  return {
    front: t('Front', 'Лицевая сторона'),
    right: t('Right side', 'Правая сторона'),
    back: t('Back', 'Задняя сторона'),
    left: t('Left side', 'Левая сторона'),
    top: t('Lid', 'Крышка'),
    bottom: t('Base', 'Дно'),
    glue: t('Glue tab', 'Клапан для клея'),
    topLip: t('Lid tuck', 'Язычок крышки'),
    bottomLip: t('Base tuck', 'Язычок дна'),
    topLeft: t('Upper left flap', 'Слева сверху'),
    topRight: t('Upper right flap', 'Справа сверху'),
    bottomLeft: t('Lower left flap', 'Слева снизу'),
    bottomRight: t('Lower right flap', 'Справа снизу'),
  }[id]
}
export async function panelImages(sources: string[], previous: Images, recover = false) {
  const next: Images = new Map()
  // На телефоне одновременная распаковка 13 фото даёт высокий пик памяти.
  for (const src of new Set(sources)) {
    try {
      const image = previous.get(src) ?? (await picture(src))
      next.set(src, image)
    } catch (error) {
      if (!recover) throw error
    }
  }
  return next
}

export function PanelMap({
  net,
  selected,
  panels,
  select,
  t,
}: {
  net: Net
  selected?: Face
  panels?: Panels
  select: (id: Face) => void
  t: T
}) {
  return (
    <svg
      className={selected ? 'panel-map' : 'panel-links'}
      viewBox={'0 0 ' + net.width + ' ' + net.height}
      aria-label={t('Panel map', 'Схема деталей')}
      role="group"
    >
      {net.panels.map(({ id, points }) => (
        <polygon
          key={id}
          points={points.join(' ')}
          data-face={id}
          className={selected === id ? 'current' : panels?.[id] ? 'printed' : ''}
          aria-label={t('Edit ', 'Изменить · ') + panelName(id, t)}
          aria-pressed={selected ? selected === id : undefined}
          role="button"
          tabIndex={0}
          onClick={() => select(id)}
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault()
              select(id)
            }
          }}
        >
          <title>{panelName(id, t)}</title>
        </polygon>
      ))}
    </svg>
  )
}

type Props = {
  net: Net
  initial: Face
  project: Project
  motif: HTMLImageElement | null
  loaded: Images
  t: T
  cancel: () => void
  apply: (panels: Project['panels'], imageMap: Images) => void
}
const base = { fit: 'cover', zoom: 1, x: 0, y: 0, rotation: 0, background: 'paper' } as const
const clamp = (value: number) => Math.round(Math.max(-100, Math.min(100, value)) * 10) / 10
export function PanelEditor({ net, initial, project, motif, loaded, t, cancel, apply }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [id, select] = useState(initial)
  const [items, setItems] = useState<Panels>(project.panels ?? {})
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const [moved, setMoved] = useState(false)
  const [over, setOver] = useState(false)
  const [dirty, mark] = useState(false)
  const [images, cache] = useState(() => new Map(loaded))
  const [copied, copy] = useState<Placement | null>(null)
  const drag = useRef<{ pointer: number; startX: number; startY: number; init: Placement } | null>(null)
  const generation = useRef(0)
  const panels = net.panels
  const idx = panels.findIndex((p) => p.id === id)
  const panel = panels[idx]!
  const entry = items[id]
  const image = entry && images.get(entry.src)
  // Плотность исходника падает при увеличении. При печати ограничиваем её 300 ppi.
  const sideways = entry?.rotation === 90 || entry?.rotation === 270
  const resolution =
    entry && image
      ? Math.min(
          300,
          Math.round(
            ((entry.fit === 'cover' ? Math.min : Math.max)(
              (sideways ? image.naturalHeight : image.naturalWidth) / panel.w,
              (sideways ? image.naturalWidth : image.naturalHeight) / panel.h,
            ) *
              25.4) /
              entry.zoom,
          ),
        )
      : null
  const original = useMemo(
    () => printArt({ ...project, panels: undefined }, net, motif, 6),
    [project, net, motif],
  )
  const fileLabel = entry ? t('Replace image', 'Заменить картинку') : t('Add image', 'Добавить картинку')
  const guide = t('Drag to position · Arrow keys to nudge', 'Перетащи картинку или используй стрелки')

  useEffect(() => {
    const d = dialog.current!
    d.showModal()
    return () => {
      generation.current++
      d.close()
    }
  }, [])
  useLayoutEffect(() => {
    const target = canvas.current!
    const ctx = target.getContext('2d')!
    const { width: w, height: h } = target
    ctx.clearRect(0, 0, w, h)
    if (!entry || entry.background === 'design') ctx.drawImage(original[id], 0, 0, w, h)
    else {
      ctx.fillStyle = project.paper
      ctx.fillRect(0, 0, w, h)
    }
    if (entry && image) drawPlacement(ctx, w, h, image, entry)
  }, [entry, image, original, id, project.paper])

  function change(value: Placement | undefined) {
    const next = { ...items }
    if (value) next[id] = value
    else delete next[id]
    mark(true)
    setItems(next)
    warn('')
  }
  function choose(next: Face) {
    if (busy) return
    drag.current = null
    setMoved(false)
    warn('')
    select(next)
  }
  const jump = (n: number) => choose(panels[(idx + n + panels.length) % panels.length]!.id)
  async function add(file: File) {
    if (busy) return
    const seq = ++generation.current
    wait(true)
    warn('')
    try {
      const src = await upload(file)
      const decoded = images.get(src) ?? (await picture(src))
      if (seq !== generation.current) return
      const next = new Map(images)
      next.set(src, decoded)
      const active = new Set([src, ...Object.values(items).map((i) => i.src), copied?.src])
      for (const key of next.keys()) if (!active.has(key)) next.delete(key)
      cache(next)
      change({ ...base, src })
      setMoved(false)
    } catch {
      if (seq === generation.current)
        warn(t('Choose a valid JPG, PNG or WebP up to 8 MB.', 'Выбери исправный JPG, PNG или WebP до 8 МБ.'))
    } finally {
      if (seq === generation.current) wait(false)
    }
  }
  function finish() {
    if (!dirty) {
      cancel()
      return
    }
    const keep: Images = new Map()
    for (const item of Object.values(items)) {
      const img = images.get(item.src)
      if (img) keep.set(item.src, img)
    }
    apply(Object.keys(items).length ? items : undefined, keep)
  }

  return (
    <dialog
      ref={dialog}
      className="panel-editor"
      aria-labelledby="panel-title"
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
      onPaste={(e) => {
        const file = e.clipboardData.files[0]
        if (file) {
          e.preventDefault()
          void add(file)
        }
      }}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const file = e.dataTransfer.files[0]
        if (file) void add(file)
      }}
    >
      <div className="panel-head row">
        <h2 id="panel-title">{t('Images by panel', 'Картинки по деталям')}</h2>
        <button className="iconbtn" aria-label={t('Close', 'Закрыть')} onClick={cancel}>
          <X />
        </button>
      </div>
      <div className="panel-body">
        <div className={'crop-area' + (over ? ' dropping' : '')}>
          <div className="panel-meta">
            {panelName(id, t)}
            <span>
              {panel.w} × {panel.h} {t('mm', 'мм')}
            </span>
            {resolution !== null && (
              <span
                className={resolution < 150 ? 'soft-print' : ''}
                title={t(
                  'Image density at print size. Below 150 ppi, fine details may blur.',
                  'Плотность картинки при печати. Ниже 150 ppi мелкие детали могут размыться.',
                )}
              >
                · {resolution} ppi
              </span>
            )}
          </div>
          <div className="crop-inner">
            <canvas
              key={id}
              ref={canvas}
              width={Math.round((1100 * panel.w) / Math.max(panel.w, panel.h))}
              height={Math.round((1100 * panel.h) / Math.max(panel.w, panel.h))}
              style={{
                clipPath:
                  'polygon(' +
                  panel.points
                    .map(
                      ([x, y]) =>
                        (100 * (x - panel.x)) / panel.w + '% ' + (100 * (y - panel.y)) / panel.h + '%',
                    )
                    .join(',') +
                  ')',
              }}
              className={entry ? 'positionable' : ''}
              tabIndex={entry ? 0 : -1}
              aria-label={entry ? guide : panelName(id, t)}
              onPointerDown={(e) => {
                if (!entry || busy || e.button !== 0 || drag.current) return
                drag.current = { pointer: e.pointerId, startX: e.clientX, startY: e.clientY, init: entry }
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onPointerMove={(e) => {
                const d = drag.current
                if (!d || d.pointer !== e.pointerId) return
                const bounds = e.currentTarget.getBoundingClientRect()
                setMoved(true)
                change({
                  ...d.init,
                  x: clamp(d.init.x + ((e.clientX - d.startX) * 100) / bounds.width),
                  y: clamp(d.init.y + ((e.clientY - d.startY) * 100) / bounds.height),
                })
              }}
              onLostPointerCapture={() => {
                drag.current = null
              }}
              onKeyDown={(e) => {
                if (!entry || busy) return
                const x = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
                const y = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
                if (!x && !y) return
                e.preventDefault()
                setMoved(true)
                const factor = e.shiftKey ? 5 : 1
                change({ ...entry, x: clamp(entry.x + x * factor), y: clamp(entry.y + y * factor) })
              }}
            />
          </div>
          <div className="crop-tip">
            {entry ? (
              <>
                <Move />
                {moved ? 'X ' + entry.x + '%   Y ' + entry.y + '%' : guide}
              </>
            ) : (
              t('Drop an image here or paste it', 'Перетащи или вставь картинку')
            )}
          </div>
        </div>
        <div className="panel-tools">
          <div className="panel-select">
            <button
              className="iconbtn"
              onClick={() => jump(-1)}
              disabled={busy}
              aria-label={t('Previous panel', 'Предыдущая деталь')}
            >
              <ArrowLeft />
            </button>
            <select
              aria-label={t('Panel', 'Деталь')}
              value={id}
              disabled={busy}
              onChange={(e) => choose(e.target.value as Face)}
            >
              {panels.map(({ id: f }) => (
                <option key={f} value={f}>
                  {items[f] ? '✓ ' : ''}
                  {panelName(f, t)}
                </option>
              ))}
            </select>
            <button
              className="iconbtn"
              onClick={() => jump(1)}
              disabled={busy}
              aria-label={t('Next panel', 'Следующая деталь')}
            >
              <ArrowRight />
            </button>
          </div>
          <div className="map-row">
            <PanelMap net={net} selected={id} panels={items} t={t} select={choose} />
            <div>
              <b>
                {Object.keys(items).length} / {panels.length}
              </b>
              <span>{t('with an image', 'с картинкой')}</span>
            </div>
          </div>
          <input
            hidden
            ref={input}
            type="file"
            accept="image/png,image/webp,image/jpeg"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void add(file)
              e.target.value = ''
            }}
          />
          <div className="panel-upload">
            <button className="add-image" disabled={busy} onClick={() => input.current?.click()}>
              {entry ? <Upload /> : <ImagePlus />}
              {busy ? t('Reading…', 'Загрузка…') : fileLabel}
            </button>
            {entry && (
              <button
                className="iconbtn delete-panel"
                disabled={busy}
                aria-label={t('Remove panel image', 'Убрать картинку с детали')}
                onClick={() => change(undefined)}
              >
                <Trash2 />
              </button>
            )}
          </div>
          {error && <div role="alert">{error}</div>}
          {entry && !image && (
            <div role="alert">
              {t('Unreadable image. Replace or remove it.', 'Картинка повреждена. Замени или удали её.')}
            </div>
          )}
          {entry ? (
            <fieldset disabled={busy} className="adjustments">
              <div className="placement-modes">
                {(['cover', 'contain'] as const).map((f) => (
                  <button
                    key={f}
                    aria-pressed={entry.fit === f}
                    onClick={() => {
                      change({ ...entry, fit: f, zoom: 1, x: 0, y: 0 })
                      setMoved(false)
                    }}
                  >
                    {f === 'cover' ? t('Fill', 'Заполнить') : t('Fit', 'Вписать')}
                  </button>
                ))}
                <button
                  title={t('Rotate 90°', 'Повернуть на 90°')}
                  aria-label={t('Rotate 90°', 'Повернуть на 90°')}
                  onClick={() =>
                    change({ ...entry, rotation: ((entry.rotation + 90) % 360) as Placement['rotation'] })
                  }
                >
                  <RotateCw />
                </button>
                <button
                  title={t('Reset position', 'Сбросить положение')}
                  aria-label={t('Reset position', 'Сбросить положение')}
                  onClick={() => {
                    change({ ...entry, x: 0, y: 0, zoom: 1, rotation: 0 })
                    setMoved(false)
                  }}
                >
                  <RotateCcw />
                </button>
              </div>
              <label className="zoom-row">
                {t('Zoom', 'Масштаб')}
                <input
                  type="range"
                  min="10"
                  max="400"
                  value={Math.round(entry.zoom * 100)}
                  onChange={(e) => change({ ...entry, zoom: Number(e.target.value) / 100 })}
                />
                <output>{Math.round(entry.zoom * 100)}%</output>
              </label>
              <label className="overlay-check">
                <input
                  type="checkbox"
                  checked={entry.background === 'design'}
                  onChange={(e) => change({ ...entry, background: e.target.checked ? 'design' : 'paper' })}
                />
                {t('Keep design underneath', 'Оставить дизайн под картинкой')}
              </label>
            </fieldset>
          ) : (
            <p>
              {t(
                'JPG, PNG or WebP up to 8 MB. Each panel keeps its own image and crop.',
                'JPG, PNG или WebP до 8 МБ. У каждой детали своя картинка и кадрирование.',
              )}
            </p>
          )}
          <div className="copy-panel">
            {entry && (
              <button disabled={busy} onClick={() => copy(entry)}>
                {copied === entry ? <Check /> : <Copy />}
                {copied === entry ? t('Copied', 'Скопировано') : t('Copy', 'Копировать')}
              </button>
            )}
            {copied && copied !== entry && (
              <button
                disabled={busy}
                onClick={() => {
                  change(copied)
                  setMoved(false)
                }}
              >
                <img src={copied.src} alt="" />
                {t('Paste here', 'Вставить сюда')}
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="panel-footer">
        <button className="cancel-edit" onClick={cancel}>
          {t('Cancel', 'Отмена')}
        </button>
        <button className="primary" disabled={busy} onClick={finish}>
          <Check />
          {t('Apply', 'Применить')}
        </button>
      </div>
    </dialog>
  )
}
