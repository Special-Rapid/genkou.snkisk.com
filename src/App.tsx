import { useCallback, useEffect, useLayoutEffect, useId, useMemo, useRef, useState } from 'react'
import { copy, documentationCopy, homepageCopy, paperServiceMark, rootPromptCopy, type Labels, type Language } from './lib/copy'
import { manuscriptCharacters, manuscriptDisplayCells, indexedManuscriptPages, pageTotal, type Direction, type IndexedCell } from './lib/layout'
import { positionPdfGlyphs } from './lib/pdf-glyphs'
import { gridMetricsForFrame, type GridMetrics } from './lib/grid-metrics'
import { createPrintLink, isPrintChoice, parsePrintLink, type PrintLinkPayload, type PrintLinkResult } from './lib/print-link'

import { acceptsOrientation, orientationAt, readSavedDocument, persistDocument, type DocumentSaveState, type OrientationRun } from './lib/text-orientation'
import { useManuscriptDocument } from './lib/use-manuscript-document'
import { SelectionOrientationPopover } from './SelectionOrientationPopover'
import brandAssets from '../assets/brand/cdn-assets.json'

type Theme = 'system' | 'light' | 'dark'
type PaperId = NonNullable<PrintLinkPayload['paper']>
type PaperOrientation = 'portrait' | 'landscape'
type CompositionId = NonNullable<PrintLinkPayload['composition']>
type Margin = NonNullable<PrintLinkPayload['margin']>
type Status = { tone: 'success' | 'error'; message: string; messageKey?: 'pdfReady' | 'pdfError' | 'printReady' | 'linkSuccess' | 'linkError'; retryPdf?: boolean; printLinkError?: 'invalid' | 'too-long' } | null
type LanguagePreference = Language | 'system'

const defaultLanguage = (): Language => {
  const locales = navigator.languages?.length ? navigator.languages : [navigator.language]
  for (const locale of locales) {
    const normalized = locale.toLowerCase()
    if (normalized === 'ja' || normalized === 'en') return normalized
  }
  for (const locale of locales) {
    const normalized = locale.toLowerCase()
    if (normalized === 'ja' || normalized.startsWith('ja-')) return 'ja'
    if (normalized === 'en' || normalized.startsWith('en-')) return 'en'
  }
  return 'ja'
}

const papers: Record<PaperId, { ja: string; en: string; width: number; height: number }> = {
  b5: { ja: 'B5（182 × 257 mm）', en: 'B5 (182 × 257 mm)', width: 182, height: 257 },
  a4: { ja: 'A4（210 × 297 mm）', en: 'A4 (210 × 297 mm)', width: 210, height: 297 },
}

const compositions: Record<CompositionId, { characters: number; lines: number }> = {
  '10x20': { characters: 10, lines: 20 },
  '14x14': { characters: 14, lines: 14 },
  '20x10': { characters: 20, lines: 10 },
  '20x20': { characters: 20, lines: 20 },
  '16x25': { characters: 16, lines: 25 },
  '25x16': { characters: 25, lines: 16 },
  '20x25': { characters: 20, lines: 25 },
  '25x20': { characters: 25, lines: 20 },
  '30x40': { characters: 30, lines: 40 },
  '40x30': { characters: 40, lines: 30 },
  '40x40': { characters: 40, lines: 40 },
}
const languageOptions = ['ja', 'system', 'en'] as const
const themeOptions = ['light', 'system', 'dark'] as const
const directionOptions = ['vertical', 'horizontal'] as const
const paperOrientationOptions = ['portrait', 'landscape'] as const
const marginPercentages: Record<Exclude<Margin, 'custom'>, number> = { narrow: 10, standard: 20, wide: 30 }
function paperStyle(values: React.CSSProperties & Record<`--${string}`, string | number>): React.CSSProperties {
  return values
}

const cssPixelInMillimeters = 25.4 / 96
const noticeDuration = 4500

function NoticeProgress({ notice }: { notice: NonNullable<Status> }) {
  const [remaining, setRemaining] = useState(1)
  useEffect(() => {
    setRemaining(1)
    const started = performance.now()
    const timer = window.setInterval(() => {
      const next = Math.max(0, 1 - (performance.now() - started) / noticeDuration)
      setRemaining(next)
      if (next === 0) window.clearInterval(timer)
    }, 100)
    return () => window.clearInterval(timer)
  }, [notice])
  return <span className="toast-progress" aria-hidden="true" style={{ transform: `scaleX(${remaining})` }} />
}

function updateDocumentMetadata(title: string, description: string) {
  document.title = title
  document.querySelector<HTMLMetaElement>('meta[name="description"]')?.setAttribute('content', description)
  document.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.setAttribute('content', title)
  document.querySelector<HTMLMetaElement>('meta[property="og:description"]')?.setAttribute('content', description)
  document.querySelector<HTMLMetaElement>('meta[name="twitter:title"]')?.setAttribute('content', title)
  document.querySelector<HTMLMetaElement>('meta[name="twitter:description"]')?.setAttribute('content', description)
}

function updateHomeLanguageMetadata(language: Language) {
  const canonicalUrl = `https://genkou.snkisk.com/${language}/`
  const url = new URL(window.location.href)
  if (['/', '/ja/', '/en/'].includes(url.pathname) && url.pathname !== `/${language}/`) {
    url.pathname = `/${language}/`
    window.history.replaceState(window.history.state, '', url)
  }
  document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.setAttribute('href', canonicalUrl)
  document.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.setAttribute('content', canonicalUrl)
  document.querySelector<HTMLMetaElement>('meta[property="og:locale"]')?.setAttribute('content', language === 'ja' ? 'ja_JP' : 'en_US')
  document.querySelector<HTMLMetaElement>('meta[property="og:image:alt"]')?.setAttribute('content', homepageCopy[language].imageAlt)
  const structuredData = document.getElementById('website-structured-data')
  if (structuredData) structuredData.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: '原稿小箱',
    alternateName: 'genkou.snkisk.com',
    url: 'https://genkou.snkisk.com/',
  })
}

function updateThemeColor(theme: 'light' | 'dark') {
  document.documentElement.dataset['theme'] = theme
  const color = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()
  if (color) document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content', color)
}

function brandIconSource(theme: Theme, systemDark: boolean) {
  return theme === 'dark' || (theme === 'system' && systemDark) ? brandAssets['brand-icon-dark.svg'].url : brandAssets['brand-icon.svg'].url
}

function stored(key: string, fallback: string) {
  try { return localStorage.getItem(key) || fallback } catch { return fallback }
}

function initialTheme(): Theme {
  const value = stored('kantan:theme', 'system')
  return themeOptions.find(option => option === value) ?? 'system'
}

function persist(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* ブラウザ保存が使えなくても画面操作を継続する。 */ }
}

function initialLanguagePreference(): LanguagePreference {
  if (window.location.pathname === '/ja/') return 'ja'
  if (window.location.pathname === '/en/') return 'en'
  const preference = stored('kantan:language-preference', '')
  if (preference === 'ja' || preference === 'en') return preference
  if (preference === 'system' && stored('kantan:language-manual', '') === 'true') return 'system'
  if (preference !== 'system') {
    const legacyLanguage = stored('kantan:language', '')
    if (legacyLanguage === 'ja' || legacyLanguage === 'en') return legacyLanguage
  }
  return 'system'
}

function hasManualLanguagePreference(): boolean {
  const preference = stored('kantan:language-preference', '')
  return preference === 'ja' || preference === 'en'
    || (preference === 'system' && stored('kantan:language-manual', '') === 'true')
    || (preference !== 'system' && ['ja', 'en'].includes(stored('kantan:language', '')))
}

function InfoButton({ label, content }: { label: string; content: string }) {
  const id = useId()
  const wrapper = useRef<HTMLSpanElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLSpanElement>(null)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [position, setPosition] = useState<{ left: number; top: number; maxHeight?: number }>({ left: 0, top: 0 })
  const open = !dismissed && (hovered || focused || pinned)

  useLayoutEffect(() => {
    if (!open) return
    const place = (event?: Event) => {
      if (!wrapper.current || !panel.current) return
      const anchor = wrapper.current.getBoundingClientRect()
      const note = panel.current.getBoundingClientRect()
      const gutter = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-1'))
      if (event?.type === 'scroll' && (anchor.bottom <= gutter || anchor.top >= window.innerHeight - gutter)) { setDismissed(true); return }
      const below = Math.max(0, window.innerHeight - gutter - anchor.bottom)
      const above = Math.max(0, anchor.top - gutter)
      const naturalHeight = panel.current.scrollHeight + (note.height - panel.current.clientHeight)
      const useBelow = below >= naturalHeight || below >= above
      const maxHeight = Math.min(window.innerHeight - gutter * 2, useBelow ? below : above)
      const top = useBelow ? anchor.bottom : anchor.top - Math.min(naturalHeight, maxHeight)
      setPosition({
        left: Math.max(gutter, Math.min(anchor.right - note.width, document.documentElement.clientWidth - note.width - gutter)),
        top: Math.max(gutter, top), maxHeight,
      })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [open, content])

  useEffect(() => {
    if (!open) return
    const dismiss = () => { setDismissed(true); setPinned(false) }
    const outside = (event: PointerEvent) => { if (!(event.target instanceof Node) || !wrapper.current?.contains(event.target)) dismiss() }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (panel.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true })
      dismiss()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [open])

  return <span ref={wrapper} className="info-wrap"
    onPointerEnter={(event) => { if (event.pointerType === 'mouse') { setHovered(true); setDismissed(false) } }}
    onPointerLeave={(event) => { if (event.pointerType === 'mouse') setHovered(false) }}
    onFocus={() => { setFocused(true); setDismissed(false) }}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) { setFocused(false); setPinned(false) } }}>
    <button ref={trigger} type="button" className="info-button" aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined} aria-describedby={open ? id : undefined}
      onClick={() => { setPinned(!pinned); setDismissed(pinned) }}>i</button>
    {open && <span ref={panel} id={id} role="note" tabIndex={0} className="info-popover" style={position}>{content}</span>}
  </span>
}

type PromptCopyLabels = {
  copyPrompt: string
  copyingPrompt: string
  copiedPrompt: string
  copyPromptError: string
}

function PromptCopyButton({ text, labels, compact = false, fallbackLabel, invalid = false, showFeedback = true, onCopyStart, onCopied, onError }: { text: string; labels: PromptCopyLabels; compact?: boolean; fallbackLabel?: string; invalid?: boolean; showFeedback?: boolean; onCopyStart?: () => void; onCopied?: () => void; onError?: () => void }) {
  const feedbackId = useId()
  const [status, setStatus] = useState<'idle' | 'copying' | 'copied' | 'error'>('idle')
  const [copiedText, setCopiedText] = useState('')
  const latestText = useRef(text)

  useEffect(() => {
    latestText.current = text
    setStatus((current) => current === 'error' || current === 'copying' ? current : 'idle')
  }, [text])

  useEffect(() => {
    if (status !== 'copied' || !compact) return
    const timer = window.setTimeout(() => setStatus('idle'), 6500)
    return () => window.clearTimeout(timer)
  }, [status, compact])

  const copyPrompt = async () => {
    onCopyStart?.()
    const promptToCopy = text
    setStatus('copying')
    let timeout = 0
    try {
      if (invalid) throw new Error('Invalid copy content')
      await Promise.race([
        navigator.clipboard.writeText(promptToCopy),
        new Promise<never>((_, reject) => { timeout = window.setTimeout(() => reject(new Error('Clipboard timeout')), 8000) }),
      ])
      if (latestText.current === promptToCopy) {
        setCopiedText(promptToCopy)
        setStatus('copied')
        onCopied?.()
      }
      else setStatus((current) => current === 'copying' ? 'idle' : current)
    } catch {
      if (latestText.current === promptToCopy) { setStatus('error'); onError?.() }
      else setStatus((current) => current === 'copying' ? 'idle' : current)
    } finally {
      window.clearTimeout(timeout)
    }
  }

  return <div className={`prompt-copy-control${compact ? ' prompt-copy-control-compact' : ''}`}>
    <button type="button" className="prompt-copy-button" onClick={copyPrompt} onKeyDown={(event) => { if (event.key === 'Escape' && status === 'copied') setStatus('idle') }} disabled={status === 'copying'} aria-busy={status === 'copying'} aria-describedby={compact && showFeedback && status === 'copied' ? feedbackId : undefined}>
      {compact
        ? <>
          <span>{labels.copyPrompt}</span>
          <span className="prompt-copy-button-icon" aria-hidden="true">{status === 'copied'
          ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4.2 4.2L19 6.8" /></svg>
          : status === 'error'
            ? <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v6m0 4h.01" /></svg>
            : <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg>}</span>
        </>
        : status === 'copied' ? labels.copiedPrompt : status === 'copying' ? labels.copyingPrompt : labels.copyPrompt}
    </button>
    <span className={status === 'error' || (status === 'copying' && compact) ? 'prompt-copy-status' : 'sr-only'} role="status" aria-live="polite">
      {status === 'copied' ? labels.copiedPrompt : status === 'copying' ? labels.copyingPrompt : status === 'error' ? labels.copyPromptError : ''}
    </span>
    {status === 'copied' && compact && showFeedback && <span id={feedbackId} className="prompt-copy-tooltip" role="tooltip"><strong>{labels.copiedPrompt}</strong><span>{copiedText.length > 240 ? `${copiedText.slice(0, 240)}…` : copiedText}</span></span>}
    {status === 'error' && compact && !invalid && <textarea className="prompt-copy-fallback" aria-label={fallbackLabel} readOnly rows={4} value={text} />}
  </div>
}

function RootPrintPrompt({ prompt, labels, showFeedback = true, onCopyStart }: { prompt: (typeof rootPromptCopy)[Language]; labels: PromptCopyLabels & { promptGroupLabel: string }; showFeedback?: boolean; onCopyStart?: () => void }) {
  return <div className="root-prompt" role="group" aria-label={labels.promptGroupLabel}>
    <PromptCopyButton text={prompt.copyText} labels={{ ...labels, copyPrompt: prompt.copyLabel, copyPromptError: prompt.copyError }} compact showFeedback={showFeedback} {...(onCopyStart ? { onCopyStart } : {})} fallbackLabel={prompt.copyFallbackLabel} />
  </div>
}

function DirectionControl({ value, onChange, labels }: { value: Direction; onChange: (direction: Direction) => void; labels: Labels }) {
  return <div className="segmented" role="radiogroup" aria-label={labels.direction}>
    {directionOptions.map((direction) => <button key={direction} type="button" role="radio" tabIndex={value === direction ? 0 : -1} aria-checked={value === direction} className={value === direction ? 'selected' : ''} onClick={() => onChange(direction)} onKeyDown={(event) => moveRadio(event, directionOptions, value, onChange)}>
      {direction === 'vertical' ? labels.vertical : labels.horizontal}
    </button>)}
  </div>
}

function PaperOrientationControl({ value, onChange, labels, labelId }: { value: PaperOrientation; onChange: (orientation: PaperOrientation) => void; labels: Labels; labelId: string }) {
  return <div className="paper-orientation" role="radiogroup" aria-labelledby={labelId}>
    {paperOrientationOptions.map((orientation) => <button key={orientation} type="button" role="radio" tabIndex={value === orientation ? 0 : -1} aria-checked={value === orientation} className={value === orientation ? 'selected' : ''} onClick={() => onChange(orientation)} onKeyDown={(event) => moveRadio(event, paperOrientationOptions, value, onChange)}>
      {orientation === 'portrait' ? labels.portrait : labels.landscape}
    </button>)}
  </div>
}

function moveRadio<T extends string>(event: React.KeyboardEvent<HTMLButtonElement>, options: readonly T[], value: T, onChange: (value: T) => void) {
  const current = options.indexOf(value)
  const next = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? (current + options.length - 1) % options.length
    : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? (current + 1) % options.length
      : event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : null
  if (next === null) return
  const option = options[next]
  if (option === undefined) return
  event.preventDefault()
  onChange(option)
  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus()
}

function compositionLabel(layout: { characters: number; lines: number }, labels: Labels, language: Language) {
  const capacity = layout.characters * layout.lines
  return language === 'ja'
    ? `${layout.characters}${labels.characters} × ${layout.lines}${labels.lines}（${capacity}字詰め）`
    : `${layout.characters} ${labels.characters} × ${layout.lines} ${labels.lines} (${capacity}-character grid)`
}

function useGridMetrics({ direction, columns, rows, verticalSpread, horizontalSpread }: { direction: Direction; columns: number; rows: number; verticalSpread: boolean; horizontalSpread: boolean }) {
  const frameRef = useRef<HTMLDivElement>(null)
  const [metrics, setMetrics] = useState({ cellSize: 1, lineBandSize: 0, crossBandSize: 0, spineBandSize: 0 })

  useLayoutEffect(() => {
    const frame = frameRef.current
    if (!frame) return

    const update = () => {
      const width = frame.clientWidth
      const height = frame.clientHeight
      if (width === 0 || height === 0) return
      const next = gridMetricsForFrame({ direction, columns, rows, verticalSpread, horizontalSpread, width, height })
      if (!next) return
      const paper = frame.parentElement
      paper?.style.setProperty('--cell-size', `${next.cellSize}px`)
      paper?.style.setProperty('--line-band-size', `${next.lineBandSize}px`)
      paper?.style.setProperty('--cross-band-size', `${next.crossBandSize}px`)
      paper?.style.setProperty('--spine-band-size', `${next.spineBandSize}px`)
      setMetrics((current) => (
        Math.abs(current.cellSize - next.cellSize) < 0.01
        && Math.abs(current.lineBandSize - next.lineBandSize) < 0.01
        && Math.abs(current.crossBandSize - next.crossBandSize) < 0.01
        && Math.abs(current.spineBandSize - next.spineBandSize) < 0.01
      ) ? current : next)
    }

    let animationFrame = 0
    const schedule = () => {
      window.cancelAnimationFrame(animationFrame)
      animationFrame = window.requestAnimationFrame(update)
    }
    const updateBeforePrint = () => {
      window.cancelAnimationFrame(animationFrame)
      update()
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(frame)
    window.addEventListener('beforeprint', updateBeforePrint)
    window.addEventListener('afterprint', schedule)
    schedule()
    return () => {
      window.cancelAnimationFrame(animationFrame)
      observer.disconnect()
      window.removeEventListener('beforeprint', updateBeforePrint)
      window.removeEventListener('afterprint', schedule)
    }
  }, [columns, direction, horizontalSpread, rows, verticalSpread])

  return {
    frameRef,
    style: paperStyle({
      '--cell-size': `${metrics.cellSize}px`,
      '--line-band-size': `${metrics.lineBandSize}px`,
      '--cross-band-size': `${metrics.crossBandSize}px`,
      '--spine-band-size': `${metrics.spineBandSize}px`,
    }),
  }
}

function LanguageToggle({ value, onChange, labels }: { value: LanguagePreference; onChange: (language: LanguagePreference) => void; labels: Labels }) {
  return <div className={`language-toggle mode-${value}`} role="radiogroup" aria-label={labels.language}>
    <span className="language-indicator" aria-hidden="true" />
    {languageOptions.map((option) => <button key={option} type="button" role="radio" tabIndex={value === option ? 0 : -1} aria-checked={value === option} className={value === option ? 'selected' : ''} onClick={() => onChange(option)} onKeyDown={(event) => moveRadio(event, languageOptions, value, onChange)}>
      {option === 'ja' ? labels.japanese : option === 'system' ? labels.system : labels.english}
    </button>)}
  </div>
}

function ThemeToggle({ value, onChange, labels }: { value: Theme; onChange: (theme: Theme) => void; labels: Labels }) {
  return <div className={`theme-toggle mode-${value}`} role="radiogroup" aria-label={labels.appearance}>
    <span className="theme-indicator" aria-hidden="true" />
    {themeOptions.map((option) => <button key={option} type="button" role="radio" tabIndex={value === option ? 0 : -1} aria-checked={value === option} className={value === option ? 'selected' : ''} onClick={() => onChange(option)} onKeyDown={(event) => moveRadio(event, themeOptions, value, onChange)}>
      {option === 'light' ? labels.light : option === 'system' ? labels.system : labels.dark}
    </button>)}
  </div>
}

function ManuscriptPage({ runs, direction, paper, paperOrientation, composition, cells, page, total, fontFamily, fontSize, margin, marginPercentage, gridColor, showServiceMark, printGridMetrics, labels, language }: { direction: Direction; paper: PaperId; paperOrientation: PaperOrientation; composition: CompositionId; runs: OrientationRun[]; cells: IndexedCell[]; page: number; total: number; fontFamily: string; fontSize: string; margin: Margin; marginPercentage: number; gridColor: string; showServiceMark: boolean; printGridMetrics: GridMetrics; labels: Labels; language: Language }) {
  const renderCell = (cell: IndexedCell, index: number) => {
    const mode = cell && direction === 'vertical' && acceptsOrientation(cell.character) ? orientationAt(runs, cell.sourceStart) ?? 'upright' : undefined
    const emoji = cell && direction === 'vertical' && /\p{Emoji_Presentation}/u.test(cell.character)
    return <span key={index} className="manuscript-cell" data-source-start={cell?.sourceStart} data-character-orientation={mode}>
      {mode || emoji ? <span className={`oriented-character ${mode ?? 'upright'}`}>{cell?.character}</span> : cell?.character}
    </span>
  }
  const layout = compositions[composition]
  const hasText = cells.some((cell) => cell !== null)
  const paperName = papers[paper][language]
  const paperDimensions = paperOrientation === 'landscape' ? { width: papers[paper].height, height: papers[paper].width } : papers[paper]
  const paperInlineMargin = marginPercentage / 2
  const paperBlockMargin = paperInlineMargin * paperDimensions.height / paperDimensions.width
  const columns = direction === 'vertical' ? layout.lines : layout.characters
  const rows = direction === 'vertical' ? layout.characters : layout.lines
  const displayCells = manuscriptDisplayCells(cells, layout, direction)
  const leftColumns = Math.floor(layout.lines / 2)
  const verticalRows = Array.from({ length: layout.characters }, (_, row) => displayCells.slice(row * layout.lines, (row + 1) * layout.lines))
  const leftCells = verticalRows.flatMap((row) => row.slice(0, leftColumns))
  const rightCells = verticalRows.flatMap((row) => row.slice(leftColumns))
  const topRows = Math.floor(layout.lines / 2)
  const topCells = displayCells.slice(0, topRows * layout.characters)
  const bottomCells = displayCells.slice(topRows * layout.characters)
  const verticalSpread = direction === 'vertical' && paperOrientation === 'landscape'
  const horizontalSpread = direction === 'horizontal' && paperOrientation === 'portrait'
  const gridMetrics = useGridMetrics({ direction, columns, rows, verticalSpread, horizontalSpread })
  const printablePaper = { width: paperDimensions.width - 8, height: paperDimensions.height - 8 }
  const paperInlineMarginMillimeters = paperDimensions.width * paperInlineMargin / 100
  const paperBlockMarginMillimeters = paperDimensions.height * paperInlineMargin / 100
  const printPaperInlineMargin = Math.max(0, (paperInlineMarginMillimeters - 4) / printablePaper.width * 100)
  const printPaperBlockMargin = Math.max(0, (paperBlockMarginMillimeters - 4) / printablePaper.width * 100)
  const printServiceMarkBottom = Math.max(0, (paperBlockMarginMillimeters - 4) / printablePaper.height * 100)
  // 余白が10%未満ではサービス名を罫線外に置く領域がないため、罫線への重なりを避ける。
  const canShowServiceMark = showServiceMark && marginPercentage >= marginPercentages.narrow
  return <section className={`paper-wrap page-${paper} orientation-${paperOrientation}`} aria-label={labels.preview} style={paperStyle({ '--print-paper-width': `${paperDimensions.width}mm`, '--print-paper-height': `${paperDimensions.height}mm` })}>
    <div className="paper-meta">{paperName} / {direction === 'vertical' ? labels.vertical : labels.horizontal} / {paperOrientation === 'portrait' ? labels.portrait : labels.landscape} / {compositionLabel(layout, labels, language)}</div>
    <div className={`paper page-${paper} orientation-${paperOrientation} direction-${direction} family-${fontFamily} font-${fontSize} margin-${margin} ${canShowServiceMark ? 'has-service-mark' : ''}`} style={paperStyle({ '--columns': columns, '--rows': rows, '--paper-line': gridColor, '--paper-width': paperDimensions.width, '--paper-height': paperDimensions.height, '--paper-block-margin': `${paperBlockMargin}%`, '--print-paper-block-margin': `${printPaperBlockMargin}%`, '--paper-inline-margin': `${paperInlineMargin}%`, '--print-paper-inline-margin': `${printPaperInlineMargin}%`, '--screen-service-mark-bottom': `${paperInlineMargin}%`, '--print-service-mark-bottom': `${printServiceMarkBottom}%`, '--print-cell-size': `${printGridMetrics.cellSize}mm`, '--print-line-band-size': `${printGridMetrics.lineBandSize}mm`, '--print-cross-band-size': `${printGridMetrics.crossBandSize}mm`, '--print-spine-band-size': `${printGridMetrics.spineBandSize}mm`, ...gridMetrics.style })}>
      <div className="manuscript-grid-frame" ref={gridMetrics.frameRef}>
        {verticalSpread
          ? <div className="manuscript-grid vertical-manuscript-grid" aria-label={hasText ? `${labels.sourceCount} ${cells.filter(Boolean).length}${labels.sourceSuffix}` : labels.blank}>
            <div className="manuscript-half" style={paperStyle({ '--half-columns': leftColumns, '--rows': rows })}>{leftCells.map(renderCell)}</div>
            <div className="manuscript-spine" aria-hidden="true">
              <svg className="fish-tail" viewBox="0 0 20 10" focusable="false"><path d="M1 1h18v7C14.5 4.8 5.5 4.8 1 8Z" /></svg>
              <span className="spine-guide" />
            </div>
            <div className="manuscript-half" style={paperStyle({ '--half-columns': layout.lines - leftColumns, '--rows': rows })}>{rightCells.map(renderCell)}</div>
            </div>
          : horizontalSpread
            ? <div className="manuscript-grid horizontal-manuscript-grid" aria-label={hasText ? `${labels.sourceCount} ${cells.filter(Boolean).length}${labels.sourceSuffix}` : labels.blank}>
              <div className="manuscript-half horizontal-manuscript-half" style={paperStyle({ '--columns': layout.characters, '--half-rows': topRows })}>{topCells.map(renderCell)}</div>
              <div className="manuscript-spine horizontal-manuscript-spine" aria-hidden="true" />
              <div className="manuscript-half horizontal-manuscript-half" style={paperStyle({ '--columns': layout.characters, '--half-rows': layout.lines - topRows })}>{bottomCells.map(renderCell)}</div>
              </div>
            : <div className="manuscript-grid" aria-label={hasText ? `${labels.sourceCount} ${cells.filter(Boolean).length}${labels.sourceSuffix}` : labels.blank}>{displayCells.map(renderCell)}</div>}
      </div>
      {!hasText && <p className="empty-paper">{labels.blank}</p>}
      {canShowServiceMark && <span className="service-mark" aria-hidden="true">{paperServiceMark}</span>}
    </div>
    <div className="page-footer">{labels.page} {page} / {total}</div>
  </section>
}

export default function App() {
  return window.location.hostname === 'docs.genkou.snkisk.com' || window.location.pathname === '/docs'
    ? <DocumentationApp />
    : <ManuscriptApp />
}

function DocumentationApp() {
  const [languagePreference, setLanguagePreference] = useState<LanguagePreference>(() => {
    if (window.location.pathname === '/ja/') return 'ja'
    if (window.location.pathname === '/en/') return 'en'
    return hasManualLanguagePreference() ? initialLanguagePreference() : 'ja'
  })
  const shouldPersistLanguage = useRef(hasManualLanguagePreference() && !['/ja/', '/en/'].includes(window.location.pathname))
  const [systemLanguage, setSystemLanguage] = useState(defaultLanguage)
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  const language = languagePreference === 'system' ? systemLanguage : languagePreference
  const labels: Labels = copy[language]
  const documentCopy = documentationCopy[language]
  const brandIcon = brandIconSource(theme, systemDark)

  useEffect(() => {
    if (shouldPersistLanguage.current) {
      persist('kantan:language-preference', languagePreference)
      if (languagePreference !== 'system') persist('kantan:language', languagePreference)
    }
    document.documentElement.lang = language
    updateDocumentMetadata(documentCopy.title, documentCopy.description)
    const pageUrl = `https://docs.genkou.snkisk.com/${language}/`
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', pageUrl)
    document.querySelector('meta[property="og:url"]')?.setAttribute('content', pageUrl)
    document.querySelector('meta[property="og:locale"]')?.setAttribute('content', language === 'ja' ? 'ja_JP' : 'en_US')
    document.querySelector('meta[property="og:image:alt"]')?.setAttribute('content', homepageCopy[language].imageAlt)
    const structuredData = document.getElementById('website-structured-data')
    if (structuredData) structuredData.textContent = JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebSite', name: '原稿小箱', alternateName: 'genkou.snkisk.com', url: pageUrl })
    if (window.location.hostname === 'docs.genkou.snkisk.com' && ['/ja/', '/en/'].includes(window.location.pathname)) {
      const url = new URL(window.location.href)
      url.pathname = `/${language}/`
      window.history.replaceState(window.history.state, '', url)
    }
  }, [documentCopy.description, documentCopy.title, language, languagePreference])

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const updateSystemTheme = () => setSystemDark(mediaQuery.matches)
    mediaQuery.addEventListener('change', updateSystemTheme)
    return () => mediaQuery.removeEventListener('change', updateSystemTheme)
  }, [])

  useEffect(() => {
    const updateSystemLanguage = () => setSystemLanguage(defaultLanguage())
    window.addEventListener('languagechange', updateSystemLanguage)
    return () => window.removeEventListener('languagechange', updateSystemLanguage)
  }, [])

  useEffect(() => {
    persist('kantan:theme', theme)
    updateThemeColor(theme === 'system' ? (systemDark ? 'dark' : 'light') : theme)
  }, [systemDark, theme])

  const changeLanguage = (value: LanguagePreference) => {
    shouldPersistLanguage.current = true
    persist('kantan:language-manual', 'true')
    setLanguagePreference(value)
    if (window.location.hostname === 'docs.genkou.snkisk.com') {
      const url = new URL(window.location.href)
      url.pathname = `/${value === 'system' ? defaultLanguage() : value}/`
      window.history.replaceState(window.history.state, '', url)
    }
  }

  return <main className="app-shell docs-shell">
    <header className="site-header">
      <a className="brand" href={`https://genkou.snkisk.com/${language}/`} aria-label={`${labels.serviceName} ${labels.home}`}><img src={brandIcon} alt="" aria-hidden="true" /><span>{labels.serviceName}</span></a>
      <div className="header-preferences">
        <LanguageToggle value={languagePreference} onChange={changeLanguage} labels={labels} />
        <ThemeToggle value={theme} onChange={setTheme} labels={labels} />
      </div>
    </header>

    <article className="docs-article">
      <p className="docs-eyebrow">{documentCopy.eyebrow}</p>
      <h1>{documentCopy.heading}</h1>
      <p className="docs-lead">{documentCopy.lead}</p>

      <section aria-labelledby="docs-instruction">
        <div className="docs-prompt-heading">
          <h2 id="docs-instruction">{documentCopy.instructionHeading}</h2>
          <PromptCopyButton key={documentCopy.examplePrompt} text={documentCopy.examplePrompt} labels={documentCopy} />
        </div>
        <p>{documentCopy.instruction}</p>
        <pre><code>{documentCopy.examplePrompt}</code></pre>
      </section>

      <section aria-labelledby="docs-privacy">
        <h2 id="docs-privacy">{documentCopy.privacyHeading}</h2>
        <p>{documentCopy.privacy}</p>
      </section>

      <section aria-labelledby="docs-fallback">
        <h2 id="docs-fallback">{documentCopy.fallbackHeading}</h2>
        <p>{documentCopy.fallback}</p>
      </section>

      <a className="docs-start-link" href={`https://genkou.snkisk.com/${language}/`}>{documentCopy.start}</a>
    </article>

    <footer className="site-footer">
      <span>{labels.copyright}</span>
      <a href={`mailto:${labels.contact}`}>{labels.contact}</a>
    </footer>
  </main>
}

function ServiceIndicator({ language, theme }: { language: Language; theme: 'light' | 'dark' }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const container = host.current
    if (!container) return
    let cancelled = false
    void customElements.whenDefined('snkisk-status').then(() => {
      if (cancelled) return
      const indicator = document.createElement('snkisk-status')
      const link = indicator.shadowRoot?.querySelector('a')
      if (!link) return
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      link.setAttribute('aria-description', container.lang === 'ja' ? copy.ja.serviceStatus : copy.en.serviceStatus)
      indicator.setAttribute('managed', '')
      indicator.setAttribute('service', 'genkou')
      indicator.setAttribute('variant', 'compact')
      indicator.lang = container.lang
      indicator.setAttribute('theme', container.dataset['theme'] ?? 'auto')
      container.append(indicator)
    })
    return () => {
      cancelled = true
      container.replaceChildren()
    }
  }, [])
  useEffect(() => {
    const indicator = host.current?.firstElementChild
    indicator?.shadowRoot?.querySelector('a')?.setAttribute('aria-description', copy[language].serviceStatus)
    indicator?.setAttribute('lang', language)
    indicator?.setAttribute('theme', theme)
  }, [language, theme])
  return <div className="service-indicator" ref={host} lang={language} data-theme={theme} />
}

function ManuscriptApp() {
  const [activeCopyFeedback, setActiveCopyFeedback] = useState<'link' | 'prompt' | null>(null)
  const [initialPrintLink] = useState<PrintLinkResult>(() => parsePrintLink(window.location.hash))
  const linkedSettings = initialPrintLink.kind === 'valid' ? initialPrintLink.payload : undefined
  const [languagePreference, setLanguagePreference] = useState<LanguagePreference>(initialLanguagePreference)
  const shouldPersistLanguage = useRef(hasManualLanguagePreference() && !['/ja/', '/en/'].includes(window.location.pathname))
  const [systemLanguage, setSystemLanguage] = useState(defaultLanguage)
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  const editor = useManuscriptDocument(() => linkedSettings ? { text: linkedSettings.text, runs: linkedSettings.runs ?? [] } : readSavedDocument(stored('genkou:document', ''), stored('kantan:source-text', '')))
  const { text, runs } = editor.document
  const [saveState, setSaveState] = useState<DocumentSaveState>('saved')
  const selectedText = text.slice(editor.selected.start, editor.selected.end)
  const canOrient = !editor.composing && Array.from(selectedText).some(acceptsOrientation)
  const selectedModes = new Set<string>()
  let selectedOffset = editor.selected.start
  for (const character of selectedText) { if (acceptsOrientation(character)) selectedModes.add(orientationAt(runs, selectedOffset) ?? 'upright'); selectedOffset += character.length }
  const [direction, setDirection] = useState<Direction>(() => linkedSettings?.direction ?? 'vertical')
  const [paper, setPaper] = useState<PaperId>(() => linkedSettings?.paper ?? 'b5')
  const [paperOrientation, setPaperOrientation] = useState<PaperOrientation>(() => linkedSettings?.orientation ?? ((linkedSettings?.direction ?? 'vertical') === 'vertical' ? 'landscape' : 'portrait'))
  const [composition, setComposition] = useState<CompositionId>(() => linkedSettings?.composition ?? '20x20')
  const [fontFamily, setFontFamily] = useState<NonNullable<PrintLinkPayload['fontFamily']>>(() => linkedSettings?.fontFamily ?? 'mincho')
  const [fontSize, setFontSize] = useState<NonNullable<PrintLinkPayload['fontSize']>>(() => linkedSettings?.fontSize ?? 'normal')
  const [margin, setMargin] = useState<Margin>(() => linkedSettings?.margin ?? 'standard')
  const [customMarginPercentage, setCustomMarginPercentage] = useState(() => linkedSettings?.customMarginPercentage ?? 20)
  const [gridColor, setGridColor] = useState(() => linkedSettings?.gridColor ?? '#c9ad97')
  const [autoParagraphIndent, setAutoParagraphIndent] = useState(() => linkedSettings?.autoParagraphIndent ?? true)
  const [showServiceMark, setShowServiceMark] = useState(() => linkedSettings?.showServiceMark ?? true)
  const [pending, setPending] = useState<'pdf' | 'print' | null>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const language = languagePreference === 'system' ? systemLanguage : languagePreference
  const labels: Labels = copy[language]
  const homeCopy = homepageCopy[language]
  const brandIcon = brandIconSource(theme, systemDark)
  const [status, setStatus] = useState<Status>(() => initialPrintLink.kind === 'too-long'
    ? { tone: 'error', message: labels.printLinkTooLong, printLinkError: 'too-long' }
    : initialPrintLink.kind === 'invalid' ? { tone: 'error', message: labels.printLinkInvalid, printLinkError: 'invalid' } : null)
  const sourceCharacters = useMemo(() => manuscriptCharacters(text).length, [text])
  const layoutOptions = useMemo(() => ({ autoParagraphIndent }), [autoParagraphIndent])
  const marginPercentage = margin === 'custom' ? customMarginPercentage : marginPercentages[margin]
  const paperDimensions = paperOrientation === 'landscape' ? { width: papers[paper].height, height: papers[paper].width } : papers[paper]
  const layout = compositions[composition]
  const gridInput = {
    direction,
    columns: direction === 'vertical' ? layout.lines : layout.characters,
    rows: direction === 'vertical' ? layout.characters : layout.lines,
    verticalSpread: direction === 'vertical' && paperOrientation === 'landscape',
    horizontalSpread: direction === 'horizontal' && paperOrientation === 'portrait',
  }
  const previewGridMetrics = gridMetricsForFrame({
    ...gridInput,
    width: paperDimensions.width * (1 - marginPercentage / 100),
    height: paperDimensions.height * (1 - marginPercentage / 100),
  })
  const printablePaper = { width: paperDimensions.width - 8, height: paperDimensions.height - 8 }
  const printFrameWidth = paperDimensions.width * (1 - marginPercentage / 100)
  const printFrameHeight = paperDimensions.height * (1 - marginPercentage / 100)
  const printGridMetrics = gridMetricsForFrame({
    ...gridInput,
    width: printFrameWidth,
    height: printFrameHeight,
    frameBorderSize: cssPixelInMillimeters,
  })
  const printMarginUnavailable = printFrameWidth > printablePaper.width || printFrameHeight > printablePaper.height
  const layoutSupported = previewGridMetrics !== undefined
    && printGridMetrics !== undefined
    && !printMarginUnavailable
  const totalPages = useMemo(() => pageTotal(text, compositions[composition], layoutOptions), [text, composition, layoutOptions])
  const pages = useMemo(() => indexedManuscriptPages(text, compositions[composition], layoutOptions), [text, composition, layoutOptions])

  const selectDirection = (nextDirection: Direction) => {
    setDirection(nextDirection)
    setPaperOrientation(nextDirection === 'vertical' ? 'landscape' : 'portrait')
  }

  const applyPrintLink = useCallback((result: PrintLinkResult) => {
    if (result.kind === 'absent') return
    if (result.kind === 'too-long') {
      setStatus({ tone: 'error', message: labels.printLinkTooLong, printLinkError: 'too-long' })
      return
    }
    if (result.kind === 'invalid') {
      setStatus({ tone: 'error', message: labels.printLinkInvalid, printLinkError: 'invalid' })
      return
    }

    const next: PrintLinkPayload = result.payload
    const nextDirection = next.direction ?? 'vertical'
    editor.replace({ text: next.text, runs: next.runs ?? [] })
    setDirection(nextDirection)
    setPaper(next.paper ?? 'b5')
    setPaperOrientation(next.orientation ?? (nextDirection === 'vertical' ? 'landscape' : 'portrait'))
    setComposition(next.composition ?? '20x20')
    setFontFamily(next.fontFamily ?? 'mincho')
    setFontSize(next.fontSize ?? 'normal')
    setMargin(next.margin ?? 'standard')
    setCustomMarginPercentage(next.customMarginPercentage ?? 20)
    setGridColor(next.gridColor ?? '#c9ad97')
    setAutoParagraphIndent(next.autoParagraphIndent ?? true)
    setShowServiceMark(next.showServiceMark ?? true)
    setStatus(null)
  }, [labels.printLinkInvalid, labels.printLinkTooLong])

  useEffect(() => {
    if (shouldPersistLanguage.current) {
      persist('kantan:language-preference', languagePreference)
      if (languagePreference !== 'system') persist('kantan:language', languagePreference)
    }
    document.documentElement.lang = language
    updateDocumentMetadata(homeCopy.title, homeCopy.description)
    updateHomeLanguageMetadata(language)
  }, [homeCopy.description, homeCopy.title, language, languagePreference])

  useEffect(() => {
    setStatus((current) => current?.printLinkError === 'too-long'
      ? { ...current, message: labels.printLinkTooLong }
      : current?.printLinkError === 'invalid'
        ? { ...current, message: labels.printLinkInvalid }
        : current)
  }, [labels.printLinkInvalid, labels.printLinkTooLong])

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const updateSystemTheme = () => setSystemDark(mediaQuery.matches)
    mediaQuery.addEventListener('change', updateSystemTheme)
    return () => mediaQuery.removeEventListener('change', updateSystemTheme)
  }, [])

  useEffect(() => {
    const updateSystemLanguage = () => {
      setSystemLanguage(defaultLanguage())
    }
    window.addEventListener('languagechange', updateSystemLanguage)
    return () => window.removeEventListener('languagechange', updateSystemLanguage)
  }, [])

  useEffect(() => {
    persist('kantan:theme', theme)
    updateThemeColor(theme === 'system' ? (systemDark ? 'dark' : 'light') : theme)
  }, [systemDark, theme])

  useEffect(() => {
    try { setSaveState(persistDocument(window.localStorage, { text, runs })) }
    catch { setSaveState('failed') }
  }, [text, runs])

  useEffect(() => {
    const handleHashChange = () => applyPrintLink(parsePrintLink(window.location.hash))
    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [applyPrintLink])

  useEffect(() => {
    if (!status || status.tone === 'error') return
    const timer = window.setTimeout(() => setStatus(null), noticeDuration)
    return () => window.clearTimeout(timer)
  }, [status])

  const savePdf = async () => {
    if (!previewRef.current || pending || !layoutSupported) return
    setPending('pdf')
    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')])
      const selectedPaper = paperOrientation === 'landscape' ? { width: papers[paper].height, height: papers[paper].width } : papers[paper]
      const doc = new jsPDF({ orientation: selectedPaper.width > selectedPaper.height ? 'landscape' : 'portrait', unit: 'mm', format: [selectedPaper.width, selectedPaper.height] })
      const paperElements = Array.from(previewRef.current.querySelectorAll<HTMLElement>('.paper'))
      for (const [index, paperElement] of paperElements.entries()) {
        const canvas = await html2canvas(paperElement, { backgroundColor: '#ffffff', scale: 2, useCORS: true, onclone: positionPdfGlyphs })
        if (index > 0) doc.addPage([selectedPaper.width, selectedPaper.height])
        doc.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, selectedPaper.width, selectedPaper.height)
      }
      doc.save(`原稿小箱-${paper}-${direction}.pdf`)
      setStatus({ tone: 'success', message: labels.pdfReady, messageKey: 'pdfReady' })
    } catch {
      setStatus({ tone: 'error', message: labels.pdfError, messageKey: 'pdfError', retryPdf: true })
    } finally {
      setPending(null)
    }
  }

  const documentLink = useMemo(() => {
    try {
      const hash = createPrintLink({
        text, runs, direction, paper, orientation: paperOrientation, composition,
        fontFamily, fontSize, margin,
        ...(margin === 'custom' ? { customMarginPercentage } : {}),
        gridColor, autoParagraphIndent, showServiceMark,
      })
      const url = new URL(window.location.href)
      url.pathname = `/${language}/`
      url.hash = hash
      return url.href
    } catch { return null }
  }, [language, text, runs, direction, paper, paperOrientation, composition, fontFamily, fontSize, margin, customMarginPercentage, gridColor, autoParagraphIndent, showServiceMark])
  const documentLinkLabel = language === 'ja' ? '本文と設定のリンクをコピー' : 'Copy text and settings link'
  const documentLinkSuccess = language === 'ja' ? '本文と設定のリンクをコピーしました。' : 'Copied a link with text and settings.'
  const documentLinkError = language === 'ja' ? 'リンクをコピーできませんでした。本文の長さや設定を確認し、下にリンクが表示されている場合は選択してコピーしてください。' : 'Could not copy the link. Check text length and settings, or select and copy the link below when available.'
  const statusMessage = status?.messageKey === 'linkSuccess' ? documentLinkSuccess
    : status?.messageKey === 'linkError' ? documentLinkError
      : status?.messageKey ? labels[status.messageKey] : status?.message

  const print = () => {
    if (pending || !layoutSupported) return
    setPending('print')
    window.setTimeout(() => {
      window.print()
      setPending(null)
      setStatus({ tone: 'success', message: labels.printReady, messageKey: 'printReady' })
    }, 80)
  }

  return <main className="app-shell">
    <header className="site-header">
      <a className="brand" href={`/${language}/`} aria-label={`${labels.serviceName} ${labels.home}`}><img src={brandIcon} alt="" aria-hidden="true" /><span>{labels.serviceName}</span></a>
      <div className="header-preferences">
        <LanguageToggle value={languagePreference} onChange={(value) => { shouldPersistLanguage.current = true; persist('kantan:language-manual', 'true'); setLanguagePreference(value) }} labels={labels} />
        <ThemeToggle value={theme} onChange={setTheme} labels={labels} />
      </div>
    </header>

    <section className="home-intro" aria-labelledby="home-heading">
      <div className="home-copy">
      <h1 id="home-heading">{homeCopy.heading}</h1>
      <p>{homeCopy.introduction}</p>
      <a href={`https://docs.genkou.snkisk.com/${language}/`}>{homeCopy.docsLink}</a>
      </div>
      <div className="home-actions">
        <div className="root-prompt" role="group" aria-label={documentLinkLabel}>
          <PromptCopyButton showFeedback={activeCopyFeedback === 'link'} onCopyStart={() => setActiveCopyFeedback('link')} text={documentLink ?? ''} invalid={documentLink === null} labels={{ ...documentationCopy[language], copyPrompt: documentLinkLabel, copyPromptError: documentLinkError }} compact fallbackLabel={language === 'ja' ? 'コピー用の本文と設定リンク' : 'Text and settings link to copy'} onCopied={() => setStatus({ tone: 'success', message: documentLinkSuccess, messageKey: 'linkSuccess' })} onError={() => setStatus({ tone: 'error', message: documentLinkError, messageKey: 'linkError' })} />
        </div>
        <RootPrintPrompt showFeedback={activeCopyFeedback === 'prompt'} onCopyStart={() => setActiveCopyFeedback('prompt')} key={language} prompt={rootPromptCopy[language]} labels={documentationCopy[language]} />
      </div>
    </section>

    <div className="workspace">
      <section className="editor" aria-label={labels.body}>
        <div className="field-group text-field">
          <label htmlFor="source-text">{labels.body}</label>
          <textarea ref={editor.textarea} id="source-text" aria-describedby="orientation-help" value={text} {...editor.inputProps} placeholder={labels.hint} spellCheck="false" />
          <SelectionOrientationPopover input={editor.textarea} selection={editor.selected} text={text} enabled={direction === 'vertical' && canOrient} language={language} modes={selectedModes} onOrient={editor.orient} />
          <span id="orientation-help" className="sr-only">{language === 'ja' ? '縦書きで英字・数字を選択すると向きを指定できます。Tabで操作へ移動し、Escapeで閉じます。' : 'Select letters or numbers in vertical writing to set their orientation. Tab enters the controls; Escape closes them.'}</span>
          {saveState !== 'saved' && <p className="draft-save-error" role="alert">{language === 'ja'
            ? saveState === 'text-only' ? '本文のみ保存されました。文字の向きは保存できていません。閉じる前に本文と設定のリンクを控えてください。' : '本文と文字の向きをブラウザに保存できません。閉じる前に内容を控えてください。'
            : saveState === 'text-only' ? 'Only the text was saved. Character orientations could not be saved. Keep a text and settings link before closing.' : 'Text and orientations could not be saved in this browser. Keep a copy before closing.'}</p>}
          <p className="source-count" aria-live="polite">{labels.sourceCount} {sourceCharacters}{language === 'ja' ? labels.sourceSuffix : ` ${labels.sourceSuffix}`} / {totalPages} {labels.pages}</p>
        </div>

        <fieldset className="field-group direction-field"><legend>{labels.direction}</legend><DirectionControl value={direction} onChange={selectDirection} labels={labels} /></fieldset>
        <div className="field-group"><label htmlFor="paper">{labels.paper}</label><select id="paper" value={paper} onChange={event => { if (isPrintChoice('paper', event.target.value)) setPaper(event.target.value) }}>{Object.entries(papers).map(([id, item]) => <option key={id} value={id}>{item[language]}</option>)}</select></div>
        <div className="field-group"><label htmlFor="composition">{labels.composition}</label><select id="composition" value={composition} onChange={event => { if (isPrintChoice('composition', event.target.value)) setComposition(event.target.value) }}>{Object.entries(compositions).map(([id, item]) => <option key={id} value={id}>{compositionLabel(item, labels, language)}</option>)}</select></div>

        <details className="optional-settings">
          <summary>{labels.details}</summary>
          <div className="detail-grid">
            <label>{labels.fontFamily}<select value={fontFamily} onChange={event => { if (isPrintChoice('fontFamily', event.target.value)) setFontFamily(event.target.value) }}><option value="mincho">{labels.mincho}</option><option value="gothic">{labels.gothic}</option></select></label>
            <label>{labels.fontSize}<select value={fontSize} onChange={event => { if (isPrintChoice('fontSize', event.target.value)) setFontSize(event.target.value) }}><option value="small">{labels.small}</option><option value="normal">{labels.medium}</option><option value="large">{labels.large}</option></select></label>
            <label>{labels.margin}<select value={margin} onChange={event => { if (isPrintChoice('margin', event.target.value)) setMargin(event.target.value) }}><option value="narrow">{labels.marginNarrow}</option><option value="standard">{labels.standard}</option><option value="wide">{labels.marginWidePrint}</option><option value="custom">{labels.marginCustom}</option></select></label>
            {margin === 'custom' && <label className="custom-margin-control" htmlFor="margin-percentage"><span>{labels.marginPercentage}</span><output htmlFor="margin-percentage">{customMarginPercentage}%</output><input id="margin-percentage" type="range" min="0" max="40" step="1" value={customMarginPercentage} aria-valuetext={`${customMarginPercentage}%`} onChange={(event) => setCustomMarginPercentage(Number(event.target.value))} /></label>}
            <label>{labels.gridColor}<span className="color-control"><input aria-label={labels.gridColor} type="color" value={gridColor} onChange={(event) => setGridColor(event.target.value)} /><output>{gridColor}</output></span></label>
            <div className="paper-orientation-control"><span id="paper-orientation-label">{labels.paperOrientation}</span><PaperOrientationControl value={paperOrientation} onChange={setPaperOrientation} labels={labels} labelId="paper-orientation-label" /></div>
            <label className="mark-control"><input type="checkbox" checked={autoParagraphIndent} onChange={(event) => setAutoParagraphIndent(event.target.checked)} /><span>{labels.paragraphIndent}</span></label>
            <label className="mark-control"><input type="checkbox" checked={showServiceMark} onChange={(event) => setShowServiceMark(event.target.checked)} /><span>{labels.serviceMark}</span></label>
          </div>
        </details>

        <div className="action-group">
          <button type="button" className="button primary" disabled={pending !== null || !layoutSupported} aria-busy={pending === 'pdf'} aria-describedby={!layoutSupported ? 'layout-unavailable' : undefined} onClick={savePdf}>{pending === 'pdf' ? labels.saving : labels.save}</button>
          <button type="button" className="button secondary" disabled={pending !== null || !layoutSupported} aria-busy={pending === 'print'} aria-describedby={!layoutSupported ? 'layout-unavailable' : undefined} onClick={print}>{pending === 'print' ? labels.printing : labels.print}</button>
        </div>
      </section>

      <section className="preview-panel" aria-label={labels.preview}>
        <div className="preview-heading"><h2>{labels.preview}</h2><InfoButton label={labels.info} content={labels.settingsInfo} /></div>
        <div className="preview-capture" ref={previewRef}>{layoutSupported
          ? pages.map((cells, index) => <ManuscriptPage runs={runs} key={index} direction={direction} paper={paper} paperOrientation={paperOrientation} composition={composition} cells={cells} page={index + 1} total={pages.length} fontFamily={fontFamily} fontSize={fontSize} margin={margin} marginPercentage={marginPercentage} gridColor={gridColor} showServiceMark={showServiceMark} printGridMetrics={printGridMetrics} labels={labels} language={language} />)
          : <p id="layout-unavailable" className="layout-unavailable" role="status">{printMarginUnavailable ? labels.printMarginUnavailable : labels.layoutUnavailable}</p>}</div>
      </section>
    </div>

    <footer className="site-footer">
      <span>{labels.copyright}</span>
      <ServiceIndicator language={language} theme={theme === 'system' ? (systemDark ? 'dark' : 'light') : theme} />
      <a href="https://status.snkisk.com/" target="_blank" rel="noopener noreferrer">{labels.serviceStatus}</a>
      <a href={`mailto:${labels.contact}`}>{labels.contact}</a>
    </footer>

    {status && <div className={`toast ${status.tone}`} role="status"><span>{statusMessage}</span>{status.retryPdf && <button type="button" className="toast-retry" disabled={pending !== null || !layoutSupported} aria-busy={pending === 'pdf'} aria-describedby={!layoutSupported ? 'layout-unavailable' : undefined} onClick={savePdf}>{pending === 'pdf' ? labels.saving : labels.retry}</button>}<button type="button" aria-label={labels.close} onClick={() => setStatus(null)}>×</button>{status.tone === 'success' && <NoticeProgress notice={status} />}</div>}
  </main>
}
