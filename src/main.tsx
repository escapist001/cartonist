import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Undo2,
  Redo2,
  Download,
  Upload,
  Link2,
  FolderOpen,
  Check,
  ArrowUpRight,
  FileDown,
  Trash2,
  X,
  Printer,
  Scissors,
  PackageOpen,
} from 'lucide-react'
import {
  type Project,
  templates,
  start,
  limits,
  textLimits,
  normalize,
  serialize,
  parseProject,
  fromHash,
  toHash,
} from './project.ts'
import { makeNet } from './net.ts'
import { fitA4 } from './fit.ts'
import { printArt, picture, upload, font } from './artwork.ts'
import { pageCount, toSvg, toPdf } from './output.ts'
import { Viewport } from './Viewport.tsx'
import './style.css'

const draft = 'cartonist.draft.1'
function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const incoming = fromHash(location.hash.slice(1))
const initial = incoming ?? parseProject(read(draft) ?? '') ?? start
function download(data: Blob, name: string) {
  const url = URL.createObjectURL(data)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 40000)
}
function Dialog({ close, title, children }: { close: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby="dialogtitle"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <article>
        <div className="row">
          <h2 id="dialogtitle">{title}</h2>
          <button className="iconbtn" aria-label="Close / Закрыть" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </article>
    </dialog>
  )
}
function App() {
  const [p, set] = useState(initial)
  const [ru, language] = useState(() =>
    read('cartonist.lang') ? read('cartonist.lang') === 'ru' : navigator.language.startsWith('ru'),
  )
  const t = (en: string, ruText: string) => (ru ? ruText : en)
  const [full, focus] = useState(false)
  const [loading, busy] = useState(false)
  const [error, warn] = useState('')
  const [notice, notify] = useState(
    location.hash
      ? incoming
        ? t('Shared project opened', 'Проект открыт по ссылке')
        : t('Invalid link. Opened local draft.', 'Некорректная ссылка. Открыт черновик.')
      : '',
  )
  const [saved, save] = useState<boolean | null>(null)
  const [format, choose] = useState<'a4' | 'sheet' | 'svg' | 'png' | 'json'>('a4')
  const [printArtwork, print] = useState(true)
  const [modal, open] = useState<'export' | 'share' | 'guide' | null>(null)
  const projectFile = useRef<HTMLInputElement>(null),
    artFile = useRef<HTMLInputElement>(null)
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [fonts, setFonts] = useState(false)
  const [permanent, setPermanent] = useState(false)
  const undo = useRef<Project[]>([]),
    redo = useRef<Project[]>([])
  const group = useRef('')
  const net = useMemo(() => makeNet(p), [p.w, p.h, p.d])
  const source = p.image ?? (p.template === 0 ? './yuzu.png' : '')
  useEffect(() => {
    let active = true
    setImg(null)
    if (source)
      picture(source)
        .then((v) => {
          if (active) setImg(v)
        })
        .catch(() => {
          if (active)
            notify(t('Image unavailable. Choose a different one.', 'Картинка недоступна. Выбери другую.'))
        })
    return () => {
      active = false
    }
  }, [source])
  useEffect(() => {
    Promise.all([
      document.fonts.load('400 28px "DM Serif Display"'),
      document.fonts.load('800 14px ' + font),
      document.fonts.load('500 14px "IBM Plex Mono"'),
    ]).finally(() => setFonts(true))
  }, [])
  const art = useMemo(
    () => (!fonts || (source && !img) ? null : printArt(p, net, img)),
    [fonts, img, net, p, source],
  )
  useEffect(() => {
    document.documentElement.lang = ru ? 'ru' : 'en'
    try {
      localStorage.setItem('cartonist.lang', ru ? 'ru' : 'en')
    } catch {}
  }, [ru])
  useEffect(() => {
    if (!notice) return
    const i = setTimeout(() => notify(''), 3400)
    return () => clearTimeout(i)
  }, [notice])
  useEffect(() => {
    if (incoming === p && !permanent) {
      save(null)
      return
    }
    const id = setTimeout(() => {
      try {
        localStorage.setItem(draft, serialize(p))
        save(true)
      } catch {
        save(false)
      }
    }, 180)
    return () => clearTimeout(id)
  }, [p, permanent])
  function close() {
    open(null)
    warn('')
  }
  function change(next: Project, key = '') {
    if (!key || key !== group.current) undo.current = [...undo.current.slice(-39), p]
    group.current = key
    redo.current = []
    set(next)
    setPermanent(true)
    if (location.hash) history.replaceState(null, '', location.pathname + location.search)
  }
  function patch(values: Partial<Project>, key = '') {
    change({ ...p, ...values }, key)
  }
  function travel(forward: boolean) {
    const src = forward ? redo : undo,
      dest = forward ? undo : redo
    const target = src.current.pop()
    if (!target) return
    group.current = ''
    dest.current.push(p)
    set(target)
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (modal || e.target instanceof HTMLInputElement || !(e.ctrlKey || e.metaKey)) return
      if (e.key.toLowerCase() === 'z') {
        e.preventDefault()
        travel(e.shiftKey)
      }
      if (e.key.toLowerCase() === 'y') {
        e.preventDefault()
        travel(true)
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  useEffect(() => {
    const onHash = () => {
      if (location.hash) window.location.reload()
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const link = p.image ? '' : location.origin + location.pathname + '#' + toHash(p)
  async function saveFile() {
    busy(true)
    warn('')
    try {
      const name =
        (p.title.trim().replace(/[^\p{L}\p{N}-]+/gu, '-') || 'Box') + '-' + p.w + 'x' + p.d + 'x' + p.h
      if (format === 'json')
        download(new Blob([serialize(p)], { type: 'application/json' }), name + '.carton.json')
      else if (format === 'png') {
        const canvas = document.querySelector<HTMLCanvasElement>('.scene canvas')!
        if (!canvas.getContext('webgl2') || canvas.offsetParent === null) throw Error()
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve))
        if (!blob) throw Error()
        download(blob, name + '.png')
      } else {
        const layers = printArtwork ? printArt(p, net, img, 11.82) : null
        if (format === 'svg')
          download(new Blob([toSvg(net, layers)], { type: 'image/svg+xml' }), name + '.svg')
        else
          download(
            new Blob([await toPdf(net, layers, format)], { type: 'application/pdf' }),
            name + '-' + format + '.pdf',
          )
      }
      close()
    } catch {
      warn(
        t(
          'Export failed. Try the outline or a smaller design.',
          'Не удалось сохранить. Попробуй контур без рисунка или меньший размер.',
        ),
      )
    } finally {
      busy(false)
    }
  }
  async function fileRead(file: File, design: boolean) {
    busy(true)
    try {
      if (design) {
        if (file.size > 3000000) throw Error()
        const loaded = parseProject(await file.text())
        if (!loaded) throw Error()
        if (loaded.image) await picture(loaded.image)
        change(loaded)
        notify(
          t(
            'Project opened. Undo restores the previous design.',
            'Проект открыт. Отмена вернёт прежний вариант.',
          ),
        )
      } else patch({ image: await upload(file), scale: 100 })
    } catch {
      notify(
        design
          ? t('Choose a valid Cartonist JSON.', 'Выбери корректный JSON из Cartonist.')
          : t('Use a JPG, WebP or PNG up to 8 MB.', 'Выбери JPG, WebP или PNG до 8 МБ.'),
      )
    } finally {
      busy(false)
    }
  }
  const sizes = { w: t('Width', 'Ширина'), d: t('Depth', 'Глубина'), h: t('Height', 'Высота') }
  const labels = {
    title: t('Name', 'Название'),
    sub: t('Subtitle', 'Подзаголовок'),
    brand: t('Brand', 'Бренд'),
    note: t('Footer', 'Подпись'),
  }
  const colors = { paper: t('Paper', 'Бумага'), ink: t('Ink', 'Текст'), accent: t('Accent', 'Акцент') }
  const formats = {
    a4: t('Tiled A4 PDF', 'PDF на A4'),
    sheet: t('Single PDF', 'Один лист PDF'),
    svg: 'SVG',
    png: 'PNG',
    json: t('Project file', 'Файл проекта'),
  }
  const exporting = t('Export', 'Экспорт')
  const a4 = pageCount(net)
  const fit = useMemo(() => fitA4(p), [net])
  const end = () => {
    group.current = ''
  }
  return (
    <div className="studio">
      <header>
        <div className="brand">
          <img src="./mark.svg" alt="" width="34" />
          Cartonist
        </div>
        <span className="divider" />
        <div className="status">
          {saved === null ? (
            t('Shared design', 'По ссылке')
          ) : saved ? (
            <>
              <Check />
              {t('Saved locally', 'Сохранено')}
            </>
          ) : (
            t('Session only', 'До закрытия')
          )}
        </div>
        <div className="head-actions">
          <button
            className="iconbtn"
            title={t('Undo', 'Отменить')}
            aria-label={t('Undo', 'Отменить')}
            disabled={!undo.current.length}
            onClick={() => travel(false)}
          >
            <Undo2 />
          </button>
          <button
            className="iconbtn"
            title={t('Redo', 'Вернуть')}
            aria-label={t('Redo', 'Вернуть')}
            disabled={!redo.current.length}
            onClick={() => travel(true)}
          >
            <Redo2 />
          </button>
          <span className="divider" />
          <button className="iconbtn lang" onClick={() => language(!ru)}>
            {ru ? 'EN' : 'RU'}
          </button>
          <button
            title={t('Open project', 'Открыть проект')}
            aria-label={t('Open project', 'Открыть проект')}
            className="iconbtn open-file"
            disabled={loading}
            onClick={() => projectFile.current?.click()}
          >
            <FolderOpen />
          </button>
          <button className="share" aria-label={t('Share', 'Поделиться')} onClick={() => open('share')}>
            <Link2 />
            <span>{t('Share', 'Поделиться')}</span>
          </button>
          <button
            className="primary"
            onClick={() => {
              if (format === 'png' && document.querySelector('.sheet')) choose('a4')
              open('export')
            }}
            disabled={loading}
          >
            <Download />
            {exporting}
          </button>
        </div>
      </header>
      <main>
        <Viewport net={net} art={art} t={t} full={full} expand={() => focus(!full)} />
        <aside
          onBlur={end}
          onPointerUp={(e) => {
            if (e.target instanceof HTMLInputElement && e.target.type === 'range') end()
          }}
        >
          <section>
            <div className="row">
              <h1>{t('Box design', 'Дизайн коробки')}</h1>
              <button className="help" onClick={() => open('guide')}>
                {t('Guide', 'Справка')}
                <ArrowUpRight />
              </button>
            </div>
            <div className="templates">
              {templates.map((tpl, i) => (
                <button
                  aria-pressed={p.template === i}
                  key={i}
                  onClick={() => {
                    patch({ ...tpl, template: i, scale: 100, image: undefined })
                  }}
                >
                  <span aria-hidden="true" style={{ background: tpl.paper, color: tpl.ink }}>
                    {i === 0 ? (
                      <img src="./yuzu.png" alt="" />
                    ) : (
                      <b style={{ color: tpl.ink }}>{['', '◒', '≋', '✿'][i]}</b>
                    )}
                  </span>
                  {tpl.title}
                </button>
              ))}
            </div>
          </section>
          <section>
            <div className="row">
              <h2>{t('Dimensions', 'Размеры')}</h2>
              <small>{t('mm', 'мм')}</small>
            </div>
            <div className="dimensions">
              {(Object.keys(sizes) as (keyof typeof sizes)[]).map((k) => (
                <label key={k}>
                  {sizes[k]}
                  <input
                    type="number"
                    key={p[k]}
                    defaultValue={p[k]}
                    min={limits[k][0]}
                    max={limits[k][1]}
                    onBlur={(e) => {
                      const val = e.target.value ? normalize(k, Number(e.target.value)) : p[k]
                      e.target.value = String(val)
                      if (p[k] !== val) patch({ [k]: val })
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur()
                      if (e.key === 'Escape') {
                        e.currentTarget.value = String(p[k])
                        e.currentTarget.blur()
                      }
                    }}
                  />
                </label>
              ))}
            </div>
          </section>
          <section>
            <div className="row">
              <h2>{t('Artwork', 'Оформление')}</h2>
              <button className="textbtn" onClick={() => artFile.current?.click()} disabled={loading}>
                <Upload />
                {t('Upload', 'Загрузить')}
              </button>
            </div>
            <div className="palette">
              {(Object.keys(colors) as (keyof typeof colors)[]).map((k) => (
                <label key={k}>
                  <span style={{ background: p[k] }} />
                  <input type="color" value={p[k]} onChange={(e) => patch({ [k]: e.target.value }, k)} />
                  {colors[k]}
                </label>
              ))}
            </div>
            <div className="scale">
              <label htmlFor="scale">{t('Motif', 'Рисунок')}</label>
              <input
                id="scale"
                type="range"
                min={50}
                max={145}
                value={p.scale}
                onChange={(e) => patch({ scale: Number(e.target.value) }, 'scale')}
              />
              <output>{p.scale}%</output>
              {p.image && (
                <button
                  aria-label={t('Remove image', 'Убрать картинку')}
                  onClick={() => patch({ image: undefined })}
                >
                  <Trash2 />
                </button>
              )}
            </div>
            <div className="labels">
              {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
                <label key={k}>
                  {labels[k]}
                  <input
                    maxLength={textLimits[k]}
                    value={p[k]}
                    onChange={(e) => patch({ [k]: e.target.value }, k)}
                  />
                </label>
              ))}
            </div>
          </section>
          <section className="summary">
            <div className="row">
              <span>
                <Scissors />
                {t('Print size', 'Развёртка')}
              </span>
              <b>
                {net.width} × {net.height} {t('mm', 'мм')}
              </b>
            </div>
            <div className="row">
              <span>
                <Printer />
                {t('Print at home', 'Домашняя печать')}
              </span>
              <b>{a4} × A4</b>
            </div>
            {a4 > 1 && fit && (
              <button
                className="fit"
                onClick={() => {
                  patch(fit)
                  notify(
                    t(
                      'Resized for one sheet. Undo to restore full size.',
                      'Макет помещается на один лист. Отмена вернёт исходный размер.',
                    ),
                  )
                }}
              >
                <span>{t('Fit to one A4', 'Уместить на A4')}</span>
                <small>
                  {fit.w} × {fit.d} × {fit.h} {t('mm', 'мм')}
                </small>
              </button>
            )}
          </section>
          <div className="endlinks">
            <button onClick={() => projectFile.current?.click()}>
              <FolderOpen />
              {t('Open project', 'Открыть проект')}
            </button>
            <a href="https://github.com/escapist001/cartonist" target="_blank" rel="noreferrer">
              GitHub <ArrowUpRight />
            </a>
          </div>
        </aside>
      </main>
      <input
        hidden
        ref={artFile}
        type="file"
        accept="image/png,image/webp,image/jpeg"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void fileRead(f, false)
          e.target.value = ''
        }}
      />
      <input
        hidden
        ref={projectFile}
        type="file"
        accept=".json"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void fileRead(f, true)
          e.target.value = ''
        }}
      />
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
      {modal === 'share' && (
        <Dialog close={close} title={t('Share design', 'Поделиться')}>
          {p.image ? (
            <>
              <p>
                {t(
                  'Your image stays private. Send a project file to share the artwork and measurements together.',
                  'Картинка остаётся на устройстве. Чтобы передать её вместе с размерами, сохрани файл проекта.',
                )}
              </p>
              <button
                className="primary"
                onClick={() => {
                  choose('json')
                  open('export')
                }}
              >
                <FileDown />
                {formats.json}
              </button>
            </>
          ) : (
            <>
              <p>
                {t(
                  'Anyone with this link can open and edit a copy. The link includes all label text.',
                  'По ссылке откроется редактируемая копия со всеми надписями.',
                )}
              </p>
              <input
                aria-label={t('Project URL', 'Ссылка на проект')}
                value={link}
                readOnly
                onFocus={(e) => e.currentTarget.select()}
              />
              <button
                className="primary"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link)
                    close()
                    notify(t('Link copied', 'Ссылка скопирована'))
                  } catch {
                    warn(t('Select the address above to copy it.', 'Скопируй адрес из поля выше.'))
                  }
                }}
              >
                <Link2 />
                {t('Copy link', 'Копировать')}
              </button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </Dialog>
      )}
      {modal === 'guide' && (
        <Dialog close={close} title={t('Make a paper prototype', 'Бумажный прототип')}>
          <p>
            {t(
              'Set dimensions in millimetres. Rotate the model by dragging. Slide from 100% to 0% to see all thirteen panels unfold. Select Dieline to inspect the cut and fold paths.',
              'Укажи размеры в миллиметрах. Потяни за модель, чтобы повернуть её. Передвинь ползунок со 100% до 0% и проверь контур в «Развёртке».',
            )}
          </p>
          <p>
            {t(
              'Export A4 and print at 100%. Check the 50 mm scale, line up the crosses and tape the sheets together. Cut solid lines, crease dashes and glue the narrow side tab inside. Fold side flaps first, then tuck the lids.',
              'Скачай PDF на A4. Печатай при масштабе 100%. Проверь отрезок 50 мм, совмести крестики и склей листы. Режь по сплошным, сгибай по пунктиру. Вклей узкий боковой клапан внутрь, загни боковые створки и закрой крышки.',
            )}
          </p>
          <p>
            {t(
              'Use thin paper for the first fit. Dimensions ignore board thickness, bleed and production tolerances.',
              'Для примерки используй тонкую бумагу. Толщина картона, вылеты и производственные допуски не учитываются.',
            )}
          </p>
          <button className="primary" onClick={close}>
            <PackageOpen />
            {t('Back to design', 'К макету')}
          </button>
        </Dialog>
      )}
      {modal === 'export' && (
        <Dialog
          close={() => {
            if (!loading) close()
          }}
          title={t('Export design', 'Экспорт макета')}
        >
          <div className="formats">
            {(Object.keys(formats) as (keyof typeof formats)[]).map((k) => (
              <button
                key={k}
                disabled={
                  loading ||
                  (k === 'png' &&
                    (!document.querySelector('.scene canvas') || !!document.querySelector('.sheet')))
                }
                aria-pressed={format === k}
                onClick={() => choose(k)}
              >
                {formats[k]}
              </button>
            ))}
          </div>
          {['sheet', 'svg', 'a4'].includes(format) && (
            <label className="printcheck">
              <input type="checkbox" checked={printArtwork} onChange={(e) => print(e.target.checked)} />
              {t('Include artwork', 'С оформлением')}
            </label>
          )}
          <p>
            {format === 'a4'
              ? a4 +
                ' × A4. ' +
                t(
                  'Print at 100%. Align the marks on the overlapping edges.',
                  'Печатай в масштабе 100%. Совмести метки на перекрывающихся краях.',
                )
              : format === 'sheet'
                ? t(
                    'One full-size PDF with a 50 mm scale check.',
                    'Одна страница в натуральную величину со шкалой 50 мм.',
                  )
                : format === 'svg'
                  ? t(
                      'Vector outlines with separate cut and fold paths. Artwork is rasterized.',
                      'Векторные линии реза и сгиба в разных группах. Рисунок растровый.',
                    )
                  : format === 'png'
                    ? t(
                        'Transparent image of the current 3D view.',
                        'Прозрачное изображение текущего ракурса 3D.',
                      )
                    : t(
                        'Editable Cartonist file with your uploaded image.',
                        'Редактируемый проект с твоей картинкой.',
                      )}
          </p>
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={loading || !art} onClick={saveFile}>
            <Download />
            {loading ? t('Preparing…', 'Готовим…') : t('Download', 'Скачать')}
          </button>
        </Dialog>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
