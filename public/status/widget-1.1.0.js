// 自動生成: managed.mts (TypeScript 6.0.3)。直接編集しない。
import './widget-1.0.0.js';
// The build imports the immutable 1.0.0 component before this adapter runs.
const hosts = new Map([
    ['https://snkisk.com', 'home'],
    ['https://go.snkisk.com', 'go'],
    ['https://hensyoku-mate.snkisk.com', 'hensyoku'],
    ['https://mc.snkisk.com', 'minecraft'],
    ['https://legitils.snkisk.com', 'legitils'],
    ['https://genkou.snkisk.com', 'genkou'],
    ['https://commit-garden.snkisk.com', 'commit-garden'],
]);
const target = hosts.get(location.origin);
const allowed = new Set(['compact', 'card', 'banner', 'badge']);
const controls = new Map();
let active;
let attempted = 0;
let expiry;
let fallbackVariant;
let variant;
let pending = false;
const visible = new Set();
const eligible = (node) => node.isConnected &&
    node.hasAttribute('managed') &&
    node.getAttribute('service') === target &&
    (!node.hasAttribute('component') ||
        (target === 'hensyoku' && node.getAttribute('component') === 'mate') ||
        (target === 'legitils' && node.getAttribute('component') === 'legitils') ||
        (target === 'go' && node.getAttribute('component') === 'go'));
async function request(event) {
    return fetch('https://status.snkisk.com/widget/events', {
        method: 'POST',
        headers: { 'X-Widget-Event': event },
        redirect: 'error',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
        keepalive: true,
    });
}
async function data(event) {
    const response = await request(event);
    if (!response.ok)
        return null;
    const value = await response.json();
    return value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value))
        : null;
}
async function report(page, kind) {
    try {
        return (await request(kind + ':' + page.generation + ':' + page.token)).status === 204;
    }
    catch {
        return false;
    }
}
function measure(node, click = false) {
    const link = node.shadowRoot?.querySelector('a');
    if (!link ||
        !node.shadowRoot?.querySelector('link')?.sheet ||
        getComputedStyle(link).display !== 'flex' ||
        !link.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }))
        return;
    const page = active;
    if (!page ||
        !eligible(node) ||
        !visible.has(node) ||
        document.hidden ||
        page.expires <= Date.now() ||
        node.getAttribute('variant') !== page.variant ||
        !node.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }))
        return;
    page.view ??= report(page, 'view');
    if (click && !page.clicked) {
        page.clicked = true;
        void page.view.then((ok) => {
            if (ok)
                void report(page, 'click');
        });
    }
}
function paint() {
    for (const [node, fallback] of controls) {
        const value = eligible(node) ? (variant ?? fallback) : fallback;
        if (value === null)
            node.removeAttribute('variant');
        else if (node.getAttribute('variant') !== value)
            node.setAttribute('variant', value);
        if (active)
            requestAnimationFrame(() => measure(node));
    }
}
async function update() {
    if (pending || document.hidden || !controls.size)
        return;
    pending = true;
    try {
        const state = await data('current');
        if (!state ||
            typeof state['variant'] !== 'string' ||
            !allowed.has(state['variant']) ||
            typeof state['generation'] !== 'number' ||
            !Number.isSafeInteger(state['generation']) ||
            typeof state['testing'] !== 'boolean')
            throw Error();
        const generation = state['generation'];
        fallbackVariant = variant = state['variant'];
        if (!state['testing'] || active?.generation !== generation)
            active = undefined;
        if (state['testing'] && generation > attempted && controls.size && !document.hidden) {
            attempted = generation;
            const page = await data('assign:' + generation);
            if (page &&
                page['generation'] === generation &&
                typeof page['variant'] === 'string' &&
                allowed.has(page['variant']) &&
                typeof page['token'] === 'string' &&
                /^[0-9a-f-]{36}$/.test(page['token']) &&
                typeof page['expires'] === 'number' &&
                page['expires'] > Date.now()) {
                active = { generation, variant: page['variant'], token: page['token'], expires: page['expires'] };
            }
        }
        if (active && active.expires > Date.now()) {
            variant = active.variant;
            clearTimeout(expiry);
            expiry = window.setTimeout(() => {
                active = undefined;
                variant = fallbackVariant;
                paint();
            }, Math.min(1800000, active.expires - Date.now()));
        }
        else
            active = undefined;
    }
    catch {
        fallbackVariant = variant = undefined;
        active = undefined;
    }
    finally {
        pending = false;
        paint();
    }
}
if (target && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            const node = entry.target;
            if (!(node instanceof HTMLElement) || !controls.has(node))
                continue;
            if (entry.isIntersecting && entry.intersectionRatio > 0) {
                visible.add(node);
                measure(node);
            }
            else
                visible.delete(node);
        }
    }, { threshold: [0, 0.01] });
    const onClick = (event) => {
        if (event.isTrusted && event.currentTarget instanceof HTMLAnchorElement) {
            const root = event.currentTarget.getRootNode();
            if (root instanceof ShadowRoot && root.host instanceof HTMLElement)
                measure(root.host, true);
        }
    };
    function onStyle() {
        const root = this.getRootNode();
        if (root instanceof ShadowRoot && root.host instanceof HTMLElement)
            measure(root.host);
    }
    function sync() {
        const empty = !controls.size;
        for (const [node, fallback] of controls) {
            if (eligible(node))
                continue;
            node.shadowRoot?.querySelector('link')?.removeEventListener('load', onStyle);
            observer.unobserve(node);
            visible.delete(node);
            controls.delete(node);
            node.shadowRoot?.querySelector('a')?.removeEventListener('click', onClick);
            if (fallback === null)
                node.removeAttribute('variant');
            else
                node.setAttribute('variant', fallback);
        }
        for (const el of document.querySelectorAll('snkisk-status[managed]')) {
            if (!eligible(el) || controls.has(el))
                continue;
            controls.set(el, el.getAttribute('variant'));
            el.shadowRoot?.querySelector('link')?.addEventListener('load', onStyle);
            observer.observe(el);
            el.shadowRoot?.querySelector('a')?.addEventListener('click', onClick);
        }
        if (empty && controls.size)
            void update();
        paint();
    }
    new MutationObserver((records) => {
        if (records.some((record) => (record.type === 'attributes' &&
            record.target instanceof HTMLElement &&
            record.target.localName === 'snkisk-status') ||
            [...record.addedNodes, ...record.removedNodes].some((n) => n instanceof Element && (n.matches('snkisk-status') || n.querySelector('snkisk-status')))))
            sync();
    }).observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['service', 'managed', 'component'],
    });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden)
            void update();
    });
    setInterval(() => void update(), 60000);
    sync();
}
export {};
