// The vendor owns only hidden transport nodes. Visible labels never depend on its display rules.
(() => {
  if (window.__inkwellCountersStarted) return;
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

  function render(output, state, value = '') {
    output.dataset.state = state;
    output.textContent = state === 'success' ? `${value} ${output.dataset.unit}`
      : state === 'loading' ? '读取中…' : '暂不可用';
    output.setAttribute('aria-busy', String(state === 'loading'));
  }

  let failed = false;
  function refresh() {
    for (const output of outputs) {
      const source = values.get(output.dataset.counter);
      const value = source?.textContent.trim() ?? '';
      if (/^\d+$/.test(value)) {
        render(output, 'success', value);
      } else if (failed || value || source?.parentElement.style.display === 'none') {
        render(output, 'error');
      }
    }
  }

  function fail() {
    failed = true;
    refresh();
  }

  for (const output of outputs) render(output, 'loading');
  // Keep observing after failure so a delayed valid response can recover without another request.
  const observer = new MutationObserver(refresh);
  observer.observe(transport, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style'] });
  window.setTimeout(fail, 10000);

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
