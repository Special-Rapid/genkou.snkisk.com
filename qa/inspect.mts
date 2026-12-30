import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { PNG } from 'pngjs'
type Box = { x: number; y: number; w: number; h: number }
export type Sheet = {
  frame: Box
  grid: Box
  mark: Box
  cells: Array<Box & { value: string; offset: string | null }>
}

type Pixel = { x: number; y: number }

function checkDirection(pixels: Pixel[], vertical: boolean, glyph: string, label: string) {
  // The foot of A and the top bar of 7 are wider than their opposite ends.
  // Both wide ends face left after the fixture's opposite quarter turns.
  const axis = vertical ? 'x' : 'y'
  const cross = vertical ? 'y' : 'x'
  const positions = pixels.map(p => p[axis])
  const low = Math.min(...positions)
  const high = Math.max(...positions)
  const band = (high - low) / 4
  function span(end: number) {
    const extent = pixels.filter(p => Math.abs(p[axis] - end) <= band).map(p => p[cross])
    return Math.max(...extent) - Math.min(...extent) + 1
  }
  const [wide, narrow] = !vertical && glyph === 'A' ? [high, low] : [low, high]
  assert.ok(span(wide) > span(narrow), label + ' wrong direction ' + glyph)
}

function ink(image: PNG, box: Box, pixels?: Pixel[]) {
  const { width: w, height: h, data } = image
  const left = box.x * w,
    top = box.y * h,
    dx = box.w * w,
    dy = box.h * h
  let n = 0,
    sx = 0,
    sy = 0,
    mass = 0,
    minX = w,
    maxX = 0,
    minY = h,
    maxY = 0,
    em = 0,
    edge = 0
  for (let y = Math.ceil(top + 0.06 * dy); y < top + dy * 0.94; y++) {
    for (let x = Math.ceil(left + 0.06 * dx); x < left + dx * 0.94; x++) {
      const index = 4 * (y * w + x)
      const r = data.readUInt8(index),
        g = data.readUInt8(index + 1),
        b = data.readUInt8(index + 2)
      // Separate ink and saturated emoji colors from the pale brown rules.
      const bright = Math.max(r, g, b)
      const chroma = bright - Math.min(r, g, b)
      const color = chroma > 70
      const u = (x + 0.5 - left) / dx,
        v = (y + 0.5 - top) / dy
      // A thin antialiased stroke can disappear from a binary mask. Measure
      // its center by ink density, ignoring the brown grid and near-white paper.
      const weight = color ? 1 : chroma < 15 && bright < 223 ? (255 - bright) / 231 : 0
      if (weight) {
        mass += weight
        sx += weight * u
        sy += weight * v
        minX = Math.min(minX, x)
        minY = Math.min(minY, y)
        maxX = Math.max(maxX, x)
        maxY = Math.max(maxY, y)
      }
      // Keep the independent dark-pixel checks for lost or clipped glyphs.
      if ((r + g + b) / 3 > 142 && !color) continue
      pixels?.push({ x, y })
      if (color) em++
      n++
      if (Math.min(u, v, 1 - u, 1 - v) < 0.1) edge++
    }
  }
  return {
    n,
    em,
    edge,
    mass,
    w: maxX - minX + 1,
    h: maxY - minY + 1,
    x: mass ? sx / mass : 0,
    y: mass ? sy / mass : 0,
  }
}

function ruleNear(image: PNG, x: number, y: number, horizontal: boolean) {
  const atX = Math.round(x * image.width),
    atY = Math.round(y * image.height)
  const radius = Math.round((4 * image.width) / 1220)
  for (let d = -radius; d <= radius; d++) {
    const i = ((atY + (horizontal ? d : 0)) * image.width + atX + (horizontal ? 0 : d)) * 4
    const r = image.data.readUInt8(i),
      g = image.data.readUInt8(i + 1),
      b = image.data.readUInt8(i + 2)
    if (r > b + 10 && r > g && g > b && b > 80 && r > 145) return true
  }
  return false
}

// Include the outer pixels here. Looking only at the cell interior hid a
// cropped final pair of rows on a 22-pixel disc in vertical writing.
function emojiBounds(image: PNG, cell: Box, label: string, disc: boolean) {
  const { width, height, data } = image
  const rows = new Map<number, number>()
  let left = width,
    right = -1,
    top = height,
    bottom = -1
  for (let y = Math.floor(cell.y * height); y < (cell.y + cell.h) * height; y++) {
    for (let x = Math.floor(cell.x * width); x < (cell.x + cell.w) * width; x++) {
      const i = 4 * (y * width + x)
      const r = data.readUInt8(i),
        g = data.readUInt8(i + 1),
        b = data.readUInt8(i + 2)
      if (Math.max(r, g, b) - Math.min(r, g, b) <= 70) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
      rows.set(y, (rows.get(y) ?? 0) + 1)
    }
  }
  const w = right - left + 1,
    h = bottom - top + 1
  assert.ok(w > 0 && h > 0, label + ' missing colored glyph')
  assert.ok(
    left > cell.x * width + 1 &&
      top > cell.y * height + 1 &&
      right < (cell.x + cell.w) * width - 2 &&
      bottom < (cell.y + cell.h) * height - 2,
    label + ' glyph touches frame',
  )
  if (disc) {
    assert.ok(Math.abs(w - h) <= 1, label + ' cropped circle ' + w + ' x ' + h)
    assert.ok(
      Math.max(rows.get(top) ?? 0, rows.get(bottom) ?? 0) < w * 0.6,
      label + ' flattened circle',
    )
  }
  return { width: w, height: h }
}

function assess(image: PNG, sheet: Sheet, label: string, vertical: boolean, scale = 1) {
  const { grid, mark, cells } = sheet
  let lines = 0,
    empty = 0,
    written = 0,
    symbols = 0
  // Outside the grid only the lower-left service mark may occupy the margin.
  const { width, height, data } = image
  for (let y = 5; y < height - 5; y++)
    for (let x = 5; x < width - 5; x++) {
      if (
        y >= grid.y * height - 6 &&
        y <= (grid.y + grid.h) * height + 6 &&
        x >= grid.x * width - 6 &&
        x <= (grid.x + grid.w) * width + 6
      )
        continue
      if (
        y >= mark.y * height - 8 &&
        y <= (mark.y + mark.h) * height + 8 &&
        x >= mark.x * width - 10 &&
        x <= (mark.x + mark.w) * width + 10
      )
        continue
      const i = 4 * (y * width + x)
      if (data.readUInt8(i + 2) < 215) throw new Error(label + ' unexpected ink in margin ' + x + ',' + y)
    }
  const emojiSizes = []
  const points = new Map<string, ReturnType<typeof ink>>()
  for (const b of cells) {
    const pixels: Pixel[] | undefined = b.value === 'A' || b.value === '7' ? [] : undefined
    const v = ink(image, b, pixels)
    if (b.value) {
      assert.ok(
        v.n >= 3 * scale * scale && v.mass > 0,
        label + ' missing ' + b.value + ' at ' + b.offset,
      )
      assert.ok(v.edge < v.n * 0.45, label + ' ink at cell boundary ' + b.value + ' at ' + b.offset)
      if (pixels) checkDirection(pixels, vertical, b.value, label)
      written++
      points.set(b.value + ' at ' + b.offset, v)
      if (b.value === 'ー' || b.value === '…') {
        assert.ok(vertical ? v.h > 2 * v.w : v.w > 2 * v.h, label + ' wrong orientation ' + b.value)
      }
      if (['🟠', '🌸'].includes(b.value)) {
        assert.ok(v.em > 12, label + ' missing emoji color ' + b.value)
        emojiSizes.push(emojiBounds(image, b, label + ' ' + b.value, b.value === '🟠'))
        symbols++
      }
    } else {
      assert.equal(v.n, 0, label + ' ink in empty cell')
      empty++
    }
    for (const [x, y, horizontal] of [
      [b.x, b.y + b.h / 2, false],
      [b.x + b.w, b.y + b.h / 2, false],
      [b.x + b.w / 2, b.y, true],
      [b.x + b.w / 2, b.y + b.h, true],
    ] as const) {
      if (ruleNear(image, x, y, horizontal)) lines++
    }
  }
  // Rounding of screen edges and physical page sizes may shift a line by a few pixels.
  assert.ok(lines >= 1584, label + ' missing cell rules ' + lines + '/1600')
  assert.ok(
    ruleNear(image, grid.x, grid.y + grid.h / 2, false) &&
      ruleNear(image, grid.x + grid.w, grid.y + grid.h / 2, false),
  )
  assert.ok(
    ruleNear(image, grid.x + grid.w / 2, grid.y, true) &&
      ruleNear(image, grid.x + grid.w / 2, grid.y + grid.h, true),
  )
  let imprint = 0
  for (
    let y = Math.floor(mark.y * image.height) - 4;
    y < Math.ceil((mark.y + mark.h) * image.height) + 4;
    y++
  )
    for (let x = Math.floor(mark.x * image.width); x < (mark.x + mark.w) * image.width; x++) {
      const i = 4 * (image.width * y + x)
      if (image.data.readUInt8(i) > image.data.readUInt8(i + 2) + 10) imprint++
    }
  assert.ok(imprint > 12, label + ' missing imprint')
  return { points, lines, empty, written, symbols, imprint, emojiSizes }
}

function compare(
  screen: ReturnType<typeof assess>,
  actual: ReturnType<typeof assess>,
  label: string,
) {
  assert.equal(actual.written, screen.written)
  let displacement = 0
  for (const [glyph, before] of screen.points) {
    const after = actual.points.get(glyph)
    assert.ok(after)
    const delta = Math.max(Math.abs(before.x - after.x), Math.abs(before.y - after.y))
    assert.ok(
      delta <= 0.2,
      label + ' misplaced glyph ' + glyph + ' (' + (delta * 100).toFixed(2) + '% of cell)',
    )
    displacement = Math.max(displacement, delta)
  }
  return {
    lines: actual.lines,
    empty: actual.empty,
    written: actual.written,
    emoji: actual.symbols,
    previewEmoji: screen.emojiSizes,
    renderedEmoji: actual.emojiSizes,
    imprint: actual.imprint,
    displacement,
  }
}

const load = async (file: string) => PNG.sync.read(await readFile(file + '.png'))
export async function inspect(path: string, mm: number[], sheets: Sheet[], vertical: boolean) {
  const summaries = []
  for (const mode of ['download', 'print']) {
    const file = mode === 'print' ? path + '-print' : path
    const info = execFileSync('pdfinfo', ['-f', '1', '-l', '2', file + '.pdf'], {
      encoding: 'utf8',
      timeout: 15000,
      env: { ...process.env, LC_ALL: 'C' },
    })
    assert.match(info, /^Pages:\s+2\s*$/m, file + ' wrong page count')
    const sizes = [...info.matchAll(/^Page\s+(\d+) size:\s+([\d.]+) x ([\d.]+) pts/gm)]
    assert.equal(sizes.length, 2)
    for (const [i, size] of sizes.entries()) {
      const page = i + 1
      const sheet = sheets.at(i)
      assert.ok(sheet, file + " missing sheet " + page)
      assert.equal(Number(size[1]), page)
      const measured = [Number(size[2]), Number(size[3])].map((v) => (v * 25.4) / 72)
      const tolerance = mode === 'print' ? 0.5 : 0.01
      assert.ok(
        measured.every((n, k) => Math.abs((mm[k] ?? NaN) - n) <= tolerance),
        file + ' wrong paper dimensions ' + measured,
      )
      const label = file + '-' + page
      const screen = assess(
        await load(path + '-screen-' + page),
        sheet,
        label + ' screen',
        vertical,
      )
      // Vector print can contain strokes narrower than one pixel at 1220 px.
      // Sample twice as densely and require four times the dark pixels.
      const scale = mode === 'print' ? 2 : 1
      const pixels = execFileSync(
        'pdftoppm',
        [
          '-f',
          String(page),
          '-l',
          String(page),
          '-scale-to-x',
          String(1220 * scale),
          '-scale-to-y',
          '-1',
          '-png',
          '-singlefile',
          file + '.pdf',
        ],
        {
          timeout: 30000,
          maxBuffer: 16 * 1024 * 1024,
        },
      )
      await writeFile(label + '.png', pixels)
      const pdf = assess(PNG.sync.read(pixels), sheet, label, vertical, scale)
      summaries.push({ mode, page, measured, ...compare(screen, pdf, label) })
    }
  }
  return summaries
}
