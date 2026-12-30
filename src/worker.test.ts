import { describe, expect, it } from 'vitest'
import worker, { createWorker, renderDocumentationHtml, type Env, type PageTiming } from './worker'

const assetHtml = `<!doctype html><html lang="ja"><head><meta name="description" content="home"><link rel="canonical" href="https://genkou.snkisk.com/"><meta property="og:title" content="home"><meta property="og:description" content="home"><meta property="og:url" content="https://genkou.snkisk.com/"><meta property="og:locale" content="ja_JP"><meta property="og:image:alt" content="home"><meta name="twitter:title" content="home"><meta name="twitter:description" content="home"><title>home</title><script type="application/ld+json" id="website-structured-data">{"name":"原稿小箱"}</script></head><body><main id="seo-fallback" class="seo-fallback"><h1>root fallback</h1></main></body></html>`

const withAssets = (contentType = 'text/html; charset=utf-8') => {
  const requests: string[] = []
  const env: Env = {
    ASSETS: {
      fetch: async (request) => {
        requests.push(new URL(request.url).pathname)
        return new Response(assetHtml, { headers: { 'content-type': contentType } })
      },
    },
  }
  return { env, requests }
}

describe('WorkerのAI仕様と文書host', () => {
  it('rootのHTMLにAI仕様Linkヘッダーを付ける', async () => {
    const { env, requests } = withAssets()
    const response = await worker.fetch(new Request('https://genkou.snkisk.com/'), env)

    expect(requests).toEqual(['/'])
    expect(response.headers.get('link')).toContain('https://genkou.snkisk.com/llms.txt')
    expect(response.headers.get('link')).toContain('rel="alternate"')
    expect(response.headers.get('link')).toContain(encodeURIComponent('原稿小箱 AI印刷リンク仕様'))
    expect(response.headers.get('vary')).toBeNull()
    const html = await response.text()
    expect(html).toContain('<html lang="ja" data-initial-language="ja">')
    expect(html).toContain('<link rel="canonical" href="https://genkou.snkisk.com/ja/" />')
  })

  it('言語別URLはブラウザの言語ヘッダーに影響されず、初期HTMLとcanonicalを揃える', async () => {
    const { env, requests } = withAssets()
    const japanese = await worker.fetch(new Request('https://genkou.snkisk.com/ja/', { headers: { 'accept-language': 'en-US,en;q=0.9' } }), env)
    const english = await worker.fetch(new Request('https://genkou.snkisk.com/en/', { headers: { 'accept-language': 'ja-JP,ja;q=0.9' } }), env)
    const jaHtml = await japanese.text()
    const enHtml = await english.text()

    expect(requests).toEqual(['/', '/'])
    expect(jaHtml).toContain('<html lang="ja" data-initial-language="ja">')
    expect(jaHtml).toContain('原稿小箱｜原稿用紙を作成して印刷・PDF保存')
    expect(jaHtml).toContain('https://genkou.snkisk.com/ja/')
    expect(enHtml).toContain('<html lang="en" data-initial-language="en">')
    expect(enHtml).toContain('<title>原稿小箱 | Japanese manuscript paper, ready to print</title>')
    expect(enHtml).toContain('Print Japanese manuscript paper, simply')
    expect(enHtml).toContain('content="原稿小箱 — Create and print Japanese manuscript paper"')
    expect(enHtml).toContain('"url":"https://genkou.snkisk.com/"')
    expect(enHtml).toContain('https://genkou.snkisk.com/en/')
    expect(enHtml).toContain('hreflang="ja"')
    expect(enHtml).toContain('hreflang="en"')
    expect(enHtml).not.toContain('root fallback')
  })

  it.each(['en-US,en;q=0.9', 'ja', 'fr', 'ja;q=0.7,en-US;q=0.9'])('rootの初期HTMLはAccept-Language %sでも日本語の正規URLに固定する', async (header) => {
    const { env } = withAssets()
    const response = await worker.fetch(new Request('https://genkou.snkisk.com/?paper=b5', { headers: { 'accept-language': header } }), env)
    const html = await response.text()
    expect(html).toContain('<html lang="ja" data-initial-language="ja">')
    expect(html).toContain('<link rel="canonical" href="https://genkou.snkisk.com/ja/" />')
    expect(html).toContain('property="og:url" content="https://genkou.snkisk.com/ja/"')
    expect(html).toContain('"url":"https://genkou.snkisk.com/"')
    expect(html).toContain('href="https://docs.genkou.snkisk.com/ja/"')
    expect(html).toContain('hreflang="x-default" href="https://genkou.snkisk.com/"')
    expect(response.headers.get('vary')).toBeNull()
  })

  it('末尾スラッシュなしの言語別URLを正規のURLへ揃える', async () => {
    const { env, requests } = withAssets()
    const response = await worker.fetch(new Request('https://genkou.snkisk.com/ja?paper=b5'), env)

    expect(response.status).toBe(308)
    expect(response.headers.get('location')).toBe('https://genkou.snkisk.com/ja/?paper=b5')
    expect(requests).toEqual([])
  })

  it('docs hostのHTMLに固有のSEO情報と静的本文を返す', async () => {
    const { env, requests } = withAssets()
    const response = await worker.fetch(new Request('https://docs.genkou.snkisk.com/'), env)
    const html = await response.text()

    expect(requests).toEqual(['/'])
    expect(response.headers.get('link')).toBeNull()
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(html).toContain('<title>原稿小箱の使い方｜AIで文章と印刷リンクを作る</title>')
    expect(html).toContain('content="https://docs.genkou.snkisk.com/ja/"')
    expect(html).toContain('AIの文章を、原稿小箱で原稿用紙に')
    expect(html).not.toContain('root fallback')
    expect(html).toContain('"name":"原稿小箱"')
  })

  it('root以外とHTML以外へAI仕様ヘッダーを広げない', async () => {
    const { env, requests } = withAssets('text/plain; charset=utf-8')
    const response = await worker.fetch(new Request('https://genkou.snkisk.com/llms.txt'), env)

    expect(requests).toEqual(['/llms.txt'])
    expect(response.headers.get('link')).toBeNull()
  })

  it('docs hostのrobotsとsitemapをsubdomain専用資産へ解決する', async () => {
    const { env, requests } = withAssets('text/plain; charset=utf-8')
    await worker.fetch(new Request('https://docs.genkou.snkisk.com/robots.txt'), env)
    await worker.fetch(new Request('https://docs.genkou.snkisk.com/sitemap.xml'), env)

    expect(requests).toEqual(['/docs-robots.txt', '/docs-sitemap.xml'])
  })

  it('root hostの/docsもdocs canonicalへ揃える', async () => {
    const { env, requests } = withAssets()
    const response = await worker.fetch(new Request('https://genkou.snkisk.com/docs'), env)
    const html = await response.text()

    expect(requests).toEqual(['/'])
    expect(html).toContain('https://docs.genkou.snkisk.com/')
  })

  it.each(['kantan.snkisk.com', 'docs.kantan.snkisk.com'])('廃止した%sのrootはWorkerで404を返す', async (host) => {
    const { env, requests } = withAssets()
    const response = await worker.fetch(new Request(`https://${host}/#v=1&text=legacy`), env)

    expect(response.status).toBe(404)
    expect(await response.text()).toBe('')
    expect(requests).toEqual([])
  })

  it('docs headの置換でcontent-length・encoding・etagを残さない', async () => {
    const response = new Response(assetHtml, { headers: { 'content-type': 'text/html', 'content-length': '1', 'content-encoding': 'identity', etag: 'stale' } })
    const env: Env = { ASSETS: { fetch: async () => response } }
    const result = await worker.fetch(new Request('https://docs.genkou.snkisk.com/'), env)

    expect(result.headers.get('content-length')).toBeNull()
    expect(result.headers.get('content-encoding')).toBeNull()
    expect(result.headers.get('etag')).toBeNull()
  })

  it('metadata helper escapes replacement text and rewrites docs canonical and fallback', () => {
    const html = renderDocumentationHtml(assetHtml)
    expect(html).toContain('<link rel="canonical" href="https://docs.genkou.snkisk.com/ja/" />')
    expect(html).toContain('<main id="seo-fallback" class="seo-fallback">')
  })

  it('docsと翻訳ページはSPA fallbackに頼らず実在するroot資産を読む', async () => {
    const env: Env = { ASSETS: { fetch: async (request) =>
      new URL(request.url).pathname === '/'
        ? new Response(assetHtml, { headers: { 'content-type': 'text/html' } })
        : new Response(null, { status: 404 }),
    } }
    for (const url of ['https://genkou.snkisk.com/docs', 'https://docs.genkou.snkisk.com/', 'https://genkou.snkisk.com/en/']) {
      const response = await worker.fetch(new Request(url), env)
      expect(response.status).toBe(200)
      const html = await response.text()
      expect(html).toContain('https://genkou.snkisk.com/llms.txt')
      if (url.includes('docs')) {
        expect(html).toContain('encodeURIComponent')
        expect(html).toContain('#v=1&amp;text=')
      }
    }
    const missing = await worker.fetch(new Request('https://genkou.snkisk.com/missing.txt'), env)
    expect(missing.status).toBe(404)
  })
  it.each(['ja', 'en'] as const)('docs %s URL fixes HTML language independently of browser', async language => {
    const { env } = withAssets()
    const response = await worker.fetch(new Request(`https://docs.genkou.snkisk.com/${language}/`, { headers: { 'accept-language': language === 'ja' ? 'en' : 'ja' } }), env)
    const html = await response.text()
    expect(html).toContain(`<html lang="${language}" data-initial-language="${language}">`)
    expect(html).toContain(`rel="canonical" href="https://docs.genkou.snkisk.com/${language}/"`)
    expect(html).toContain('hreflang="ja"')
    expect(html).toContain('hreflang="en"')
    expect(html).toContain('hreflang="x-default"')
    expect(html).toContain(`https://genkou.snkisk.com/${language}/`)
    expect(html).toContain(language === 'ja' ? 'AIの文章を、原稿小箱で原稿用紙に' : 'Print AI-written text on manuscript paper')
    expect(html).toContain('encodeURIComponent')
  })

  it('docs slash redirects preserve query and unknown URLs remain 404', async () => {
    const { env } = withAssets()
    const response = await worker.fetch(new Request('https://docs.genkou.snkisk.com/en?q=keep'), env)
    expect(response.status).toBe(308)
    expect(response.headers.get('location')).toBe('https://docs.genkou.snkisk.com/en/?q=keep')
    const missing = await worker.fetch(new Request('https://docs.genkou.snkisk.com/en/missing'), {ASSETS:{fetch:async()=>new Response(null,{status:404})}})
    expect(missing.status).toBe(404)
  })

})

describe('トップページの処理記録', () => {
  const url = 'https://genkou.snkisk.com/'
  it.each([204, 205, 206, 304])('HTMLでも部分応答と本文のない応答を変換しない (%i)', async status => {
    const records: PageTiming[] = []
    const instrumented = createWorker(record => records.push(record))
    for (const target of [url, 'https://docs.genkou.snkisk.com/en/']) {
      const headers = new Headers({ 'content-type': 'text/html', etag: '"asset-v1"' })
      if (status === 206) headers.set('content-range', 'bytes 0-20/100')
      const body = status === 206 ? '<title>sample</title>' : null
      const asset = new Response(body, { status, headers })
      const output = await instrumented.fetch(new Request(target), { ASSETS: { fetch: async () => asset } })
      expect(output.status).toBe(status)
      expect([...output.headers]).toEqual([...headers])
      if (body === null) expect(output.body).toBeNull()
      else expect(await output.text()).toBe(body)
    }
    expect(records.map(r => [r.status, r.html, r.steps.map(([stage]) => stage)])).toEqual([
      [status, true, ['asset', 'finish']],
    ])
  })

  it('同じ応答を返し、処理順と時間だけを状態に添える', async () => {
    const records: PageTiming[] = []
    const instrumented = createWorker(record => records.push(record))
    const { env } = withAssets()
    const request = new Request(url, { headers: { 'X-Test': 'fixture' } })
    const plain = await worker.fetch(request, env)
    const measured = await instrumented.fetch(request, env)
    expect(measured.status).toBe(plain.status)
    expect([...measured.headers]).toEqual([...plain.headers])
    expect(await measured.text()).toEqual(await plain.text())
    expect(records).toHaveLength(1)
    const record = records[0]
    if (!record) throw new Error('missing timing')
    expect(Object.keys(record).sort()).toEqual(['at', 'html', 'started', 'status', 'steps'])
    expect(record.status).toBe(200)
    expect(record.html).toBe(true)
    expect(record.steps.map(([stage]) => stage)).toEqual(['asset', 'read', 'render', 'link', 'finish'])
    let previous = 0
    for (const [stage, elapsed] of record.steps) {
      expect(Number.isSafeInteger(elapsed)).toBe(true)
      expect(elapsed).toBeGreaterThanOrEqual(previous)
      previous = elapsed
      if (stage === 'finish') expect(record.at).toBe(record.started + elapsed)
    }
  })

  it('対象外のページ、検索付きURL、HEADでは記録しない', async () => {
    const records: PageTiming[] = []
    const instrumented = createWorker(record => records.push(record))
    for (const path of ['?q=test', 'ja/', 'en/', 'docs', 'index.html', 'assets/demo.js']) {
      await instrumented.fetch(new Request(url + path), withAssets().env)
    }
    await instrumented.fetch(new Request('https://docs.genkou.snkisk.com/'), withAssets().env)
    await instrumented.fetch(new Request(url, { method: 'HEAD' }), withAssets().env)
    expect(records).toEqual([])
  })

  it('並行した取得失敗、読出し失敗、非HTML、503の記録を分離する', async () => {
    const records: PageTiming[] = []
    const instrumented = createWorker(record => records.push(record))
    const run = (fetch: Env['ASSETS']['fetch']) => instrumented.fetch(new Request(url), { ASSETS: { fetch } })
    const consumed = new Response(assetHtml, { headers: { 'content-type': 'text/html' } })
    await consumed.text()
    const error = new Error('fixture')
    await Promise.all([
      expect(run(async () => { throw error })).rejects.toBe(error),
      expect(run(async () => consumed)).rejects.toThrow(),
      expect(run(async () => new Response('plain'))).resolves.toHaveProperty('status', 200),
      expect(run(async () => new Response(assetHtml, { status: 503, headers: { 'content-type': 'text/html' } }))).resolves.toHaveProperty('status', 503),
    ])
    expect(records.map(r => [r.status, r.html, r.steps.map(([stage]) => stage)])).toEqual(expect.arrayContaining([
      [0, false, []], [0, true, ['asset']], [200, false, ['asset', 'finish']],
      [503, true, ['asset', 'read', 'render', 'link', 'finish']],
    ]))
    expect(records).toHaveLength(4)
  })

  it('記録側の例外でも通常応答と取得エラーを保持する', async () => {
    for (const observer of [() => { throw new Error('observer') }, () => Promise.reject(new Error('observer'))]) {
      const instrumented = createWorker(observer)
      const error = new Error('asset')
      expect((await instrumented.fetch(new Request(url), withAssets().env)).status).toBe(200)
      await expect(instrumented.fetch(new Request(url), { ASSETS: { fetch: async () => { throw error } } })).rejects.toBe(error)
    }
  })
})
