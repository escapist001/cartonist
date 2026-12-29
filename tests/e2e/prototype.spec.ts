import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('fitting shows the reduced dimensions in advance and undo restores the two sheets', async ({ page }) => {
  await page.goto('./')
  const fit = page.getByRole('button', { name: /Fit to one A4/ })
  const measurements = await fit.locator('small').innerText()
  await fit.click()
  await expect(page.getByText('1 × A4', { exact: true })).toBeVisible()
  const numbers = await page
    .getByRole('spinbutton')
    .evaluateAll((fields) => fields.map((f) => (f as HTMLInputElement).value))
  expect(numbers.join(' × ') + ' mm').toBe(measurements)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.getByText('2 × A4', { exact: true })).toBeVisible()
})
test('an uploaded motif can travel by file without appearing in a link', async ({ page }) => {
  await page.goto('./')
  await page.locator('input[accept^="image"]').setInputFiles('public/yuzu.png')
  await expect(page.getByRole('button', { name: 'Remove image' })).toBeVisible()
  await page.getByRole('button', { name: 'Share' }).click()
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveCount(0)
  await page.getByRole('button', { name: 'Project file' }).click()
  const event = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download' }).click()
  const file = await event
  const json = JSON.parse(await readFile(await file.path(), 'utf8'))
  expect(json.image).toMatch(/^data:image\//)
  expect(page.url()).not.toContain('base64')
})
