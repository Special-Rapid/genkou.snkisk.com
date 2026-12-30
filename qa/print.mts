import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, type Page, type Locator } from 'playwright'
import { inspect, type Sheet } from './inspect.mts'

function requiredAt<T>(items: readonly T[], index: number): T {
  const item = items[index]
  if (item === undefined) throw new RangeError('Missing item at index ' + index)
  return item
}

const output = 'output/pdf'
const origin = 'https://paper.invalid'
const cases = [
  ['a4', 'vertical', 'landscape'],
  ['a4', 'horizontal', 'portrait'],
  ['b5', 'vertical', 'portrait'],
  ['b5', 'horizontal', 'landscape'],
] as const
const start = '春の朝、川辺で「空」を見る。🌸♪＆A7★『青』コーヒー…'
const text = start + '木'.repeat(399 - Array.from(start).length) + '終始◇魚🟠？'
const positions: { value: string; offset: number }[] = []
let offset = 0
for (const value of text) {
  positions.push({ value, offset })
  offset += value.length
}
assert.equal(positions[399]?.value, '終')
assert.equal(positions[400]?.value, '始')

async function localPage(page: Page, problems: string[]) {
  page.on('pageerror', (error) => problems.push(error.message.slice(0, 120)))
  await page.context().route('**/*', async (route) => {
    const u = new URL(route.request().url())
    if (u.origin === origin) {
      if (['/status/widget-1.1.0.js', '/status/widget-1.0.0.js', '/status/widget-1.0.0.css'].includes(u.pathname))
        return route.fulfill({ path: 'dist' + u.pathname })
      if (['/', '/ja/'].includes(u.pathname)) return route.fulfill({ path: 'dist/index.html' })
      if (/^\/(?:assets\/[\w.-]+\.(?:js|css)|favicon\.ico|site\.webmanifest)$/.test(u.pathname))
        return route.fulfill({ path: 'dist' + u.pathname })
    }
    if (u.href === 'https://status.snkisk.com/widget/v1.json' && route.request().method() === 'GET' &&
        !route.request().headers()['referer'] && !route.request().headers()['cookie']) return route.abort()
    if (u.origin === 'https://images.snkisk.com' && u.pathname.startsWith('/genkou.snkisk.com/'))
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"/>',
      })
    problems.push('Unrecognized request for ' + u.host + u.pathname)
    return route.abort()
  })
  await page.goto(origin + '/ja/')
}

async function input(page: Page) {
  const box = page.locator('#source-text')
  await box.fill(text)
  await page.locator('.paper').nth(1).waitFor()
  await page.waitForFunction(() => localStorage.getItem('kantan:source-text')?.includes('終始'))
  await page.evaluate(() => localStorage.setItem('kantan:theme', 'not-a-theme'))
  await page.reload()
  await page.waitForFunction(() => localStorage.getItem('kantan:theme') === 'system')
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
  assert.equal(await page.evaluate(() => localStorage.getItem('kantan:theme')), 'system')
  assert.equal(await box.inputValue(), text)
  assert.equal(new URL(page.url()).hash, '')
  for (const [letter, button] of [
    ['A', '右向き'],
    ['7', '左向き'],
  ] as const) {
    await box.scrollIntoViewIfNeeded()
    await box.focus()
    await box.evaluate((el: HTMLTextAreaElement, i) => {
      el.setSelectionRange(i, i)
      el.scrollTop = 0
    }, text.indexOf(letter))
    await page.keyboard.press('Shift+ArrowRight')
    assert.equal(
      await box.evaluate((el: HTMLTextAreaElement) =>
        el.value.slice(el.selectionStart, el.selectionEnd),
      ),
      letter,
    )
    await page.getByRole('toolbar').getByRole('button', { name: button }).click()
  }
  await page.waitForFunction(() => localStorage.getItem('genkou:document')?.includes('"left"'))
  await page.reload()
  assert.equal(await box.inputValue(), text)
  await page.locator('.optional-settings summary').click()
  await page.getByRole('checkbox', { name: '行頭に空白のない段落を字下げ' }).uncheck()
  await page.getByRole('checkbox', { name: /genkou\.snkisk\.com/ }).check()
  await page.locator('#composition').selectOption('20x20')
  await page
    .locator('.detail-grid select')
    .filter({ has: page.locator('option[value="narrow"]') })
    .selectOption('standard')
}

async function capture(paper: Locator, number: number, vertical: boolean, path: string) {
  await paper.scrollIntoViewIfNeeded()
  const sheet = await paper.evaluate(async (el) => {
    await document.fonts.ready
    await new Promise<void>((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => done())),
    )
    const p = el.getBoundingClientRect()
    const bounds = (n: Element) => {
      const r = n.getBoundingClientRect()
      return {
        x: (r.x - p.x) / p.width,
        y: (r.y - p.y) / p.height,
        w: r.width / p.width,
        h: r.height / p.height,
      }
    }
    const get = (selector: string) => {
      const n = el.querySelector(selector)
      if (!n) throw new Error('Missing ' + selector)
      return bounds(n)
    }
    return {
      frame: get('.manuscript-grid-frame'),
      grid: get('.manuscript-grid'),
      mark: get('.service-mark'),
      cells: Array.from(el.querySelectorAll('.manuscript-cell'), (cell) => ({
        ...bounds(cell),
        value: cell.textContent ?? '',
        offset: cell.getAttribute('data-source-start'),
      })),
    }
  })
  assert.equal(sheet.cells.length, 400)
  const { frame, grid, mark } = sheet
  for (const [n, expected] of [
    [frame.x, 0.1],
    [frame.y, 0.1],
    [frame.w, 0.8],
    [frame.h, 0.8],
  ] as const)
    assert.ok(Math.abs(n - expected) < 0.003, 'Unexpected paper margin ' + n)
  assert.ok(
    grid.x >= frame.x - 0.003 &&
      grid.x + grid.w <= frame.x + frame.w + 0.003 &&
      grid.y >= frame.y - 0.003 &&
      grid.y + grid.h <= frame.y + frame.h + 0.003,
  )
  assert.ok(mark.x >= 0 && mark.y >= grid.y + grid.h - 0.002 && mark.y + mark.h <= 1.002)
  sheet.cells.sort((a, b) => (Math.abs(a.y - b.y) > 0.001 ? a.y - b.y : a.x - b.x))
  for (const [i, c] of sheet.cells.entries()) {
    const row = Math.floor(i / 20),
      col = i % 20
    const index = number * 400 + (vertical ? (19 - col) * 20 + row : i)
    const expected = positions[index]
    assert.equal(c.value, expected?.value ?? '', path + ' cell ' + index)
    assert.equal(c.offset, expected ? String(expected.offset) : null, path + ' offset ' + index)
    assert.ok(
      c.w > 0 &&
        c.h > 0 &&
        c.x >= grid.x - 0.002 &&
        c.y >= grid.y - 0.002 &&
        c.x + c.w <= grid.x + grid.w + 0.002 &&
        c.y + c.h <= grid.y + grid.h + 0.002,
    )
    if (row) assert.ok(c.y >= requiredAt(sheet.cells, i - 20).y + requiredAt(sheet.cells, i - 20).h - 0.002)
    if (col) assert.ok(c.x >= requiredAt(sheet.cells, i - 1).x + requiredAt(sheet.cells, i - 1).w - 0.002)
  }
  await paper.screenshot({ path, animations: 'disabled' })
  return sheet
}

async function save(page: Page, button: Locator, path: string) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 20000 }),
    button.click(),
  ])
  await download.saveAs(path)
  assert.equal(await download.failure(), null)
  assert.equal((await readFile(path)).subarray(0, 5).toString(), '%PDF-')
}

async function failedExport(page: Page, button: Locator, path: string) {
  let downloads = 0
  const count = () => {
    downloads++
  }
  page.on('download', count)
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.toDataURL
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      if (args[0] === 'image/png' && this.width > 400) {
        HTMLCanvasElement.prototype.toDataURL = original
        throw new Error('Synthetic encoding failure')
      }
      return original.apply(this, args)
    }
  })
  await button.click()
  const toast = page.locator('.toast.error')
  await toast.waitFor({ timeout: 10000 })
  assert.equal(downloads, 0)
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 760 : 1120 })
    const bounds = await toast.evaluate((el) => {
      const retry = el.querySelector('.toast-retry')
      if (!retry) throw new Error('No retry')
      const range = document.createRange()
      range.selectNodeContents(retry)
      const b = retry.getBoundingClientRect(),
        box = el.getBoundingClientRect()
      return {
        fits: box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight,
        textFits: Array.from(range.getClientRects()).every(
          (r) => r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom,
        ),
      }
    })
    await toast.screenshot({ path: path + '-error-' + width + '.png', animations: 'disabled' })
    assert.ok(bounds.fits && bounds.textFits, 'Retry label does not fit at ' + width)
  }
  await page.setViewportSize({ width: 1440, height: 1120 })
  await page.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  )
  page.off('download', count)
  await save(page, toast.getByRole('button', { name: 'もう一度試す' }), path + '.pdf')
}

await mkdir(output, { recursive: true })
const browser = await chromium.launch()
const results = []
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1120 },
    deviceScaleFactor: 2,
    serviceWorkers: 'block',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    locale: 'ja-JP',
  })
  const problems: string[] = []
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  await localPage(page, problems)
  await input(page)
  for (const [id, direction, orientation] of cases) {
    const name = [id, direction, orientation].join('-')
    const path = join(output, name)
    const portrait = id === 'a4' ? [210, 297] : [182, 257]
    const mm = orientation === 'portrait' ? portrait : portrait.reverse()
    const vertical = direction === 'vertical'
    await page.getByRole('radio', { name: vertical ? '縦書き' : '横書き', exact: true }).click()
    await page.locator('#paper').selectOption(id)
    await page
      .getByRole('radio', { name: orientation === 'portrait' ? '縦向き' : '横向き', exact: true })
      .click()
    for (const [letter, mode] of [
      ['A', 'sideways'],
      ['7', 'left'],
    ] as const) {
      const glyph = page.locator(
        '.manuscript-cell[data-source-start="' + text.indexOf(letter) + '"]',
      )
      assert.equal(await glyph.getAttribute('data-character-orientation'), vertical ? mode : null)
    }
    const papers = page.locator('.preview-capture .paper')
    await page
      .locator('.paper.page-' + id + '.direction-' + direction + '.orientation-' + orientation)
      .nth(1)
      .waitFor()
    assert.equal(await papers.count(), 2)
    await page.locator('.toast').waitFor({ state: 'hidden' })
    const sheets: Sheet[] = []
    for (let i = 0; i < 2; i++)
      sheets.push(await capture(papers.nth(i), i, vertical, path + '-screen-' + (i + 1) + '.png'))
    const button = page.locator('.action-group button.primary')
    if (!results.length) await failedExport(page, button, path)
    else await save(page, button, path + '.pdf')
    assert.equal(await page.locator('#source-text').inputValue(), text)
    await page.locator('.toast.success button[aria-label=閉じる]').click()
    await page.pdf({ path: path + '-print.pdf', printBackground: true, preferCSSPageSize: true })
    const result = await inspect(path, mm, sheets, vertical)
    console.log(name, result)
    results.push({ name, mm, result })
    assert.deepEqual(problems, [])
  }
  await writeFile(join(output, 'results.json'), JSON.stringify(results, null, 2) + '\n')
} finally {
  await browser.close()
}
