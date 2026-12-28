import './search.js';

const byId = id => document.getElementById(id);
const palette = byId('palette');
const theme = byId('theme');
const menu = byId('menu');
const navigation = byId('nav');

function toggleNavigation(open) {
  navigation.classList.toggle('open', open);
  menu.setAttribute('aria-expanded', String(open));
  menu.setAttribute('aria-label', open ? '关闭导航' : '打开导航');
  menu.querySelector('use').setAttribute('href', '/ui/icons.svg#' + (open ? 'x' : 'menu'));
}

function togglePalette(open) {
  palette.hidden = !open;
  theme.setAttribute('aria-expanded', String(open));
}

function showMode() {
  const mode = document.documentElement.dataset.mode;
  const icon = { auto: 'auto', light: 'sun', dark: 'moon' }[mode];
  theme.querySelector('use').setAttribute('href', '/ui/icons.svg#' + icon);
  for (const button of palette.children) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  }
}

showMode();
toggleNavigation(false);
togglePalette(false);
menu.setAttribute('aria-controls', 'nav');
theme.setAttribute('aria-controls', 'palette');
menu.addEventListener('click', () => toggleNavigation(!navigation.classList.contains('open')));
theme.addEventListener('click', () => togglePalette(palette.hidden));
palette.addEventListener('click', event => {
  const button = event.target.closest('[data-mode]');
  if (!button || !palette.contains(button)) return;
  window.dispatchEvent(new CustomEvent('inkwell-theme', { detail: button.dataset.mode }));
  showMode();
  togglePalette(false);
  theme.focus();
});

document.addEventListener('click', event => {
  if (!event.target.closest('.theme-wrap')) togglePalette(false);
  if (!event.target.closest('#menu, #nav')) toggleNavigation(false);
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (!palette.hidden) theme.focus();
  if (navigation.classList.contains('open')) menu.focus();
  togglePalette(false);
  toggleNavigation(false);
});

const backToTop = byId('top');
function updateTop() {
  const remaining = document.documentElement.scrollHeight - innerHeight - scrollY;
  const show = scrollY > 400 || (scrollY > 0 && remaining <= 1);
  backToTop.toggleAttribute('hidden', !show);
}
window.addEventListener('scroll', updateTop, { passive: true });
window.addEventListener('resize', updateTop);
window.addEventListener('pageshow', updateTop);
new ResizeObserver(updateTop).observe(document.body);
updateTop();
backToTop.addEventListener('click', () => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const url = new URL(location.href);
  if (byId('reading')) url.searchParams.delete('resume');
  url.hash = '';
  if (url.href !== location.href) history.replaceState(history.state, '', url);
  const start = document.querySelector('body.focus #exit') || document.querySelector('.brand');
  start.focus({ preventScroll: true });
  scrollTo({ top: 0, behavior: reduced ? 'instant' : 'smooth' });
});

const since = document.querySelector('[data-start]');
if (since) {
  const days = Math.floor((Date.now() - Date.parse(since.dataset.start)) / 86400000);
  if (Number.isFinite(days)) since.textContent = days.toLocaleString('zh-CN') + ' 天';
}

const banner = document.querySelector('.banner');
const masthead = document.querySelector('.top');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
if (banner) {
  const switcher = byId('scene-switch');
  const hills = banner.querySelector('.hills img');
  async function changeScene(scene) {
    if (!hills || !switcher) return;
    if (scene === 'hills' && !hills.hasAttribute('src')) {
      hills.src = innerWidth <= 700 ? hills.dataset.small : hills.dataset.src;
      try {
        await hills.decode();
      } catch {
        hills.removeAttribute('src');
        return;
      }
    }
    banner.dataset.scene = scene;
    switcher.setAttribute('aria-pressed', String(scene === 'hills'));
    switcher.title = scene === 'hills' ? '切换至主背景' : '切换至第二张背景';
    try { localStorage.setItem('inkwell-scene', scene); } catch {}
  }
  let saved;
  try { saved = localStorage.getItem('inkwell-scene'); } catch {}
  changeScene(saved === 'hills' ? 'hills' : 'lake');
  switcher?.addEventListener('click', () => changeScene(banner.dataset.scene === 'lake' ? 'hills' : 'lake'));
}

const headerImage = banner ?? document.querySelector('#reading > .story-cover');
if (headerImage) {
  let requested = false;
  function updateHeader() {
    requested = false;
    const visible = headerImage.getBoundingClientRect().bottom;
    const aboveContent = visible > masthead.offsetHeight;
    masthead.classList.toggle('solid', !aboveContent);
    masthead.classList.toggle('glass', aboveContent && scrollY > 22);
    if (banner && visible > 0) {
      const offset = motion.matches ? 0 : Math.min(65, Math.max(scrollY, 0) * .21);
      banner.style.setProperty('--parallax', offset + 'px');
    }
  }
  function requestHeader() {
    if (requested) return;
    requested = true;
    requestAnimationFrame(updateHeader);
  }
  addEventListener('scroll', requestHeader, { passive: true });
  addEventListener('resize', requestHeader, { passive: true });
  addEventListener('pageshow', requestHeader);
  motion.addEventListener('change', requestHeader);
  // Cover dimensions can change after loading or when leaving focus mode.
  new ResizeObserver(requestHeader).observe(headerImage);
  updateHeader();
}

const sidebar = document.querySelector('.sidebar');
if (sidebar) {
  // Let whole sections scroll past before pinning the ones that fit below the header.
  function placeSidebar() {
    const available = innerHeight - masthead.offsetHeight - 32;
    const overflow = sidebar.offsetHeight - available;
    const firstVisible = [...sidebar.children].find(section => section.offsetTop >= overflow);
    sidebar.style.setProperty('--rail-skip', (firstVisible?.offsetTop ?? overflow) + 'px');
  }
  new ResizeObserver(placeSidebar).observe(sidebar);
  window.addEventListener('resize', placeSidebar, { passive: true });
  sidebar.addEventListener('focusin', event => {
    // Browser focus scrolling can leave a pinned section behind the navigation.
    if (getComputedStyle(sidebar).position !== 'sticky') return;
    const section = event.target.closest('section');
    const headerBottom = masthead.getBoundingClientRect().bottom;
    if (!section || event.target.getBoundingClientRect().top >= headerBottom) return;
    const columnTop = sidebar.parentElement.getBoundingClientRect().top + scrollY;
    window.scrollTo({ top: columnTop + section.offsetTop - headerBottom - 16, behavior: 'instant' });
  });
}

// Animate the first appearance only. All content is immediately readable without JavaScript.
if ('IntersectionObserver' in window && !motion.matches) {
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('entered');
      observer.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px 32px 0px' });
  document.querySelectorAll('.row, .friend-card, .sidebar section, .collections-entry, .collections-group')
    .forEach((node, index) => {
      if (node.matches('.collections-entry, .collections-group')) {
        node.style.setProperty('--delay', Math.min(index, 6) * 42 + 'ms');
      }
      observer.observe(node);
    });
}

// Activate the next version only after existing tabs have finished their sessions.
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(error => {
      console.warn('Offline reading is unavailable.', error);
    });
  }, { once: true });
}
