import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const title = (page: Page) => page.getByRole('textbox', { name: 'Name', exact: true })

async function dimension(page: Page, name: string, value: string) {
  const field = page.getByRole('spinbutton', { name })
  await field.fill(value)
  await field.press('Enter')
  await expect(field).toHaveValue(value)
}

async function download(page: Page, format: string, extension: string, outline = false) {
  await button(page, 'Export').click()
  await button(page, format).click()
  if (outline) await page.getByRole('checkbox', { name: 'Include artwork' }).uncheck()
  const pending = page.waitForEvent('download')
  await button(page, 'Download').click()
  const file = await pending
  expect(file.suggestedFilename().endsWith(extension)).toBe(true)
  const data = await readFile(await file.path())
  await expect(page.getByRole('dialog')).toHaveCount(0)
  return data
}

test('dimensions survive template changes, history and reload', async ({ page }) => {
  await page.goto('./')
  await dimension(page, 'Width', '92')
  await dimension(page, 'Depth', '33')
  await dimension(page, 'Height', '111')
  await page.getByRole('button', { name: /Orbit/ }).click()
  await expect(title(page)).toHaveValue('Orbit')
  await button(page, 'Undo').click()
  await expect(title(page)).toHaveValue('Yuzu')
  await button(page, 'Redo').click()
  await expect(title(page)).toHaveValue('Orbit')
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('cartonist.draft.1') || '{}')))
    .toMatchObject({ title: 'Orbit', w: 92, d: 33, h: 111 })
  await page.reload()
  await expect(title(page)).toHaveValue('Orbit')
  for (const [name, value] of [
    ['Width', '92'],
    ['Depth', '33'],
    ['Height', '111'],
  ]) {
    await expect(page.getByRole('spinbutton', { name })).toHaveValue(value)
  }
})

test('a shared carton opens as a separate editable copy in another browser context', async ({
  page,
  browser,
}) => {
  await page.goto('./')
  await dimension(page, 'Depth', '62')
  await title(page).fill('Лимон & Yuzu')
  await button(page, 'Share').click()
  const url = await page.getByRole('textbox', { name: 'Project URL' }).inputValue()
  expect(url).toMatch(/#c1\./)
  const receiver = await browser.newContext({ locale: 'en-US' })
  try {
    const copy = await receiver.newPage()
    await copy.goto(url)
    await expect(title(copy)).toHaveValue('Лимон & Yuzu')
    await expect(copy.getByRole('spinbutton', { name: 'Depth' })).toHaveValue('62')
    await title(copy).fill('Another carton')
    await expect(copy).toHaveURL(url.split('#')[0])
    await page.keyboard.press('Escape')
    await expect(title(page)).toHaveValue('Лимон & Yuzu')
  } finally {
    await receiver.close()
  }
})

test('3D folds, reset, focus and a printable dieline use the same model', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('./')
  await expect(button(page, 'Animate folds')).toBeEnabled()
  await expect(page.locator('.scene .loading')).toHaveCount(0)
  const fold = page.getByRole('slider', { name: 'Fold', exact: true })
  await button(page, 'Unfold').click()
  await expect(fold).toHaveValue('0')
  await button(page, 'Fold up').click()
  await expect(fold).toHaveValue('100')
  await fold.press('ArrowLeft')
  await expect(fold).toHaveValue('99')
  await button(page, 'Reset view').click()
  await expect(fold).toHaveValue('100')
  await button(page, 'Focus mode').click()
  await expect(button(page, 'Exit focus')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(button(page, 'Focus mode')).toBeVisible()
  await button(page, 'Dieline').click()
  const net = page.getByRole('img', { name: 'Dieline' })
  await expect(net).toBeVisible()
  await expect.poll(() => net.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  await expect(page.locator('.sheet .key')).toContainText('Cut')
  await button(page, '3D').click()
  await expect(page.locator('.scene canvas')).toBeVisible()
  await expect(net).toHaveCount(0)
  expect(errors).toEqual([])
})

test('vector outlines and tiled PDF download as printable files', async ({ page }) => {
  await page.goto('./')
  const svg = (await download(page, 'SVG', '.svg', true)).toString()
  expect(svg).toContain('<svg')
  expect(svg).toContain('stroke-dasharray')
  expect(svg).not.toContain('<image')
  const pdf = await download(page, 'Tiled A4 PDF', '-a4.pdf', true)
  expect(pdf.toString('ascii', 0, 5)).toBe('%PDF-')
  expect(pdf.toString('ascii', -16 + pdf.length)).toContain('%%EOF')
})

test('PNG captures a 3D view and the project file restores its text after editing', async ({ page }) => {
  await page.goto('./')
  await expect(button(page, 'Animate folds')).toBeEnabled()
  await expect(page.locator('.scene .loading')).toHaveCount(0)
  const png = await download(page, 'PNG', '.png')
  expect(png.toString('hex', 0, 8)).toBe('89504e470d0a1a0a')
  expect(png.readUInt32BE(16)).toBeGreaterThan(100)
  expect(png.readUInt32BE(20)).toBeGreaterThan(100)
  await title(page).fill('Citrus')
  const project = await download(page, 'Project file', '.carton.json')
  expect(JSON.parse(project.toString())).toMatchObject({ title: 'Citrus', version: 1 })
  await title(page).fill('Other')
  await page.locator('input[accept=".json"]').setInputFiles({
    name: 'Citrus.carton.json',
    mimeType: 'application/json',
    buffer: project,
  })
  await expect(title(page)).toHaveValue('Citrus')
  await button(page, 'Undo').click()
  await expect(title(page)).toHaveValue('Other')
})

test.describe('Russian touch controls', () => {
  test.use({
    locale: 'ru-RU',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  })

  test('a reduced-motion tap toggles the fold without running an animation', async ({ page }) => {
    await page.goto('./')
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru')
    const play = button(page, 'Анимация сгибов')
    await expect(play).toBeEnabled()
    await play.tap()
    await expect(page.getByRole('slider', { name: 'Сгиб', exact: true })).toHaveValue('0')
    await expect(button(page, 'Пауза')).toHaveCount(0)
    await play.tap()
    await expect(page.getByRole('slider', { name: 'Сгиб', exact: true })).toHaveValue('100')
    await button(page, 'Развёртка').tap()
    await expect(page.getByRole('img', { name: 'Развёртка' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })
})
