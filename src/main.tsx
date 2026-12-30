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
  ChevronRight,
  PanelsTopLeft,
  ScanLine,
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
  hasImages,
  maxProjectBytes,
} from './project.ts'
import type { Face } from './types.ts'
import { loadDraft, saveDraft } from './storage.ts'
import { PanelEditor, panelImages, panelName } from './PanelEditor.tsx'
import { makeNet } from './net.ts'
import { fitPaper } from './fit.ts'
import { PaperProof } from './PaperProof.tsx'
import { PrintQuality } from './PrintQuality.tsx'
import type { Paper } from './output.ts'
import { printArt, picture, upload, font } from './artwork.ts'
import { pageCount, toSvg, toPdf } from './output.ts'
import { Viewport } from './Viewport.tsx'
import { Editions, EditionsButton } from './Editions.tsx'
import { printDensity, updateEdition } from './editions.ts'
import './style.css'

function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const incoming = fromHash(location.hash.slice(1))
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
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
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
function App({ initial, loadFailed }: { initial: Project; loadFailed: boolean }) {
  const [p, set] = useState(initial)
  const [ru, language] = useState(() =>
    read('cartonist.lang') ? read('cartonist.lang') === 'ru' : navigator.language.startsWith('ru'),
  )
  const t = (en: string, ruText: string) => (ru ? ruText : en)
  const [full, focus] = useState(false)
  const [loading, busy] = useState(false)
  const reading = useRef(false)
  const [error, warn] = useState('')
  const [notice, notify] = useState(
    location.hash
      ? incoming
        ? t('Shared project opened', 'Проект открыт по ссылке')
        : t('Invalid link. Opened local draft.', 'Некорректная ссылка. Открыт черновик.')
      : '',
  )
  const [saved, save] = useState<'shared' | 'saving' | 'saved' | 'error' | 'new'>(
    incoming ? 'shared' : loadFailed ? 'error' : initial === start ? 'new' : 'saved',
  )
  const [editing, edit] = useState<Face | null>(null)
  const [images, setImages] = useState(new Map<string, HTMLImageElement>())
  const rendered = useRef(images)
  const [unreadable, setUnreadable] = useState<string[]>([])
  const [missingMotif, setMissingMotif] = useState('')
  const panelSources = useMemo(
    () => Array.from(new Set(Object.values(p.panels ?? {}).map((item) => item.src))),
    [p.panels],
  )
  useEffect(() => {
    let active = true
    panelImages(panelSources, rendered.current, true)
      .then((next) => {
        if (active) {
          setUnreadable(panelSources.filter((src) => !next.has(src)))
          rendered.current = next
          setImages(next)
        }
      })
      .catch(() => {
        if (active)
          notify(
            t('Could not read one of the panel images.', 'Не удалось открыть картинку на одной из деталей.'),
          )
      })
    return () => {
      active = false
    }
  }, [panelSources])
  const [format, choose] = useState<'a4' | 'sheet' | 'svg' | 'png' | 'json'>('a4')
  const [paper, setPaper] = useState<Paper>('A4')
  const [printArtwork, print] = useState(true)
  const [modal, open] = useState<'export' | 'share' | 'guide' | 'quality' | 'editions' | null>(null)
  const pendingEditions = useRef(new URLSearchParams(location.search).get('view') === 'editions')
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
    setMissingMotif('')
    if (source)
      picture(source)
        .then((v) => {
          if (active) setImg(v)
        })
        .catch(() => {
          if (active) {
            setMissingMotif(source)
            notify(t('Image unavailable. Choose a different one.', 'Картинка недоступна. Выбери другую.'))
          }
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
    () =>
      !fonts ||
      (source && missingMotif !== source && (!img || img.getAttribute('src') !== source)) ||
      !panelSources.every((s) => images.has(s) || unreadable.includes(s))
        ? null
        : printArt(p, net, source ? img : null, 7, images),
    [fonts, img, net, p, source, images, panelSources, unreadable, missingMotif],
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
    if (!permanent) return
    save('saving')
    let active = true
    let pending = true
    function flush() {
      if (!pending) return
      pending = false
      void saveDraft(p).then(
        () => {
          if (active) save('saved')
        },
        () => {
          if (active) {
            save('error')
            notify(
              t(
                'Storage full or unavailable. Download your project file.',
                'Хранилище недоступно. Скачай файл проекта.',
              ),
            )
          }
        },
      )
    }
    const id = setTimeout(flush, 150)
    const onHide = () => {
      if (document.hidden) flush()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flush)
    return () => {
      active = false
      clearTimeout(id)
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flush)
    }
  }, [p, permanent])
  function close() {
    if (modal === 'editions') {
      const url = new URL(location.href)
      if (url.searchParams.get('view') === 'editions') {
        url.searchParams.delete('view')
        history.replaceState(history.state, '', url.href)
      }
    }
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
    change(updateEdition({ ...p, ...values }), key)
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
      if (modal || editing || loading || e.target instanceof HTMLInputElement || !(e.ctrlKey || e.metaKey))
        return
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
  const link = hasImages(p) ? '' : location.origin + location.pathname + '#' + toHash(p)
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
        const layers = printArtwork ? printArt(p, net, img, printDensity, images) : null
        if (format === 'svg')
          download(new Blob([toSvg(net, layers)], { type: 'image/svg+xml' }), name + '.svg')
        else
          download(
            new Blob([await toPdf(net, layers, format, paper)], { type: 'application/pdf' }),
            name + '-' + (format === 'a4' ? paper.toLowerCase() : format) + '.pdf',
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
    if (reading.current || loading) return
    reading.current = true
    busy(true)
    try {
      if (design) {
        if (file.size > maxProjectBytes) throw Error()
        const loaded = parseProject(await file.text())
        if (!loaded) throw Error()
        if (loaded.image) await picture(loaded.image)
        const loadedImages = await panelImages(
          Object.values(loaded.panels ?? {}).map((v) => v.src),
          images,
        )
        rendered.current = loadedImages
        setImages(loadedImages)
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
      reading.current = false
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
    a4: t(`Tiled ${paper} PDF`, `PDF на ${paper}`),
    sheet: t('Single PDF', 'Один лист PDF'),
    svg: 'SVG',
    png: 'PNG',
    json: t('Project file', 'Файл проекта'),
  }
  const exporting = t('Export', 'Экспорт')
  const review = panelSources.length > 0 && (
    <button className="quality-launch" disabled={!art || loading} onClick={() => open('quality')}>
      <ScanLine />{t('Check print quality', 'Проверить качество печати')}<ChevronRight />
    </button>
  )
  const damaged = net.panels.find(({ id }) => unreadable.includes(p.panels?.[id]?.src ?? ''))
  const missing = damaged || !!missingMotif
  useEffect(() => {
    // Ссылка открывает рабочий макет. Сначала дожидаемся всех текстур,
    // чтобы в тираже не мелькали варианты без пользовательских картинок.
    if (!pendingEditions.current || !art || missing || modal || loading || editing) return
    pendingEditions.current = false
    open('editions')
  }, [art, missing, modal, loading, editing])
  const pages = pageCount(net, paper)
  const fit = useMemo(() => fitPaper(p, paper), [net, paper])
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
          {saved === 'shared' ? (
            t('Shared design', 'По ссылке')
          ) : saved === 'new' ? (
            t('New design', 'Новый макет')
          ) : saved === 'saving' ? (
            t('Saving…', 'Сохраняем…')
          ) : saved === 'saved' ? (
            <>
              <Check />
              {t('Saved locally', 'Сохранено')}
            </>
          ) : (
            t('Session only', 'До закрытия')
          )}
        </div>
        <div className="head-actions" inert={loading}>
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
      <main inert={loading} aria-busy={loading}>
        <Viewport
          net={net}
          art={art}
          t={t}
          full={full}
          expand={() => focus(!full)}
          edit={(id) => {
            if (art && !loading) edit(id)
          }}
        />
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
            <EditionsButton
              project={p}
              t={t}
              disabled={!art || !!missing || loading}
              onClick={() => open('editions')}
            />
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
                {t('Upload motif', 'Загрузить мотив')}
              </button>
            </div>
            <button
              type="button"
              className="edit-panels"
              disabled={!art || loading}
              onClick={() => edit(damaged?.id ?? 'front')}
            >
              <PanelsTopLeft />
              {t('Images by panel', 'Картинки по деталям')}
              <span>
                {Object.keys(p.panels ?? {}).length} / {net.panels.length}
              </span>
              <ChevronRight />
            </button>
            {review}
            {missing && (
              <p role="alert">
                {t(
                  'Replace the unreadable image before printing. ',
                  'Перед печатью замени повреждённую картинку. ',
                )}
                {damaged ? panelName(damaged.id, t) : t('Motif', 'Рисунок')}
              </p>
            )}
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
                    onChange={(e) => patch({ [k]: e.target.value.replace(/[\u0000-\u001f]/g, '') }, k)}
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
              <b>{pages} × {paper}</b>
            </div>
            {pages > 1 && fit && (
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
                <span>{t(`Fit to one ${paper}`, `Уместить на ${paper}`)}</span>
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
      {loading && !modal && (
        <div className="toast" role="status">
          {t('Reading file…', 'Открываем файл…')}
        </div>
      )}
      {notice && !loading && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
      {editing && (
        <PanelEditor
          net={net}
          initial={editing}
          project={p}
          motif={img}
          loaded={images}
          t={t}
          cancel={() => edit(null)}
          apply={(panels, cache) => {
            rendered.current = cache
            setImages(cache)
            patch({ panels })
            edit(null)
          }}
        />
      )}
      {modal === 'editions' && (
        <Editions
          project={p}
          net={net}
          motif={img}
          images={images}
          t={t}
          ru={ru}
          paper={paper}
          download={download}
          close={close}
          apply={(next, stock) => {
            change(next)
            setPaper(stock)
            close()
            notify(
              t('Series saved. Undo to restore the previous design.', 'Тираж сохранён. Отмена вернёт прежний макет.'),
            )
          }}
        />
      )}
      {modal === 'quality' && (
        <Dialog close={close} title={t('Print quality', 'Качество печати')}>
          <PrintQuality project={p} images={images} net={net} art={art} t={t} edit={edit}
            next={() => {
              if (!['a4', 'sheet', 'svg'].includes(format)) choose('a4')
              print(true)
              open('export')
            }}
          />
        </Dialog>
      )}
      {modal === 'share' && (
        <Dialog close={close} title={t('Share design', 'Поделиться')}>
          {hasImages(p) ? (
            <>
              <p>
                {t(
                  'Your images stay on this device. Share a project file to include the artwork, dimensions and any saved editions.',
                  'Картинки остаются на устройстве. Файл проекта сохранит их вместе с размерами и всем тиражом.',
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
                {p.editions
                  ? t(
                      'This link shows the current box only. Send a project file to include the full series.',
                      'По ссылке откроется только текущая коробка. Чтобы передать весь тираж, отправь файл проекта.',
                    )
                  : t(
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
              'Select a panel on the dieline or open Images by panel. Add a photo or logo, drag it into place and apply. Export a project file to keep an editable copy.',
              'Нажми на деталь развёртки или выбери «Картинки по деталям». Загрузи фото или логотип, передвинь его и нажми «Применить». Сохрани файл проекта, чтобы вернуться к редактированию.',
            )}
          </p>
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
          {format === 'a4' && (
            <PaperProof net={net} art={printArtwork ? art : null} paper={paper} onSelect={setPaper}
              ru={ru} disabled={loading}/>
          )}
          {['sheet', 'svg', 'a4'].includes(format) && (
            <label className="printcheck">
              <input type="checkbox" checked={printArtwork} onChange={(e) => print(e.target.checked)} />
              {t('Include artwork', 'С оформлением')}
            </label>
          )}
          {printArtwork && ['sheet','a4','svg'].includes(format) && review}
          <p>
            {format === 'a4'
              ? pages > 1
                ? t('Print at 100%. Align the crosses in the 10 mm overlap.',
                    'Печатай в масштабе 100%. Совмести крестики на полосах перекрытия 10 мм.')
                : t('Print at 100%. Check the 50 mm scale before cutting.',
                    'Печатай в масштабе 100%. Перед вырезанием проверь отрезок 50 мм.')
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
                        'Editable Cartonist file with all your images.',
                        'Редактируемый проект со всеми картинками.',
                      )}
          </p>
          {error && <p role="alert">{error}</p>}
          {missing && format !== 'json' && (
            <p role="alert">
              {t(
                'An image is missing. Save a project file or replace the image.',
                'Не хватает картинки. Сохрани файл проекта или замени картинку.',
              )}
            </p>
          )}
          <button
            className="primary"
            disabled={loading || ((!art || !!missing) && format !== 'json')}
            onClick={saveFile}
          >
            <Download />
            {loading ? t('Preparing…', 'Готовим…') : t('Download', 'Скачать')}
          </button>
        </Dialog>
      )}
    </div>
  )
}
async function mount() {
  let loadFailed = false
  const initial =
    incoming ??
    (await loadDraft().catch(() => {
      loadFailed = true
      return null
    })) ??
    start
  createRoot(document.getElementById('root')!).render(<App initial={initial} loadFailed={loadFailed} />)
}
void mount()
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {
      // Приватное окно может запретить автономный режим. Сеть и экспорт по-прежнему работают.
    })
  })
}
