const DEFAULT_LANDSCAPE = '/landscapes/043.webp';
const STORAGE_KEY = 'inkwell-scene';

export function initLandscapes(banner) {
  const switcher = document.getElementById('scene-switch');
  const picker = document.getElementById('landscape-picker');
  if (!switcher || !picker) return;

  const grid = picker.querySelector('.landscape-grid');
  const status = picker.querySelector('[role="status"]');
  const tiles = [...grid.querySelectorAll('[data-landscape]')];
  const choices = new Map(tiles.map(tile => [tile.dataset.landscape, tile]));
  const defaultScene = banner.dataset.defaultScene || DEFAULT_LANDSCAPE;
  let selected = banner.dataset.scene || defaultScene;
  let request = 0;
  let returnFocus = switcher;

  function remember(scene) {
    try { localStorage.setItem(STORAGE_KEY, scene); } catch {}
  }

  function markSelection() {
    for (const tile of tiles) {
      tile.setAttribute('aria-pressed', String(tile.dataset.landscape === selected));
    }
  }

  async function changeScene(scene, restoring = false) {
    const tile = choices.get(scene);
    if (!tile) return;
    const currentRequest = ++request;
    if (scene === selected) {
      grid.setAttribute('aria-busy', 'false');
      status.textContent = restoring ? '已恢复默认背景。' : '正在使用这张背景。';
      remember(selected);
      return;
    }

    grid.setAttribute('aria-busy', 'true');
    status.textContent = '正在载入背景…';
    const image = new Image();
    image.alt = '';
    image.decoding = 'async';
    image.sizes = '100vw';
    if (tile.dataset.srcset) image.srcset = tile.dataset.srcset;
    image.src = innerWidth <= 700 ? tile.dataset.small : tile.dataset.src;
    try {
      await image.decode();
      if (currentRequest !== request) return;
      const previous = banner.querySelector('.scene.is-active');
      const next = banner.querySelector('.scene:not(.is-active)');
      next.replaceChildren(image);
      next.classList.add('is-active');
      previous.classList.remove('is-active');
      selected = scene;
      banner.dataset.scene = selected;
      markSelection();
      remember(selected);
      status.textContent = restoring ? '已恢复默认背景。' : `已选背景 ${tile.querySelector('.landscape-label').textContent}。`;
    } catch {
      if (currentRequest !== request) return;
      status.textContent = '背景载入失败，已保留当前背景，请重试或选择其他图片。';
    } finally {
      if (currentRequest === request) grid.setAttribute('aria-busy', 'false');
    }
  }

  // Thumbnails acquire a source only after opening and entering the scroll viewport.
  function loadThumbnail(image) {
    image.src = image.dataset.src;
    delete image.dataset.src;
  }
  const thumbnails = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      loadThumbnail(entry.target);
      thumbnails.unobserve(entry.target);
    }
  }, { root: grid, rootMargin: '80px' }) : null;

  function loadVisibleThumbnails() {
    if (!picker.open) return;
    const bounds = grid.getBoundingClientRect();
    for (const image of grid.querySelectorAll('img[data-src]')) {
      if (thumbnails) {
        thumbnails.observe(image);
      } else {
        const tile = image.closest('button').getBoundingClientRect();
        if (tile.bottom >= bounds.top && tile.top <= bounds.bottom) loadThumbnail(image);
      }
    }
  }
  if (!thumbnails) grid.addEventListener('scroll', loadVisibleThumbnails, { passive: true });

  switcher.addEventListener('click', () => {
    if (picker.open) return;
    returnFocus = document.activeElement;
    picker.showModal();
    switcher.setAttribute('aria-expanded', 'true');
    choices.get(selected)?.scrollIntoView({ block: 'nearest' });
    loadVisibleThumbnails();
  });
  picker.querySelector('.landscape-close').addEventListener('click', () => picker.close());
  picker.addEventListener('cancel', event => {
    event.preventDefault();
    picker.close();
  });
  picker.addEventListener('close', () => {
    thumbnails?.disconnect();
    switcher.setAttribute('aria-expanded', 'false');
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  });
  let backdropPress = false;
  function outsidePicker(event) {
    const bounds = picker.getBoundingClientRect();
    return event.target === picker && (event.clientX < bounds.left || event.clientX > bounds.right
      || event.clientY < bounds.top || event.clientY > bounds.bottom);
  }
  picker.addEventListener('pointerdown', event => { backdropPress = outsidePicker(event); });
  picker.addEventListener('click', event => {
    if (backdropPress && outsidePicker(event)) picker.close();
    backdropPress = false;
  });
  grid.addEventListener('click', event => {
    const tile = event.target.closest('[data-landscape]');
    if (tile && grid.contains(tile)) changeScene(tile.dataset.landscape);
  });
  picker.querySelector('.landscape-reset').addEventListener('click', () => changeScene(defaultScene, true));

  markSelection();
  switcher.hidden = false;
  let saved;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch {}
  // Both legacy names migrate to the new default, independent of the old two-image toggle.
  const restored = saved === 'lake' || saved === 'hills' ? defaultScene : saved;
  if (choices.has(restored) && restored !== selected) changeScene(restored);
  else remember(selected);
}
