import { test, expect } from '@playwright/test'

test('preflight opens the printed side and recalculates before export', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('./')
  await page.locator('.edit-panels').click()
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 380
    canvas.height = 625
    canvas.getContext('2d')!.fillRect(0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png').split(',')[1]!
  })
  await page.locator('dialog input[type=file]').setInputFiles({
    name: 'front.png',
    mimeType: 'image/png',
    buffer: Buffer.from(data, 'base64'),
  })
  await expect(button('Replace image')).toBeEnabled()
  await button('Apply').click()
  await button('Check print quality').click()
  const front = page.locator('[data-quality=front]')
  await expect(front).toContainText('127 ppi')
  await expect(page.locator('.quality-detail')).toContainText('898 × 1477 px')
  await page.locator('.quality-edit').click()
  await expect(page.getByRole('combobox', { name: 'Panel', exact: true })).toHaveValue('front')
  await page.locator('.zoom-row input').press('Home')
  await button('Apply').click()
  await expect(front).toContainText('300 ppi')
  await button('Continue to export').click()
  await expect(button('Download')).toBeEnabled()
  await page.getByRole('dialog').getByRole('button', { name: 'Check print quality' }).click()
  await expect(front).toContainText('300 ppi')
})
