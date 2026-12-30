import { homepageCopy, documentationCopy, type Language } from './lib/copy'

export interface Env {
  ASSETS: {
    fetch(request: Request): Promise<Response>
  }
}

const homeUrl = 'https://genkou.snkisk.com/'
const docsUrl = 'https://docs.genkou.snkisk.com/'
const rootHosts = new Set(['genkou.snkisk.com'])
const documentationHosts = new Set(['docs.genkou.snkisk.com'])
const retiredHosts = new Set(['kantan.snkisk.com', 'docs.kantan.snkisk.com'])
const localizedDocsUrl = (language: Language) => `${docsUrl}${language}/`

const localizedHomeUrl = (language: Language) => `${homeUrl}${language}/`

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
}

function replaceMeta(html: string, attribute: 'name' | 'property', key: string, value: string): string {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`<meta\\b(?=[^>]*\\b${attribute}=(['"])${escapedKey}\\1)[^>]*>`, 'i')
  const content = `<meta ${attribute}="${key}" content="${escapeAttribute(value)}" />`
  return html.replace(pattern, content)
}

export function renderDocumentationHtml(html: string, language: Language = 'ja'): string {
  const content = documentationCopy[language]
  const docsTitle = content.title
  const docsDescription = content.description
  const pageUrl = localizedDocsUrl(language)
  html = html.replace(/<html\b[^>]*>/i, `<html lang="${language}" data-initial-language="${language}">`)
  let result = html.replace(/<title\b[^>]*>[\s\S]*?<\/title>/i, `<title>${docsTitle}</title>`)
  result = replaceMeta(result, 'name', 'description', docsDescription)
  result = replaceMeta(result, 'property', 'og:title', docsTitle)
  result = replaceMeta(result, 'property', 'og:description', docsDescription)
  result = replaceMeta(result, 'property', 'og:url', pageUrl)
  result = replaceMeta(result, 'name', 'twitter:title', docsTitle)
  result = replaceMeta(result, 'name', 'twitter:description', docsDescription)
  result = result.replace(/<link\b(?=[^>]*\brel=(['"])canonical\1)[^>]*>/i, `<link rel="canonical" href="${pageUrl}" />`)

  result = replaceMeta(result, 'property', 'og:locale', language === 'ja' ? 'ja_JP' : 'en_US')
  result = replaceMeta(result, 'property', 'og:image:alt', homepageCopy[language].imageAlt)
  result = result.replace('</head>', `<link rel="alternate" hreflang="ja" href="${localizedDocsUrl('ja')}" /><link rel="alternate" hreflang="en" href="${localizedDocsUrl('en')}" /><link rel="alternate" hreflang="x-default" href="${docsUrl}" /></head>`)
  const structuredData = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: '原稿小箱',
    alternateName: 'genkou.snkisk.com',
    url: pageUrl,
  })
  result = result.replace(/<script\b(?=[^>]*\bid=(['"])website-structured-data\1)[^>]*>[\s\S]*?<\/script>/i, `<script type="application/ld+json" id="website-structured-data">${structuredData}</script>`)

  const japaneseFallback = `<main id="seo-fallback" class="seo-fallback"><p>原稿小箱の使い方</p><h1>AIの文章を、原稿小箱で原稿用紙に</h1><p>題材を伝えて文章と本文入りリンクをAIに依頼できます。リンクを開き、内容を確認してから印刷またはPDF保存してください。</p><p>本文と設定はURLの # より後ろに含まれます。この部分はサイトへ送信されませんが、リンクを受け取った人には本文が読めるため、秘密の文章や個人情報を含む内容は共有しないでください。</p><p><a href="${homeUrl}">原稿小箱を開く</a></p><h2>本文入りリンクの作り方</h2><p>本文を encodeURIComponent でURLエンコードし、<code>https://genkou.snkisk.com/#v=1&amp;text=本文</code> の text に指定します。設定を省略すると標準の原稿用紙になります。本文の上限は20,000 Unicode文字です。</p><p><a href="${homeUrl}#v=1&amp;text=%E4%BD%9C%E6%96%87%E3%81%A7%E3%81%99%E3%80%82">「作文です。」を開くサンプル</a></p><p><a href="${homeUrl}llms.txt">AI向け印刷リンク仕様と全設定</a></p></main>`
  const englishFallback = `<main id="seo-fallback" class="seo-fallback"><p>${content.eyebrow}</p><h1>${content.heading}</h1><p>${content.lead}</p><h2>${content.instructionHeading}</h2><p>${content.instruction}</p><h2>${content.privacyHeading}</h2><p>${content.privacy}</p><h2>Creating a text-filled link</h2><p>Encode the text using encodeURIComponent and set text in <code>https://genkou.snkisk.com/#v=1&amp;text=TEXT</code>. The limit is 20,000 Unicode characters.</p><p><a href="${homeUrl}#v=1&amp;text=Sample">Open a sample</a></p><p><a href="${localizedHomeUrl('en')}">${content.start}</a></p><p><a href="${homeUrl}llms.txt">AI print-link specification and settings</a></p></main>`
  const fallback = language === 'ja' ? japaneseFallback.replace(`href="${homeUrl}">`, `href="${localizedHomeUrl('ja')}">`) : englishFallback
  return result.replace(/<main\b(?=[^>]*\bid=(['"])seo-fallback\1)[^>]*>[\s\S]*?<\/main>/i, fallback)
}

export function renderHomeHtml(html: string, language: Language): string {
  const content = homepageCopy[language]
  const pageUrl = localizedHomeUrl(language)
  let result = html.replace(/<html\b[^>]*>/i, `<html lang="${language}" data-initial-language="${language}">`)
  result = result.replace(/<title\b[^>]*>[\s\S]*?<\/title>/i, `<title>${content.title}</title>`)
  result = replaceMeta(result, 'name', 'description', content.description)
  result = replaceMeta(result, 'property', 'og:title', content.title)
  result = replaceMeta(result, 'property', 'og:description', content.description)
  result = replaceMeta(result, 'property', 'og:url', pageUrl)
  result = replaceMeta(result, 'property', 'og:locale', language === 'ja' ? 'ja_JP' : 'en_US')
  result = replaceMeta(result, 'property', 'og:image:alt', content.imageAlt)
  result = replaceMeta(result, 'name', 'twitter:title', content.title)
  result = replaceMeta(result, 'name', 'twitter:description', content.description)
  result = result.replace(/<link\b(?=[^>]*\brel=(['"])canonical\1)[^>]*>/i, `<link rel="canonical" href="${pageUrl}" />`)
  result = result.replace('</head>', `<link rel="alternate" hreflang="ja" href="${localizedHomeUrl('ja')}" /><link rel="alternate" hreflang="en" href="${localizedHomeUrl('en')}" /><link rel="alternate" hreflang="x-default" href="${homeUrl}" /></head>`)
  result = result.replace(/<script\b(?=[^>]*\bid=(['"])website-structured-data\1)[^>]*>[\s\S]*?<\/script>/i, `<script type="application/ld+json" id="website-structured-data">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebSite', name: '原稿小箱', alternateName: 'genkou.snkisk.com', url: homeUrl })}</script>`)
  result = result.replace(/<main\b(?=[^>]*\bid=(['"])seo-fallback\1)[^>]*>[\s\S]*?<\/main>/i, `<main id="seo-fallback" class="seo-fallback"><h1>${content.heading}</h1><p>${content.introduction}</p><p><a href="${localizedDocsUrl(language)}">${content.docsLink}</a></p><p><a href="${homeUrl}llms.txt">${language === 'ja' ? 'AI向け印刷リンク仕様' : 'AI print-link specification'}</a></p><noscript>${content.javascriptRequired}</noscript></main>`)
  return result
}

function withUncompressedHtml(response: Response, html: string): Response {
  const headers = new Headers(response.headers)
  headers.set('content-type', 'text/html; charset=utf-8')
  headers.delete('content-length')
  headers.delete('content-encoding')
  headers.delete('content-md5')
  headers.delete('etag')
  return new Response(html, { status: response.status, statusText: response.statusText, headers })
}

type Stage = 'asset' | 'read' | 'render' | 'link' | 'finish'
export interface PageTiming {
  started: number
  at: number
  status: number
  html: boolean
  steps: readonly (readonly [Stage, number])[]
}

export function createWorker(observe?: (timing: PageTiming) => void) {
  return { fetch }

  async function fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (retiredHosts.has(url.hostname)) return new Response(null, { status: 404 })
    const isDocumentationHost = documentationHosts.has(url.hostname)
    const isRootHost = rootHosts.has(url.hostname)
    if ((isRootHost || isDocumentationHost) && (url.pathname === '/ja' || url.pathname === '/en')) {
      url.pathname += '/'
      return Response.redirect(url.toString(), 308)
    }
    const isDocsPage = (isDocumentationHost && (url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/ja/' || url.pathname === '/en/'))
      || (isRootHost && url.pathname === '/docs')
    const isRootPage = isRootHost && (url.pathname === '/' || url.pathname === '/ja/' || url.pathname === '/en/')
    const homeLanguage: Language = url.pathname === '/en/' ? 'en' : 'ja'

    let assetPath = url.pathname
    if (isDocsPage) assetPath = '/'
    else if (isDocumentationHost && url.pathname === '/robots.txt') assetPath = '/docs-robots.txt'
    else if (isDocumentationHost && url.pathname === '/sitemap.xml') assetPath = '/docs-sitemap.xml'
    else if (isRootPage && url.pathname !== '/') assetPath = '/'

    const assetRequest = assetPath === url.pathname ? request : new Request(new URL(assetPath, url), request)
    const report = request.method === 'GET' && request.url === homeUrl ? observe : undefined
    const started = report ? Date.now() : 0
    const steps: [Stage, number][] = []
    const mark = (stage: Stage) => {
      if (report) steps.push([stage, Date.now() - started])
    }
    let output: Response | undefined
    let html = false
    try {
      output = await respond()
      mark('finish')
      return output
    } finally {
      if (report) {
        // A failed observer must not replace the response or mask an asset error.
        try {
          const at = output ? started + (steps.at(-1)?.[1] ?? 0) : Date.now()
          void Promise.resolve(report({ started, at, status: output?.status ?? 0, html, steps })).catch(() => {})
        } catch { /* Observation is optional. */ }
      }
    }

    async function respond() {
      const response = await env.ASSETS.fetch(assetRequest)
      mark('asset')
      const mime = response.headers.get('content-type')
      if (!mime?.includes('text/html')) return response
      html = mime.split(';')[0]?.trim() === 'text/html'
      if ([204, 205, 206, 304].includes(response.status)) return response

      if (isDocsPage && request.method === 'GET') {
        return withUncompressedHtml(response, renderDocumentationHtml(await response.text(), url.pathname === '/en/' ? 'en' : 'ja'))
      }

      if (!isRootPage || request.method !== 'GET') return response
      const source = await response.text()
      mark('read')
      const result = withUncompressedHtml(response, renderHomeHtml(source, homeLanguage))
      mark('render')
      result.headers.append('Link', `<${homeUrl}llms.txt>; rel="alternate"; type="text/plain"; title*=UTF-8''${encodeURIComponent('原稿小箱 AI印刷リンク仕様')}`)
      mark('link')
      return result
    }
  }
}

export default createWorker()
