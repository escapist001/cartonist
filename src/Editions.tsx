import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  ChevronRight,
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Download,
  FileDown,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { editionsPdf, pageCount, type Paper } from './output.ts'
import { printArt } from './artwork.ts'
import {
  colors,
  csvBytes,
  maxCopies,
  maxEditions,
  maxSheets,
  parseCsv,
  printBudget,
  printDensity,
  sample,
  textLimits,
  toCsv,
  withLabels,
  type Edition,
} from './editions.ts'
import type { Project } from './project.ts'
import { EditionPreview, type EditionSource } from './EditionPreview.tsx'
import { PaperProof } from './PaperProof.tsx'
import { collection } from './collection.ts'
import './editions.css'

type T = (en: string, ru: string) => string
type Props = EditionSource & {
  t: T
  ru: boolean
  paper: Paper
  download: (blob: Blob, name: string) => void
  apply: (p: Project, paper: Paper) => void
  close: () => void
}
type Selection = { rows: Edition[]; index: number }

export function EditionsButton({
  project,
  t,
  disabled,
  onClick,
}: {
  project: Project
  t: T
  disabled: boolean
  onClick: () => void
}) {
  const rows = project.editions ?? sample(project)
  return (
    <button className="editions-launch" onClick={onClick} disabled={disabled} aria-haspopup="dialog">
      <span className="edition-fan" aria-hidden="true">
        {rows.slice(0, 3).map((r, i) => (
          <span key={i} style={{ background: r.paper, color: r.ink, borderBottomColor: r.accent }} />
        ))}
      </span>
      <span>{t('Editions', 'Тираж')}</span>
      <small>
        {project.editions ? t('Designs', 'Вариантов') + ' · ' + rows.length : t('CSV to PDF', 'Из CSV в PDF')}
      </small>
      <ChevronRight />
    </button>
  )
}

export function Editions(props: Props) {
  const { t, ru, project, net, motif, images, download, apply, close } = props
  const [state, set] = useState<Selection>(() => ({
    rows: project.editions ?? sample(project),
    index: project.activeEdition ?? 0,
  }))
  const initial = useRef(state.rows)
  const [previous, backup] = useState<Selection>()
  const { rows, index } = state
  const current = rows[index]
  const [paper, stock] = useState(props.paper)
  const [proof, preview] = useState(false)
  const [error, warn] = useState('')
  const [confirm, ask] = useState(false)
  const [progress, report] = useState<number | null>(null)
  const [kind, setKind] = useState<'pdf' | 'png'>('pdf')
  const [reading, read] = useState(false)
  const [status, tell] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  const controller = useRef<AbortController | null>(null)
  const printing = progress !== null
  const disabled = printing || reading || confirm
  const total = rows.reduce((n, r) => n + r.copies, 0)
  const pages = total * pageCount(net, paper)
  const labels = {
    title: t('Name', 'Название'),
    brand: t('Brand', 'Бренд'),
    sub: t('Subtitle', 'Подзаголовок'),
    note: t('Footer', 'Подпись'),
  }
  const palette = { paper: t('Paper', 'Бумага'), ink: t('Ink', 'Текст'), accent: t('Accent', 'Акцент') }
  const count = printBudget(net)
  const blocked =
    rows.length > count
      ? t(
          'For this size, print up to ' + count + ' designs at once.',
          'Для этого размера лимит вариантов в одном PDF — ' + count + '.',
        )
      : pages > maxSheets
        ? t(
            'Up to 72 sheets. Reduce copies or select larger paper.',
            'Максимум 72 листа. Уменьши тираж или выбери бумагу побольше.',
          )
        : ''
  const art = useMemo(
    () =>
      proof
        ? printArt(
            withLabels(project, current),
            net,
            motif,
            Math.min(5, 1000 / Math.max(net.width, net.height)),
            images,
          )
        : null,
    [current, net, motif, images, project, proof],
  )

  useLayoutEffect(() => {
    const el = dialog.current!
    const trigger = document.querySelector<HTMLButtonElement>('.editions-launch')
    el.showModal()
    el.querySelector('h2')?.focus({ preventScroll: true })
    return () => {
      controller.current?.abort()
      el.close()
      trigger?.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    const strip = tabs.current
    const target = strip?.children[index] as HTMLElement | undefined
    if (!strip || !target) return
    const active = target.getBoundingClientRect(),
      box = strip.getBoundingClientRect()
    if (active.x < box.x || active.right > box.right)
      strip.scrollLeft += active.x - box.x + (active.width - box.width) / 2
  }, [index, rows.length])

  function cancel() {
    if (controller.current) {
      controller.current.abort()
      return
    }
    if (reading) return
    if (confirm) {
      ask(false)
      return
    }
    if (initial.current !== rows) {
      ask(true)
      return
    }
    close()
  }
  function replace(value: Selection, remember = false) {
    if (remember) backup(state)
    set(value)
    warn('')
    tell('')
  }
  function patch(values: Partial<Edition>) {
    replace({ rows: rows.map((r, i) => (i === index ? { ...r, ...values } : r)), index })
  }
  function pick(i: number) {
    set({ ...state, index: (i + rows.length) % rows.length })
  }
  function move(delta: number) {
    const to = index + delta
    if (to < 0 || to >= rows.length) return
    const ordered = rows.slice()
    ordered.splice(index, 1)
    ordered.splice(to, 0, current)
    replace({ rows: ordered, index: to }, true)
  }
  function arrow(e: KeyboardEvent<HTMLDivElement>) {
    let to = index
    if (e.key === 'ArrowRight') to++
    else if (e.key === 'ArrowLeft') to--
    else if (e.key === 'Home') to = 0
    else if (e.key === 'End') to = rows.length - 1
    else return
    e.preventDefault()
    const at = (to + rows.length) % rows.length
    pick(at)
    const target = tabs.current?.children[at] as HTMLButtonElement | undefined
    target?.focus({ preventScroll: true })
  }
  function duplicate() {
    if (rows.length === maxEditions) return
    replace(
      {
        rows: [...rows.slice(0, index + 1), { ...current, copies: 1 }, ...rows.slice(index + 1)],
        index: index + 1,
      },
      true,
    )
  }
  async function upload(file: File) {
    read(true)
    warn('')
    tell('')
    try {
      if (file.size > csvBytes) throw Error(t('Choose a CSV up to 64 KB.', 'Выбери CSV до 64 КБ.'))
      let csv: string
      try {
        csv = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      } catch {
        throw Error(t('Save the file as UTF-8 CSV.', 'Сохрани CSV в кодировке UTF-8.'))
      }
      const incoming = parseCsv(csv, project, t)
      replace({ rows: incoming, index: 0 }, true)
      tell(t('CSV loaded', 'CSV открыт'))
    } catch (e) {
      warn((e as Error).message)
    } finally {
      read(false)
    }
  }
  async function print(mode: 'pdf' | 'png') {
    if (disabled || (mode === 'pdf' && blocked) || controller.current) return
    const task = new AbortController()
    controller.current = task
    setKind(mode)
    report(0)
    tell('')
    warn('')
    try {
      if (mode === 'png') {
        const png = await collection(props, rows, ru, task.signal, report)
        task.signal.throwIfAborted()
        download(png, 'Cartonist-collection.png')
        tell(t('Collection PNG ready', 'Коллекция в PNG готова'))
        return
      }
      const data = await editionsPdf(
        net,
        paper,
        rows.map((r) => ({
          copies: r.copies,
          artwork: () => printArt(withLabels(project, r), net, motif, printDensity, images),
        })),
        { signal: task.signal, report: (done) => report(done) },
      )
      if (!task.signal.aborted) {
        download(new Blob([data], { type: 'application/pdf' }), 'Cartonist-' + total + 'x-' + paper + '.pdf')
        tell(t('PDF ready · Print at 100%', 'PDF готов · Печатай при масштабе 100%'))
      }
    } catch {
      if (task.signal.aborted) tell(t('Export cancelled', 'Экспорт отменён'))
      else warn(t('Export failed. Try a smaller series.', 'Не удалось сохранить. Попробуй меньше вариантов.'))
    } finally {
      controller.current = null
      report(null)
    }
  }
  const saveCsv = (list: Edition[], suffix: string) =>
    download(new Blob([toCsv(list)], { type: 'text/csv;charset=utf-8' }), 'Cartonist-' + suffix + '.csv')
  const order =
    rows.length < 3
      ? rows.map((_, i) => i)
      : [(index + rows.length - 1) % rows.length, index, (index + 1) % rows.length]
  return (
    <dialog
      className="editions"
      ref={dialog}
      aria-labelledby="edition-title"
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) cancel()
      }}
    >
      <div className="edition-head">
        <h2 id="edition-title" tabIndex={-1}>
          {t('Editions', 'Тираж')}
        </h2>
        <div className="edition-data" inert={disabled}>
          <button onClick={() => saveCsv(sample(project), 'template')}>{t('Template', 'Образец')}</button>
          <button onClick={() => input.current?.click()}>
            <Upload />
            {t('Import CSV', 'Открыть CSV')}
          </button>
          <button onClick={() => saveCsv(rows, 'editions')}>
            <FileDown />
            {t('Save CSV', 'Скачать CSV')}
          </button>
          <input
            hidden
            ref={input}
            type="file"
            accept=".csv,.tsv,text/csv,text/tab-separated-values"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void upload(file)
              e.target.value = ''
            }}
          />
        </div>
        <button className="iconbtn" aria-label={t('Close', 'Закрыть')} onClick={cancel} disabled={reading}>
          <X />
        </button>
      </div>
      <div className="edition-content" inert={disabled}>
        <div className="edition-visual">
          <div
            className="edition-stage"
            style={{ backgroundColor: proof ? '#f0f1eb' : current.paper + '42' }}
          >
            <div className="edition-view">
              <div role="group" aria-label={t('Preview', 'Просмотр')}>
                <button aria-pressed={!proof} onClick={() => preview(false)}>
                  {t('Lineup', 'Серия')}
                </button>
                <button aria-pressed={proof} onClick={() => preview(true)}>
                  {t('Print layout', 'Раскладка')}
                </button>
              </div>
              <span>
                {project.w} × {project.d} × {project.h} {t('mm', 'мм')}
              </span>
              <button
                className="collection-save"
                aria-label={t('Download collection PNG', 'Скачать коллекцию в PNG')}
                title={t('Download collection PNG', 'Скачать коллекцию в PNG')}
                onClick={() => print('png')}
              >
                <Download />
                PNG
              </button>
            </div>
            {proof ? (
              <PaperProof net={net} art={art} paper={paper} onSelect={stock} ru={ru} disabled={disabled} />
            ) : (
              <div
                className="edition-shelf"
                role="group"
                aria-label={t('Box previews', 'Коробки')}
                onKeyDown={arrow}
              >
                {order.map((i, slot) => (
                  <button
                    key={i}
                    data-slot={slot}
                    aria-label={t('Select box ', 'Выбрать коробку ') + (i + 1) + ' · ' + rows[i].title}
                    aria-pressed={index === i}
                    onClick={() => pick(i)}
                  >
                    <EditionPreview source={props} edition={rows[i]} />
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="edition-nav">
            <div ref={tabs} onKeyDown={arrow} role="group" aria-label={t('Designs', 'Варианты')}>
              {rows.map((row, i) => (
                <button
                  key={i}
                  aria-pressed={i === index}
                  onClick={() => pick(i)}
                  aria-label={t('Design ', 'Вариант ') + (i + 1) + ' · ' + row.title + ' × ' + row.copies}
                >
                  <span style={{ background: row.paper, borderRightColor: row.ink }} />
                  {String(i + 1).padStart(2, '0')}
                </button>
              ))}
            </div>
            <button
              className="edition-clone"
              onClick={duplicate}
              disabled={rows.length === maxEditions}
              aria-label={t('Duplicate design', 'Скопировать вариант')}
              title={t('Duplicate design', 'Скопировать вариант')}
            >
              <Copy />
            </button>
          </div>
        </div>
        <div className="edition-inspector">
          <div className="row">
            <strong aria-live="polite">
              {t('Design ', 'Вариант ') + String(index + 1).padStart(2, '0')}
            </strong>
            <div className="edition-arrange">
              <button
                className="iconbtn"
                disabled={index === 0}
                onClick={() => move(-1)}
                aria-label={t('Move earlier in print order', 'Печатать на одну позицию раньше')}
                title={t('Print earlier', 'Напечатать раньше')}
              >
                <ArrowLeft />
              </button>
              <button
                className="iconbtn"
                disabled={index === rows.length - 1}
                onClick={() => move(1)}
                aria-label={t('Move later in print order', 'Печатать на одну позицию позже')}
                title={t('Print later', 'Напечатать позже')}
              >
                <ArrowRight />
              </button>
              {previous && (
                <button
                  className="iconbtn"
                  onClick={() => {
                    replace(previous)
                    backup(undefined)
                  }}
                  aria-label={t('Restore previous list', 'Вернуть предыдущий список')}
                  title={t('Restore previous list', 'Вернуть предыдущий список')}
                >
                  <RotateCcw />
                </button>
              )}
              <button
                className="iconbtn"
                disabled={rows.length === 1}
                onClick={() =>
                  replace(
                    { rows: rows.filter((_, i) => i !== index), index: Math.min(rows.length - 2, index) },
                    true,
                  )
                }
                aria-label={t('Delete design', 'Удалить вариант')}
                title={t('Delete design', 'Удалить вариант')}
              >
                <Trash2 />
              </button>
            </div>
          </div>
          <div className="edition-fields">
            {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
              <label key={k}>
                {labels[k]}
                <input
                  maxLength={textLimits[k]}
                  value={current[k]}
                  onChange={(e) => patch({ [k]: e.target.value.replace(/[\u0000-\u001f]/g, '') })}
                />
              </label>
            ))}
          </div>
          <div className="palette">
            {colors.map((k) => (
              <label key={k}>
                <span style={{ background: current[k] }} />
                <input type="color" value={current[k]} onChange={(e) => patch({ [k]: e.target.value })} />
                {palette[k]}
              </label>
            ))}
          </div>
          {project.panels && (
            <p>
              {t(
                'Panel images stay on all boxes and can cover the text.',
                'Картинки на деталях общие для всех коробок и могут закрывать текст.',
              )}
            </p>
          )}
          <div className="edition-qty">
            <b>{t('Copies', 'Экземпляры')}</b>
            <div>
              <button
                disabled={current.copies === 1}
                aria-label={t('One fewer', 'На один меньше')}
                onClick={() => patch({ copies: current.copies - 1 })}
              >
                <Minus />
              </button>
              <output>{current.copies}</output>
              <button
                disabled={current.copies === maxCopies}
                aria-label={t('One more', 'На один больше')}
                onClick={() => patch({ copies: current.copies + 1 })}
              >
                <Plus />
              </button>
            </div>
          </div>
          <button
            className="edition-save"
            onClick={() =>
              apply({ ...withLabels(project, current), editions: rows, activeEdition: index }, paper)
            }
          >
            <Check />
            {t('Save & apply design', 'Сохранить и применить')}
          </button>
          <p>
            {t(
              'All designs stay in the project. This one opens in the editor.',
              'В проекте останется весь тираж, в редакторе откроется выбранная коробка.',
            )}
          </p>
        </div>
      </div>
      <div className="edition-footer">
        {confirm ? (
          <div className="edition-confirm" role="alert">
            <strong>{t('Discard changes to this series?', 'Сбросить правки тиража?')}</strong>
            <button autoFocus onClick={() => ask(false)}>
              {t('Keep editing', 'Продолжить')}
            </button>
            <button className="primary" onClick={close}>
              {t('Discard', 'Сбросить')}
            </button>
          </div>
        ) : printing ? (
          <div className="edition-progress" role="status">
            <Printer />
            {kind === 'pdf' ? t('Printing PDF', 'Сборка PDF') : t('Rendering PNG', 'Сборка PNG')} · {progress}{' '}
            / {rows.length}
            <progress value={progress} max={rows.length} />
            <button autoFocus onClick={cancel}>
              {t('Cancel', 'Отмена')}
            </button>
          </div>
        ) : (
          <>
            {(error || blocked || status || reading) && (
              <p className="edition-message" role={error || blocked ? 'alert' : 'status'}>
                {error || blocked || (reading ? t('Opening CSV…', 'Читаем CSV…') : status)}
              </p>
            )}
            <div className="edition-totals" aria-live="polite">
              <span>
                {t('Boxes', 'Коробок')} <strong>{total}</strong>
              </span>
              <span>
                {t('Sheets', 'Листов')} <strong>{pages}</strong>
              </span>
            </div>
            <select
              aria-label={t('Paper size', 'Формат бумаги')}
              value={paper}
              disabled={disabled}
              onChange={(e) => stock(e.target.value as Paper)}
            >
              <option>A4</option>
              <option>A3</option>
              <option>Letter</option>
            </select>
            <button className="primary" onClick={() => print('pdf')} disabled={disabled || !!blocked}>
              <Download />
              {t('Download PDF', 'Скачать PDF')}
            </button>
          </>
        )}
      </div>
    </dialog>
  )
}
