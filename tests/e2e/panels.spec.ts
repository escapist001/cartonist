import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'

const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
test('a saved panel and PDF export work after an offline restart', async ({ page, context }) => {
  await page.goto('./')
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await page.locator('.edit-panels').click()
  await page.locator('dialog input[type=file]').setInputFiles(await picture(page, 1))
  await expect(btn(page, 'Replace image')).toBeEnabled()
  await btn(page, 'Apply').click()
  await expect(page.locator('.status')).toContainText('Saved locally')
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('.edit-panels')).toContainText('1 / 13')
  const file = await download(page, 'Single PDF')
  expect((await PDFDocument.load(file)).getPageCount()).toBe(1)
})
async function picture(page: Page, index: number) {
  // Каждая деталь получает собственный цвет. Перепутанные привязки видны в SVG.
  const data = await page.evaluate((i) => {
    const canvas = document.createElement('canvas')
    canvas.width = 85
    canvas.height = 120
    const c = canvas.getContext('2d')!
    c.fillStyle = 'rgb(' + (35 + i * 14) + ',72,107)'
    c.fillRect(0, 0, 85, 120)
    c.fillStyle = '#ffbc00'
    c.fillRect(0, 0, 23, 17)
    return canvas.toDataURL('image/png').split(',')[1]!
  }, index)
  return { name: 'panel-' + index + '.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') }
}
async function download(page: Page, format: string) {
  await btn(page, 'Export').click()
  await btn(page, format).click()
  const pending = page.waitForEvent('download')
  await btn(page, 'Download').click()
  return readFile(await (await pending).path())
}
test('thirteen individual prints survive autosave, file transfer and export', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('./')
  await page.locator('.edit-panels').click()
  const select = page.getByRole('combobox', { name: 'Panel' })
  const ids = await select
    .locator('option')
    .evaluateAll((nodes) => nodes.map((el) => (el as HTMLOptionElement).value))
  expect(ids.length).toBe(13)
  for (const [index, id] of ids.entries()) {
    await select.selectOption(id)
    await page.locator('dialog input[type=file]').setInputFiles(await picture(page, index))
    await expect(btn(page, 'Replace image')).toBeEnabled()
    await expect(page.locator('.map-row b')).toHaveText(index + 1 + ' / 13')
  }
  await btn(page, 'Apply').click()
  await expect(page.locator('.status')).toContainText('Saved locally')
  await page.reload()
  await expect(page.locator('.edit-panels')).toContainText('13 / 13')
  await btn(page, 'Share').click()
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveCount(0)
  await page.keyboard.press('Escape')
  const project = await download(page, 'Project file')
  const data = JSON.parse(project.toString())
  expect(data.version).toBe(2)
  expect(new Set(ids.map((id) => data.panels[id].src)).size).toBe(13)
  expect(page.url()).not.toContain('base64')
  await page.locator('.edit-panels').click()
  await btn(page, 'Remove panel image').click()
  await btn(page, 'Apply').click()
  await expect(page.locator('.edit-panels')).toContainText('12 / 13')
  await page
    .locator('input[accept=".json"]')
    .setInputFiles({ name: 'new.carton.json', mimeType: 'application/json', buffer: project })
  await expect(page.locator('.edit-panels')).toContainText('13 / 13')
  const svg = (await download(page, 'SVG')).toString()
  const reds = await page.evaluate(
    async ({ svg, ids }) => {
      const xml = new DOMParser().parseFromString(svg, 'image/svg+xml')
      return Promise.all(
        ids.map(async (id) => {
          const img = new Image()
          img.src = xml.getElementById(id)!.getAttribute('xlink:href')!
          await img.decode()
          const element = document.createElement('canvas')
          const c = element.getContext('2d')!
          c.drawImage(img, -Math.floor(img.width / 2), -Math.floor(img.height / 2))
          return c.getImageData(0, 0, 1, 1).data[0]
        }),
      )
    },
    { svg, ids },
  )
  expect(reds).toEqual(ids.map((_, i) => 35 + 14 * i))
  const pdf = await PDFDocument.load(await download(page, 'Tiled A4 PDF'))
  expect(pdf.getPageCount()).toBe(2)
  expect(errors).toEqual([])
})

test('drag, keyboard nudge, copy, rotate, cancel and undo keep the right panel', async ({ page }) => {
  await page.goto('./')
  await btn(page, 'Dieline').click()
  await expect(page.locator('.panel-links')).toBeVisible()
  expect(await page.locator('.sheet img').boundingBox()).toEqual(
    await page.locator('.panel-links').boundingBox(),
  )
  await page.locator('.panel-links [data-face=back]').click()
  const select = page.getByRole('combobox')
  await expect(select).toHaveValue('back')
  const file = page.locator('dialog input[type=file]')
  await file.setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('bad') })
  await expect(page.getByRole('alert')).toBeVisible()
  await file.setInputFiles(await picture(page, 2))
  await btn(page, 'Fit').click()
  await btn(page, 'Rotate 90°').click()
  await page.locator('.zoom-row input').press('ArrowRight')
  await page.getByRole('checkbox').check()
  const crop = page.locator('.crop-inner canvas')
  const box = (await crop.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.64, box.y + box.height * 0.52, { steps: 5 })
  await page.mouse.up()
  await crop.press('ArrowDown')
  await btn(page, 'Copy').click()
  await page.locator('dialog [data-face="topLip"]').press('Enter')
  await btn(page, 'Paste here').click()
  await btn(page, 'Apply').click()
  await expect(page.locator('.edit-panels')).toContainText('2 / 13')
  await btn(page, 'Undo').click()
  await expect(page.locator('.edit-panels')).toContainText('0 / 13')
  await btn(page, 'Redo').click()
  await page.locator('.edit-panels').click()
  await select.selectOption('back')
  await btn(page, 'Remove panel image').click()
  await btn(page, 'Cancel').click()
  const { panels } = JSON.parse((await download(page, 'Project file')).toString())
  expect(panels.back).toEqual(panels.topLip)
  expect(panels.back).toMatchObject({ rotation: 90, fit: 'contain', zoom: 1.01, background: 'design' })
  expect(panels.back.x).toBeGreaterThan(12)
  expect(panels.back.y).toBeGreaterThan(2)
})

test('resuming a fold beyond its midpoint preserves direction', async ({ page }) => {
  await page.goto('./')
  const slider = page.getByRole('slider', { name: 'Fold', exact: true })
  await btn(page, 'Animate folds').click()
  await page.waitForFunction(
    () => Number(document.querySelector<HTMLInputElement>('.scrubber input')?.value) < 48,
  )
  await btn(page, 'Pause').click()
  expect(Number(await slider.inputValue())).toBeLessThan(50)
  await btn(page, 'Animate folds').click()
  await expect(slider).toHaveValue('0')
})

test('an in-flight project import protects the draft until it can be undone', async ({ page }) => {
  await page.goto('./')
  const file = await download(page, 'Project file')
  await btn(page, 'Orbit').click()
  await page.evaluate(() => {
    const original = File.prototype.text
    File.prototype.text = async function () {
      await new Promise<void>((resolve) =>
        window.addEventListener('read-ready', () => resolve(), { once: true }),
      )
      return original.call(this)
    }
  })
  await page
    .locator('input[accept=".json"]')
    .setInputFiles({ name: 'sample.json', mimeType: 'application/json', buffer: file })
  await expect(page.locator('main')).toHaveAttribute('inert', '')
  await expect(page.locator('.head-actions')).toHaveAttribute('inert', '')
  await page.evaluate(() => window.dispatchEvent(new Event('read-ready')))
  await expect(btn(page, 'Yuzu')).toHaveAttribute('aria-pressed', 'true')
  await btn(page, 'Undo').click()
  await expect(btn(page, 'Orbit')).toHaveAttribute('aria-pressed', 'true')
})
test('on a phone the editor fits, focuses and commits an image on a flap', async ({ browser, baseURL }) => {
  const page = await browser.newPage({
    baseURL,
    locale: 'ru-RU',
    viewport: { width: 320, height: 640 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  })
  try {
    await page.goto('./')
    await page.locator('.edit-panels').tap()
    await page.getByRole('combobox').selectOption('bottomRight')
    await page.locator('dialog input[type=file]').setInputFiles(await picture(page, 3))
    await btn(page, 'Вписать').tap()
    await btn(page, 'Повернуть на 90°').tap()
    expect(await page.locator('dialog').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
    await btn(page, 'Применить').tap()
    await expect(page.locator('.edit-panels')).toContainText('1 / 13')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  } finally {
    await page.close()
  }
})
