(() => {
  const systemTheme = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  function apply(mode) {
    root.dataset.mode = mode;
    root.dataset.theme = mode === 'auto' ? (systemTheme.matches ? 'dark' : 'light') : mode;
  }
  let stored;
  try { stored = localStorage.getItem('inkwell-theme'); } catch {}
  apply(['light', 'dark'].includes(stored) ? stored : 'auto');
  systemTheme.addEventListener('change', () => apply(root.dataset.mode));
  window.addEventListener('inkwell-theme', event => {
    apply(event.detail);
    try { localStorage.setItem('inkwell-theme', event.detail); } catch {}
  });
})();
