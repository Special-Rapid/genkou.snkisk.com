// 自動生成: widget.mts (TypeScript 6.0.3)。直接編集しない。
// One public, credential-free snapshot per document. No host configuration
// is sent to Status and no text supplied by the embedding site becomes HTML.
const origin = 'https://status.snkisk.com';
const names = new Map([
    ['home', ['snkisk.com', 'snkisk.com']], ['go', ['短縮リンク', 'Short links']],
    ['hensyoku', ['偏食メイト', 'Hensyoku Mate']], ['genkou', ['原稿小箱', 'Genkou Kobako']],
    ['legitils', ['Legitils', 'Legitils']], ['minecraft', ['Minecraft Production', 'Minecraft Production']],
    ['commit-garden', ['Commit Garden 休止案内', 'Commit Garden suspension notice']],
]);
const priority = ['down', 'unknown', 'checking', 'healthy'];
const attached = new Set();
let snapshot = [], timer, controller;
const stale = 900000;
function object(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}
function integer(value) {
    return typeof value === 'number' && Number.isSafeInteger(value);
}
function validCheck(value, generated) {
    if (!object(value))
        return false;
    const { id, service, label, ja, en, observed, incident, maintenanceUntil } = value;
    return typeof id === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(id) &&
        integer(maintenanceUntil) && maintenanceUntil >= 0 && typeof service === 'string' && names.has(service) &&
        priority.some(l => l === label) && [ja, en].every(v => typeof v === 'string' && v.trim() && v.length <= 128) &&
        (observed === null || integer(observed) && observed > 0 && observed <= generated) &&
        (incident === null || integer(incident) && incident > 0 && observed !== null && incident <= observed);
}
function validate(value) {
    if (!object(value))
        return [];
    const { checks, generated } = value;
    if (!integer(generated) || Math.abs(Date.now() - generated) > 60000 ||
        !Array.isArray(checks) || !checks.length || checks.length > 256)
        return [];
    const ids = new Set();
    const result = [];
    const rows = checks;
    for (const row of rows) {
        if (!validCheck(row, generated) || ids.has(row.id))
            return [];
        ids.add(row.id);
        result.push(row);
    }
    return result;
}
function repaint() {
    for (const element of attached)
        element.paint();
}
function stop() {
    clearTimeout(timer);
    controller?.abort();
    controller = undefined;
    snapshot = [];
}
async function refresh() {
    if (!attached.size || controller || document.hidden)
        return;
    const task = new AbortController();
    controller = task;
    const timeout = setTimeout(() => task.abort(), 6000);
    let checks = [];
    try {
        const res = await fetch(origin + '/widget/v1.json', { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store', signal: task.signal });
        if (res.ok)
            checks = validate(await res.json());
    }
    catch { /* Show the unavailable state. */ }
    finally {
        clearTimeout(timeout);
    }
    if (controller !== task)
        return;
    controller = undefined;
    snapshot = checks;
    repaint();
    timer = window.setTimeout(refresh, 60000);
}
function visibility() {
    stop();
    repaint();
    if (!document.hidden)
        void refresh();
}
function part(tag, kind) {
    const el = document.createElement(tag);
    el.className = kind;
    return el;
}
class StatusWidget extends HTMLElement {
    static observedAttributes = ['service', 'component', 'variant', 'lang', 'theme'];
    link = document.createElement('a');
    heading = part('span', 'title');
    state = part('span', 'state');
    detail = part('span', 'detail');
    expires;
    constructor() {
        super();
        const root = this.attachShadow({ mode: 'open' });
        const sheet = document.createElement('link');
        sheet.rel = 'stylesheet';
        sheet.crossOrigin = 'anonymous';
        sheet.referrerPolicy = 'no-referrer';
        sheet.href = new URL('./widget-1.0.0.css', import.meta.url).href;
        this.link.referrerPolicy = 'no-referrer';
        this.state.setAttribute('aria-live', 'polite');
        this.link.append(this.heading, ' ', this.state, ' ', this.detail);
        root.append(sheet, this.link);
    }
    connectedCallback() {
        attached.add(this);
        this.paint();
        if (attached.size === 1) {
            document.addEventListener('visibilitychange', visibility);
            window.addEventListener('pageshow', resume);
            void refresh();
        }
    }
    disconnectedCallback() {
        attached.delete(this);
        clearTimeout(this.expires);
        if (!attached.size) {
            document.removeEventListener('visibilitychange', visibility);
            window.removeEventListener('pageshow', resume);
            stop();
        }
    }
    attributeChangedCallback() { if (attached.has(this))
        this.paint(); }
    paint() {
        clearTimeout(this.expires);
        const locale = this.getAttribute('lang');
        const ja = /^ja(?:-|$)/i.test(!locale || locale === 'auto' ? document.documentElement.lang || navigator.language : locale);
        const service = this.getAttribute('service') ?? 'all', component = this.getAttribute('component');
        const selected = snapshot.filter(c => (service === 'all' || service === c.service) && (component === null || component === c.id));
        const now = Date.now();
        const rows = selected.map(c => ({ ...c, label: c.observed === null || now - c.observed >= stale || c.observed > now + 60000 ? 'unknown' : c.label }));
        const label = priority.find(l => rows.some(c => c.label === l)) ?? 'unknown';
        const planned = rows.find(c => c.maintenanceUntil > now);
        const first = label === 'healthy' && planned ? planned : rows.find(c => c.label === label);
        const id = service === 'all' && component !== null ? first?.service : service;
        const name = names.get(id ?? '')?.[ja ? 0 : 1] ?? (ja ? 'サービス稼働状況' : 'Service status');
        const title = component !== null && first ? name + ' / ' + (ja ? first.ja : first.en) : name;
        const words = ja ? { healthy: '正常', checking: '再確認中', unknown: '確認不能', down: '障害' } :
            { healthy: 'Operational', checking: 'Rechecking', unknown: 'Unknown', down: 'Outage' };
        this.link.lang = ja ? 'ja' : 'en';
        this.link.href = origin + '/' + (first && (service !== 'all' || component !== null || planned || label !== 'healthy') ? '#check-' + first.id : '');
        this.link.dataset['status'] = label;
        this.heading.textContent = title;
        const caption = words[label] + (planned ? (ja ? ' · メンテナンス中' : ' · Maintenance') : '');
        if (this.state.textContent !== caption)
            this.state.textContent = caption;
        const times = rows.map(c => c.observed).filter((n) => n !== null);
        const oldest = Math.min(...times);
        const incident = label === 'down' ? first?.incident : null;
        const stamp = incident || oldest;
        const format = (n) => new Date(n).toLocaleTimeString(ja ? 'ja-JP' : 'en-GB', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tokyo' }) + ' JST';
        this.detail.textContent = label === 'unknown' || !Number.isFinite(stamp) ? (ja ? '詳細を確認' : 'View details') :
            (incident ? (ja ? '初回の失敗 ' : 'First failure slot ') : (ja ? '確認時刻 ' : 'Checked ')) + format(stamp);
        const next = Math.min(...times.map(t => t + stale).filter(t => t > now), ...rows.map(c => c.maintenanceUntil).filter(t => t > now));
        if (Number.isFinite(next) && next - now <= 2147483647)
            this.expires = window.setTimeout(() => this.paint(), next - now);
    }
}
function resume(event) { if (event.persisted)
    visibility(); }
if (!customElements.get('snkisk-status'))
    customElements.define('snkisk-status', StatusWidget);
export {};
