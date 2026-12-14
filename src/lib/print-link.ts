import { validateRuns, type OrientationRun } from './text-orientation'
export const printLinkVersion = '1'
export const maximumPrintLinkCharacters = 20_000

export type PrintLinkPayload = {
  text: string
  runs?: OrientationRun[]
  direction?: 'vertical' | 'horizontal'
  paper?: 'b5' | 'a4'
  orientation?: 'portrait' | 'landscape'
  composition?: '10x20' | '14x14' | '16x25' | '20x10' | '20x20' | '20x25' | '25x16' | '25x20' | '30x40' | '40x30' | '40x40'
  fontFamily?: 'mincho' | 'gothic'
  fontSize?: 'small' | 'normal' | 'large'
  margin?: 'narrow' | 'standard' | 'wide' | 'custom'
  customMarginPercentage?: number
  gridColor?: string
  autoParagraphIndent?: boolean
  showServiceMark?: boolean
}

export type PrintLinkResult =
  | { kind: 'absent' }
  | { kind: 'invalid' }
  | { kind: 'too-long' }
  | { kind: 'valid'; payload: PrintLinkPayload }

const directions = new Set<NonNullable<PrintLinkPayload['direction']>>(['vertical', 'horizontal'])
const papers = new Set<NonNullable<PrintLinkPayload['paper']>>(['b5', 'a4'])
const orientations = new Set<NonNullable<PrintLinkPayload['orientation']>>(['portrait', 'landscape'])
const compositions = new Set<NonNullable<PrintLinkPayload['composition']>>(['10x20', '14x14', '16x25', '20x10', '20x20', '20x25', '25x16', '25x20', '30x40', '40x30', '40x40'])
const fontFamilies = new Set<NonNullable<PrintLinkPayload['fontFamily']>>(['mincho', 'gothic'])
const fontSizes = new Set<NonNullable<PrintLinkPayload['fontSize']>>(['small', 'normal', 'large'])
const margins = new Set<NonNullable<PrintLinkPayload['margin']>>(['narrow', 'standard', 'wide', 'custom'])

const choices = { direction: directions, paper: papers, orientation: orientations, composition: compositions, fontFamily: fontFamilies, fontSize: fontSizes, margin: margins }

export function isPrintChoice<K extends keyof typeof choices>(name: K, value: string): value is NonNullable<PrintLinkPayload[K]> {
  const allowed: ReadonlySet<string> = choices[name]
  return allowed.has(value)
}

function valueOrInvalid<K extends keyof typeof choices>(params: URLSearchParams, name: K) {
  const value = params.get(name)
  if (value === null) return undefined
  return isPrintChoice(name, value) ? value : null
}

const booleanOrInvalid = (params: URLSearchParams, name: string): boolean | undefined | null => {
  const value = params.get(name)
  if (value === null) return undefined
  if (value === '1') return true
  if (value === '0') return false
  return null
}

/**
 * `#`以降はHTTPリクエストへ送られないため、本文をサーバーへ保存せずに印刷設定を渡せる。
 * 未知のパラメータは将来拡張との互換性のため無視し、既知パラメータの不正値だけを拒否する。
 */
export function parsePrintLink(hash: string): PrintLinkResult {
  const fragment = hash.startsWith('#') ? hash.slice(1) : hash
  if (!fragment) return { kind: 'absent' }

  const params = new URLSearchParams(fragment)
  if (!params.has('v')) return { kind: 'absent' }
  if (!['1', '2', '3'].includes(params.get('v') ?? '') || !params.has('text')) return { kind: 'invalid' }

  const text = params.get('text') ?? ''
  if (Array.from(text).length > maximumPrintLinkCharacters) return { kind: 'too-long' }

  let runs: OrientationRun[] | undefined
  if (['2', '3'].includes(params.get('v') ?? '')) {
    try {
      const value: unknown = JSON.parse(params.get('runs') ?? '[]')
      if (!validateRuns(text, value) || (params.get('v') === '2' && value.some(run => run.mode === 'left'))) return { kind: 'invalid' }
      runs = value
    } catch { return { kind: 'invalid' } }
  }

  const direction = valueOrInvalid(params, 'direction')
  const paper = valueOrInvalid(params, 'paper')
  const orientation = valueOrInvalid(params, 'orientation')
  const composition = valueOrInvalid(params, 'composition')
  const fontFamily = valueOrInvalid(params, 'fontFamily')
  const fontSize = valueOrInvalid(params, 'fontSize')
  const margin = valueOrInvalid(params, 'margin')
  const autoParagraphIndent = booleanOrInvalid(params, 'autoParagraphIndent')
  const showServiceMark = booleanOrInvalid(params, 'showServiceMark')
  const gridColorValue = params.get('gridColor')
  const gridColor = gridColorValue === null ? undefined : /^#[0-9a-f]{6}$/i.test(gridColorValue) ? gridColorValue.toLowerCase() : null

  if ([direction, paper, orientation, composition, fontFamily, fontSize, margin, autoParagraphIndent, showServiceMark, gridColor].some((value) => value === null)) return { kind: 'invalid' }

  const customMarginValue = params.get('customMarginPercentage')
  const customMarginPercentage = customMarginValue === null ? undefined : Number(customMarginValue)
  if (margin === 'custom' && (customMarginPercentage === undefined || !Number.isInteger(customMarginPercentage) || customMarginPercentage < 0 || customMarginPercentage > 40)) return { kind: 'invalid' }
  if (margin !== 'custom' && customMarginValue !== null) return { kind: 'invalid' }

  return { kind: 'valid', payload: {
    text,
    ...(runs ? { runs } : {}),
    ...(direction == null ? {} : { direction }),
    ...(paper == null ? {} : { paper }),
    ...(orientation == null ? {} : { orientation }),
    ...(composition == null ? {} : { composition }),
    ...(fontFamily == null ? {} : { fontFamily }),
    ...(fontSize == null ? {} : { fontSize }),
    ...(margin == null ? {} : { margin }),
    ...(customMarginPercentage == null ? {} : { customMarginPercentage }),
    ...(gridColor == null ? {} : { gridColor }),
    ...(autoParagraphIndent == null ? {} : { autoParagraphIndent }),
    ...(showServiceMark == null ? {} : { showServiceMark }),
  } }
}

/** Fragment-only serialization: body and formatting are not sent in HTTP requests. */
export function createPrintLink(payload: PrintLinkPayload): string {
  const params = new URLSearchParams({ v: payload.runs?.some(run => run.mode === 'left') ? '3' : payload.runs?.length ? '2' : '1', text: payload.text })
  for (const [key, value] of Object.entries(payload)) {
    if (key === 'text' || value === undefined) continue
    if (key === 'runs') { if (payload.runs?.length) params.set(key, JSON.stringify(value)); continue }
    params.set(key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value))
  }
  const hash = '#' + params.toString()
  if (parsePrintLink(hash).kind !== 'valid') throw new Error('Invalid print link')
  return hash
}
