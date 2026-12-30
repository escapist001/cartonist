import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import { parseCsv } from '../../src/editions.ts'
import { start } from '../../src/project.ts'
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
test('a direct link opens once and keeps the URL fragment and local draft separate', async ({
  page,
  context,
}) => {
  await page.goto('./')
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await btn(page, 'Share').click()
  const link = new URL(await page.getByLabel('Project URL').inputValue())
  await page.keyboard.press('Escape')
  await page.getByLabel('Name', { exact: true }).fill('My draft')
  await expect(page.locator('.status')).toContainText('Saved locally')
  link.searchParams.set('view', 'editions')
  link.searchParams.set('lang', 'ru')
  await context.setOffline(true)
  await page.goto(link.href)
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('Yuzu')
  await page.keyboard.press('Escape')
  link.searchParams.delete('view')
  await expect(page).toHaveURL(link.href)
  await expect(dialog).toHaveCount(0)
  await page.goto('./?view=editions')
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('My draft')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(btn(page, 'Undo')).toBeDisabled()
})
async function download(page: Page, name: string) {
  const event = page.waitForEvent('download')
  await btn(page, name).click()
  return readFile(await (await event).path())
}
test('import a series, inspect its sheets, export a collection, apply and undo', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto('./')
  const launch = page.locator('.editions-launch')
  await launch.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('.edition-shelf canvas')).toHaveCount(3)
  const template = await download(page, 'Template')
  expect(parseCsv(template.toString(), start)).toHaveLength(3)
  const upload = (data: string) =>
    dialog
      .locator('input[type=file]')
      .setInputFiles({ name: 'series.csv', mimeType: 'text/csv', buffer: Buffer.from(data) })
  await upload('title,copies\nTea,90')
  await expect(dialog.getByRole('alert')).toContainText('Row 2')
  await expect(dialog.locator('.edition-shelf canvas')).toHaveCount(3)
  await upload('title;paper;copies\nМята;#005517;2\nApricot;#ffda88;1')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await expect(dialog.locator('.edition-totals strong')).toHaveText(['3', '6'])
  await btn(page, 'Print layout').click()
  const plan = dialog.locator('[data-print-plan]')
  await expect(plan).toHaveAttribute('data-pages', '2')
  await btn(page, 'A3').click()
  await expect(plan).toHaveAttribute('data-pages', '1')
  await expect(dialog.locator('.edition-totals strong')).toHaveText(['3', '3'])
  await btn(page, 'Lineup').click()
  await dialog.locator('.edition-nav button').first().press('ArrowRight')
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('Apricot')
  await dialog.getByLabel('Name', { exact: true }).fill('Spring')
  await btn(page, 'One more').click()
  await btn(page, 'Move earlier in print order').click()
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('Spring')
  const moved = await download(page, 'Save CSV')
  expect(parseCsv(moved.toString(), start).map((r) => r.title)).toEqual(['Spring', 'Мята'])
  await btn(page, 'Move later in print order').click()
  const csv = await download(page, 'Save CSV')
  expect(parseCsv(csv.toString(), start).map((r) => [r.title, r.copies])).toEqual([
    ['Мята', 2],
    ['Spring', 2],
  ])
  const pdf = await PDFDocument.load(await download(page, 'Download PDF'))
  expect(pdf.getPageCount()).toBe(4)
  for (const sheet of pdf.getPages()) {
    expect((sheet.getWidth() * 25.4) / 72).toBeCloseTo(297, 3)
    expect((sheet.getHeight() * 25.4) / 72).toBeCloseTo(420, 3)
  }
  const png = await download(page, 'Download collection PNG')
  expect(png.toString('ascii', 1, 4)).toBe('PNG')
  expect(png.readUInt32BE(16)).toBe(2880)
  await btn(page, 'Save & apply design').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Spring')
  await btn(page, 'Undo').click()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Yuzu')
  await btn(page, 'Redo').click()
  await expect(page.locator('.status')).toContainText('Saved locally')
  await page.reload()
  await launch.click()
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('Spring')
  await expect(dialog.locator('.edition-totals strong').first()).toHaveText('4')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(launch).toBeFocused()
  expect(errors).toEqual([])
})

test('retain panel images in a series and cancel a large export', async ({ page }) => {
  await page.goto('./')
  await page.locator('.edit-panels').click()
  await page.getByRole('combobox', { name: 'Panel' }).selectOption('front')
  const pixels = await page.evaluate(() => {
    const c = document.createElement('canvas')
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#ff00ff'
    ctx.fillRect(0, 0, c.width, c.height)
    return c.toDataURL().split(',')[1]!
  })
  await page
    .locator('dialog input[type=file]')
    .setInputFiles({ name: 'face.png', mimeType: 'image/png', buffer: Buffer.from(pixels, 'base64') })
  await expect(btn(page, 'Replace image')).toBeEnabled()
  await btn(page, 'Apply').click()
  await page.locator('.editions-launch').click()
  await expect(page.locator('.edition-inspector')).toContainText('Panel images')
  const canvases = page.locator('.edition-shelf canvas')
  await expect(canvases).toHaveCount(3)
  const pink = await canvases.evaluateAll((nodes) =>
    nodes.every((el) => {
      const c = el as HTMLCanvasElement
      const [r, g, b] = c.getContext('2d')!.getImageData(c.width / 2, c.height / 2, 1, 1).data
      return r > 200 && g < 35 && b > 200
    }),
  )
  expect(pink).toBe(true)
  await btn(page, 'Download PDF').click()
  await btn(page, 'Cancel').click()
  await expect(page.locator('.edition-message')).toContainText('Export cancelled')
  await btn(page, 'Save & apply design').click()
  await expect(page.locator('.edit-panels')).toContainText('1 / 13')
})

test.describe('mobile editions', () => {
  test.use({
    viewport: { width: 320, height: 680 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
    locale: 'ru-RU',
  })
  test('duplicate, delete, recover and discard on a phone', async ({ page }) => {
    await page.goto('./')
    await page.locator('.editions-launch').tap()
    await btn(page, 'Скопировать вариант').tap()
    await expect(page.locator('.edition-totals strong')).toHaveText(['4', '8'])
    await btn(page, 'Удалить вариант').tap()
    await expect(page.locator('.edition-totals strong')).toHaveText(['3', '6'])
    await btn(page, 'Вернуть предыдущий список').tap()
    await expect(page.locator('.edition-totals strong')).toHaveText(['4', '8'])
    const modal = page.getByRole('dialog')
    expect(await modal.evaluate((el) => el.clientWidth >= el.scrollWidth)).toBe(true)
    await btn(page, 'Закрыть').tap()
    await btn(page, 'Сбросить').tap()
    await expect(modal).toHaveCount(0)
    await expect(btn(page, 'Отменить')).toBeDisabled()
  })
})
