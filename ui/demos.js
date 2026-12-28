// Run this bridge inside the opaque iframe. The visitor's browser and the
// parent document never execute the article author's script on the blog origin.
function setupDemo() {
  let three;
  function loadThree() {
    if (three) return three;
    three = new Promise((resolve, reject) => {
      const { port1, port2 } = new MessageChannel();
      const timeout = setTimeout(() => {
        port1.close();
        reject(new Error('Three.js timed out.'));
      }, 20000);
      port1.onmessage = async ({ data }) => {
        clearTimeout(timeout);
        port1.close();
        if (typeof data !== 'string') {
          reject(new Error('Three.js is unavailable.'));
          return;
        }
        const url = URL.createObjectURL(new Blob([data], { type: 'text/javascript' }));
        try {
          resolve(await import(url));
        } catch (error) {
          reject(error);
        } finally {
          URL.revokeObjectURL(url);
        }
      };
      parent.postMessage({ type: 'inkwell:three' }, '*', [port2]);
    }).catch(error => {
      three = undefined;
      throw error;
    });
    return three;
  }

  window.inkwell = Object.freeze({ three: loadThree });
  addEventListener('DOMContentLoaded', () => {
    let lastHeight = -1;
    function measure() {
      const body = document.body;
      const bottom = body.getBoundingClientRect().bottom + scrollY;
      const height = Math.ceil(bottom + parseFloat(getComputedStyle(body).marginBottom));
      if (height === lastHeight) return;
      lastHeight = height;
      parent.postMessage({ type: 'inkwell:height', height }, '*');
    }
    new ResizeObserver(measure).observe(document.body);
    measure();
  }, { once: true });
}

const policy = [
  "default-src 'none'",
  "script-src 'unsafe-inline' blob:",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function sandboxDocument(html) {
  // Install the policy and bridge before the first author-controlled byte.
  return '<!doctype html><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="' + policy + '">' +
    '<script>(' + setupDemo.toString() + ')();</script>' + html;
}

const requests = new Map();
function loadLocal(url) {
  if (!requests.has(url)) {
    const pending = fetch(url, { credentials: 'omit', mode: 'same-origin', redirect: 'error' })
      .then(response => {
        if (!response.ok) throw new Error('Demo resource unavailable.');
        return response.text();
      }).catch(error => {
        requests.delete(url);
        throw error;
      });
    requests.set(url, pending);
  }
  return requests.get(url);
}

async function demoDocument(figure) {
  const source = figure.dataset.inkwellDemo;
  let endpoint = '/api/demos/polarization.json';
  if (source !== 'inkwell:polarization') {
    const slug = figure.closest('article[data-slug]')?.dataset.slug;
    if (!slug) throw new Error('Missing parent article.');
    const path = slug.split('/').map(encodeURIComponent).join('/');
    endpoint = '/api/demos/posts/' + path + '.json';
  }
  const sources = JSON.parse(await loadLocal(endpoint));
  if (!Object.hasOwn(sources, source) || typeof sources[source] !== 'string') {
    throw new Error('Missing demo.');
  }
  return sandboxDocument(sources[source]);
}

const frames = new Map();
window.addEventListener('message', async event => {
  const item = frames.get(event.source);
  if (!item || event.origin !== 'null') return;
  const { frame, status } = item;
  const message = event.data;
  if (message?.type === 'inkwell:height' && Number.isFinite(message.height)) {
    frame.height = String(Math.max(120, Math.min(message.height, 2200)));
    status.remove();
    frame.style.visibility = 'visible';
    item.notify();
  }
  if (message?.type === 'inkwell:three' && event.ports.length === 1) {
    // The frame can request this one bundled library, never an arbitrary URL.
    const reply = event.ports[0];
    try {
      reply.postMessage(await loadLocal('/ui/deps/three.js'));
    } catch {
      reply.postMessage(null);
    } finally {
      reply.close();
    }
  }
});

async function attachDemo(figure) {
  const status = document.createElement('div');
  status.setAttribute('role', 'status');
  status.dataset.pagefindIgnore = 'all';
  status.textContent = '正在加载演示…';
  figure.prepend(status);
  const frame = document.createElement('iframe');
  frame.title = figure.dataset.demoTitle || '交互演示';
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.referrerPolicy = 'no-referrer';
  frame.height = '440';
  frame.style.visibility = 'hidden';
  try {
    frame.srcdoc = await demoDocument(figure);
  } catch {
    status.textContent = '演示暂不可用，请阅读下方图注。';
    return;
  }

  let visible = true;
  function notify() {
    frame.contentWindow?.postMessage({
      type: 'inkwell:visibility',
      visible: visible && !document.hidden,
    }, '*');
  }
  figure.prepend(frame);
  frames.set(frame.contentWindow, { frame, status, notify });
  document.addEventListener('visibilitychange', notify);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      notify();
    }).observe(frame);
  }
  setTimeout(() => {
    if (!status.isConnected) return;
    status.textContent = '演示暂不可用，请阅读下方图注。';
    frame.height = '0';
  }, 12000);
}

const figures = document.querySelectorAll('.inkwell-demo[data-inkwell-demo]');
if ('IntersectionObserver' in window) {
  const lazy = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      lazy.unobserve(entry.target);
      attachDemo(entry.target);
    }
  }, { rootMargin: '240px' });
  for (const figure of figures) lazy.observe(figure);
} else {
  for (const figure of figures) attachDemo(figure);
}
