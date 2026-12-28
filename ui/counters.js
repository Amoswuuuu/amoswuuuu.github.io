// The vendor owns only hidden transport nodes. Visible labels never depend on its display rules.
(() => {
  if (window.__inkwellCountersStarted) return;
  // Busuanzi attributes a visit to the referring host, including localhost previews.
  const counterHost = document.currentScript?.dataset.counterHost;
  if (counterHost && counterHost !== location.hostname) return;
  const outputs = [...document.querySelectorAll('[data-counter]')];
  if (!outputs.length) return;
  window.__inkwellCountersStarted = true;

  const metrics = ['site_pv', 'site_uv', 'page_pv'];
  const transport = document.createElement('div');
  transport.hidden = true;
  transport.setAttribute('aria-hidden', 'true');
  const values = new Map();
  for (const metric of metrics) {
    const container = document.createElement('span');
    container.id = `busuanzi_container_${metric}`;
    const value = document.createElement('span');
    value.id = `busuanzi_value_${metric}`;
    container.append(value);
    transport.append(container);
    values.set(metric, value);
  }
  document.body.append(transport);

  const article = outputs.some(output => output.dataset.counter === 'page_pv');
  const siteKey = 'inkwell:busuanzi:site';
  const pageKey = 'inkwell:busuanzi:page:' + location.pathname;
  const currentKey = article ? pageKey : siteKey;
  const stamp = document.querySelector('[data-counter-as-of]');
  let displayedAt = Date.parse(stamp?.dateTime) || 0;

  function validCount(value) {
    return Number.isSafeInteger(value) && value >= 0;
  }

  function validSite(record) {
    return validCount(record.site_pv) && validCount(record.site_uv) && record.site_pv >= record.site_uv;
  }

  function save(key, record) {
    try {
      localStorage.setItem(key, JSON.stringify(record));
    } catch {
      // Private browsing and full storage must not prevent live counts.
    }
  }

  function render(state, record) {
    for (const output of outputs) {
      const { counter, unit } = output.dataset;
      output.dataset.state = state;
      output.textContent = record ? `${record[counter]} ${unit}`
        : state === 'loading' ? '读取中…' : '暂不可用';
      output.setAttribute('aria-busy', String(state === 'loading'));
    }
    displayedAt = record?.at ?? 0;
    if (!stamp) return;
    stamp.hidden = state !== 'cached';
    if (stamp.hidden) {
      stamp.textContent = '';
      return;
    }
    const date = new Date(record.at);
    stamp.dateTime = date.toISOString();
    stamp.textContent = '截至 ' + date.toLocaleString('sv-SE', {
      timeZone: stamp.dataset.zone, dateStyle: 'short', timeStyle: 'short',
    });
  }

  // The HTML may already contain a verified site snapshot. Keep its date and counts together.
  function restore() {
    let record;
    try {
      record = JSON.parse(localStorage.getItem(currentKey));
    } catch {
      return;
    }
    if (!Number.isSafeInteger(record?.at) || record.at <= displayedAt || record.at > Date.now()) return;
    if (article ? validCount(record.page_pv) : validSite(record)) render('cached', record);
  }

  function fail() {
    if (!displayedAt) render('error');
  }

  function count(metric) {
    const text = values.get(metric).textContent.trim();
    return /^\d+$/.test(text) ? Number(text) : NaN;
  }

  function refresh() {
    const at = Date.now();
    const site = { at, site_pv: count('site_pv'), site_uv: count('site_uv') };
    const page = { at, page_pv: count('page_pv') };
    // An article visit also receives the site's totals. Only persist a complete pair.
    if (validSite(site)) save(siteKey, site);
    if (article && validCount(page.page_pv)) save(pageKey, page);
    if (article ? !validCount(page.page_pv) : !validSite(site)) {
      fail();
      return;
    }
    render('success', article ? page : site);
    window.clearTimeout(timeout);
    observer.disconnect();
  }

  restore();
  if (!displayedAt) render('loading');
  window.addEventListener('storage', event => {
    if (event.key === currentKey && outputs[0].dataset.state !== 'success') restore();
  });
  // Keep observing after failure so a delayed valid response can recover without another request.
  const observer = new MutationObserver(refresh);
  observer.observe(transport, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style'] });
  const timeout = window.setTimeout(fail, 10000);

  const vendorUrl = 'https://busuanzi.ibruce.info/busuanzi/2.3/busuanzi.pure.mini.js';
  // Capture both the loader's error and errors from the JSONP script it inserts.
  window.addEventListener('error', event => {
    if (!(event.target instanceof HTMLScriptElement)) return;
    const url = new URL(event.target.src, location.href);
    if (url.hostname === 'busuanzi.ibruce.info') fail();
  }, true);

  // A document gets one vendor load and one JSONP request. Never retry a counting request.
  const existing = [...document.scripts].find(script => script.src === vendorUrl);
  if (existing) return;
  const script = document.createElement('script');
  script.async = true;
  script.src = vendorUrl;
  document.head.append(script);
})();
