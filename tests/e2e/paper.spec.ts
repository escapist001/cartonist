import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const plan = (page: Page) => page.locator('dialog svg[data-print-plan]')

async function checkPlan(page: Page, paper: string, pages: number) {
  await expect(button(page, `Tiled ${paper} PDF`)).toHaveAttribute('aria-pressed', 'true')
  for (const size of ['A4', 'A3', 'Letter']) {
    await expect(button(page, size)).toHaveAttribute('aria-pressed', String(size === paper))
  }
  await expect(plan(page)).toBeVisible()
  await expect(plan(page)).toHaveAttribute('data-pages', String(pages))
}

async function projectUrl(page: Page) {
  await button(page, 'Share').click()
  const url = await page.getByRole('textbox', { name: 'Project URL' }).inputValue()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  return url
}

test('the Yuzu print plan matches the physical size and orientation of every PDF page', async ({ page }) => {
  await page.goto('./')
  const original = await projectUrl(page)
  // Независимые размеры бумаги в миллиметрах. Развёртка 252 × 247 мм
  // помещается на двух листах Letter только в альбомной ориентации.
  for (const [paper, pages, width, height] of [
    ['A4', 2, 210, 297],
    ['A3', 1, 297, 420],
    ['Letter', 2, 279.4, 215.9],
  ] as const) {
    await button(page, 'Export').click()
    if (paper !== 'A4') await button(page, paper).click()
    await checkPlan(page, paper, pages)
    await page.getByRole('checkbox', { name: 'Include artwork' }).uncheck()
    const pending = page.waitForEvent('download')
    await button(page, 'Download').click()
    const pdf = await PDFDocument.load(await readFile(await (await pending).path()))
    expect(pdf.getPageCount()).toBe(pages)
    for (const sheet of pdf.getPages()) {
      expect((sheet.getWidth() * 25.4) / 72).toBeCloseTo(width, 2)
      expect((sheet.getHeight() * 25.4) / 72).toBeCloseTo(height, 2)
      expect(sheet.getRotation().angle % 180).toBe(0)
    }
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await projectUrl(page)).toBe(original)
  }
  await expect(button(page, 'Undo')).toBeDisabled()
})

test.describe('print preview on a phone', () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true })

  test('changing paper updates the plan without adding a box edit to history', async ({ page }) => {
    await page.goto('./')
    const width = page.getByRole('spinbutton', { name: 'Width' })
    await width.fill('118')
    await width.press('Enter')
    await button(page, 'Export').tap()
    await checkPlan(page, 'A4', 2)
    for (const [paper, pages] of [
      ['Letter', 4],
      ['A3', 1],
      ['A4', 2],
    ] as const) {
      await button(page, paper).tap()
      await checkPlan(page, paper, pages)
      const dialog = page.getByRole('dialog')
      expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
    }
    await button(page, 'Single PDF').tap()
    await expect(plan(page)).toBeHidden()
    await button(page, 'Close / Закрыть').tap()
    await expect(width).toHaveValue('118')
    await button(page, 'Undo').tap()
    await expect(width).toHaveValue('76')
  })
})
