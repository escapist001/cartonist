import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronRight, Pencil, ScanLine } from 'lucide-react'
import { panelName } from './PanelEditor.tsx'
import { thumbnail } from './PaperProof.tsx'
import { assessImage, printPpi } from './quality.ts'
import type { Project } from './project.ts'
import type { Artwork, Net, Face } from './types.ts'
import './quality.css'

type Props = {
  project: Project
  images: Map<string, HTMLImageElement>
  net: Net
  art: Artwork | null
  t: (en: string, ru: string) => string
  edit: (id: Face) => void
  next: () => void
}

export function PrintQuality({ project, images, net, art, t, edit, next }: Props) {
  const [picked, pick] = useState<Face>()
  const preview = useMemo(() => art && thumbnail(net, art), [net, art])
  const panels = net.panels.flatMap((panel) => {
    const item = project.panels?.[panel.id]
    if (!item) return []
    const image = images.get(item.src)
    const info = image && assessImage(panel, image, item)
    const severity = !info || info.outside ? -1 : info.ppi
    return [{ panel, item, image, info, severity }]
  })
  const attention = panels.filter((p) => p.severity < printPpi)
  const selected =
    panels.find((p) => p.panel.id === picked) ?? panels.slice().sort((a, b) => a.severity - b.severity)[0]
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    // При выборе на развёртке двигаем только список, чтобы сама схема осталась на месте.
    const box = list.current
    const row = box?.querySelector('[aria-pressed=true]')
    if (!box || !row) return
    const bounds = box.getBoundingClientRect()
    const target = row.getBoundingClientRect()
    if (target.top < bounds.top) box.scrollTop -= bounds.top - target.top
    else if (target.bottom > bounds.bottom) box.scrollTop += target.bottom - bounds.bottom
  }, [selected?.panel.id])
  const proceed = (
    <button className="primary" onClick={next}>
      {t('Continue to export', 'К экспорту')}
      <ChevronRight />
    </button>
  )
  if (!selected)
    return (
      <>
        <p>{t('No panel images left to check.', 'На деталях больше нет загруженных картинок.')}</p>
        {proceed}
      </>
    )
  const { panel, item, image, info } = selected
  const mm = t('mm', 'мм')
  const recommendation = !info
    ? t('Replace the unreadable file.', 'Картинка не открывается. Замени файл.')
    : info.outside
      ? t('Move the image back onto this panel.', 'Верни картинку в границы детали.')
      : info.ppi >= printPpi
        ? t(
            'Enough pixels for this crop. Check small type on a test print.',
            'Для этого кадра пикселей хватает. Мелкий текст проверь на пробном отпечатке.',
          )
        : info.exceedsLimit
          ? t(
              'This crop exceeds the 1,600 px limit. Reduce the zoom or crop the source before uploading.',
              'Для этого кадра нужно больше 1 600 пикселей. Уменьши масштаб или обрежь исходник перед загрузкой.',
            )
          : info.zoom >= 10
            ? t(
                `Reduce the zoom to ${info.zoom}% or use a larger file with the same proportions.`,
                `Уменьши масштаб до ${info.zoom}% или загрузи картинку большего размера с теми же пропорциями.`,
              )
            : t(
                'Use a larger file with the same proportions.',
                'Возьми файл покрупнее с теми же пропорциями.',
              )
  return (
    <div className="quality">
      <div className="quality-map">
        <svg viewBox={`-4 -4 ${net.width + 8} ${net.height + 8}`} aria-hidden="true">
          {preview && <image href={preview} width={net.width} height={net.height} />}
          <path
            d={'M' + net.cuts.map(([a]) => a.join(',')).join(' L') + ' Z'}
            fill="none"
            stroke="#766952"
            strokeWidth=".55"
          />
          <path
            d={net.folds.map(([a, b]) => 'M' + a + ' L' + b).join(' ')}
            fill="none"
            stroke="#766952"
            strokeWidth=".45"
            strokeDasharray="2 2"
          />
          {panels.map(({ panel: p }) => (
            <polygon
              key={p.id}
              points={p.points.join(' ')}
              onClick={() => pick(p.id)}
              className={p.id === panel.id ? 'chosen' : ''}
            />
          ))}
        </svg>
        <div>
          <ScanLine />
          {panelName(panel.id, t)}
          <span>
            {panel.w} × {panel.h} {mm}
          </span>
        </div>
      </div>
      <div className="quality-results">
        <div className="quality-summary">
          <strong>{t('Panel images', 'Картинки на деталях')}</strong>
          <span>
            {t('Target', 'Цель')} · {printPpi} ppi
          </span>
        </div>
        <div
          ref={list}
          className="quality-list"
          role="group"
          aria-label={t('Panel resolution', 'Разрешение по деталям')}
        >
          {panels.map(({ panel: p, severity }) => (
            <button
              type="button"
              key={p.id}
              data-quality={p.id}
              aria-pressed={p.id === panel.id}
              onClick={() => pick(p.id)}
              className={severity < 150 ? 'soft' : severity < printPpi ? 'fair' : 'fine'}
            >
              {severity < printPpi ? <AlertTriangle /> : <CheckCircle2 />}
              {panelName(p.id, t)}
              <span>{severity < 0 ? '—' : severity + ' ppi'}</span>
            </button>
          ))}
        </div>
        <div className="quality-detail" aria-live="polite">
          {info && image && (
            <>
              <div>
                {t('Image', 'Файл')} · {Math.round(item.zoom * 100)}%
                <b>
                  {image.naturalWidth} × {image.naturalHeight} px
                </b>
              </div>
              <div>
                {t('For 300 ppi', 'Для 300 ppi')}
                <b>
                  {info.width} × {info.height} px
                </b>
              </div>
            </>
          )}
          <p>
            {info &&
              !info.outside &&
              info.ppi < 150 &&
              t('Fine details may blur. ', 'Мелкие детали могут размыться. ')}
            {recommendation}
          </p>
        </div>
        <button className="quality-edit" onClick={() => edit(panel.id)}>
          <Pencil />
          {t('Edit', 'Изменить')} · {panelName(panel.id, t)}
        </button>
      </div>
      <div className="quality-bottom">
        <span>
          {t('Need attention', 'Требуют проверки')} · {attention.length} / {panels.length}
        </span>
        {proceed}
      </div>
    </div>
  )
}
