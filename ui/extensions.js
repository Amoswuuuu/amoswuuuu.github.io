if (document.querySelector('.inkwell-demo[data-inkwell-demo]')) {
  import('./demos.js');
}

// Native disclosure keeps diagrams and their source accessible without scripting.
for (const source of document.querySelectorAll('.prose [data-diagram] .diagram-source')) {
  const toggle = source.querySelector('[data-diagram-toggle]');
  if (!toggle) continue;
  source.addEventListener('toggle', () => {
    toggle.textContent = source.open ? '收起图表源码' : '查看图表源码';
  });
}
