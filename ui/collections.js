const root = document.querySelector('[data-collections]');
const search = root?.querySelector('[data-collection-search]');
const clear = root?.querySelector('[data-search-clear]');
const result = root?.querySelector('[data-result-count]');
const empty = root?.querySelector('[data-collection-empty]');
const fold = value => String(value || '').normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
const motion = matchMedia('(prefers-reduced-motion: reduce)');

function bindSearch(items, unit, include, onChange) {
  function update() {
    const query = fold(search.value);
    const matched = items.filter(item => {
      const visible = include(item, query);
      item.hidden = !visible;
      return visible;
    });
    clear.hidden = !search.value;
    result.textContent = '显示 ' + matched.length + ' ' + unit;
    empty.hidden = matched.length !== 0;
    onChange?.(matched);
  }
  search.addEventListener('input', update);
  clear.addEventListener('click', () => {
    search.value = '';
    update();
    search.focus();
  });
  update();
  return update;
}

function initArchive() {
  const entries = [...root.querySelectorAll('[data-archive-entry]')];
  if (!entries.length) {
    bindSearch(entries, '篇');
    return;
  }
  const terms = new Map(entries.map(entry => [entry, fold(entry.dataset.search)]));
  const sections = [...root.querySelectorAll('[data-year-section]')];
  const links = [...root.querySelectorAll('[data-year-link]')];
  const months = [...root.querySelectorAll('[data-month]')];
  const layout = root.querySelector('.collections-archive-layout');
  const reset = root.querySelector('#all-months');
  const hint = root.querySelector('.month-hint');
  const preview = root.querySelector('#archive-preview');
  const desktop = matchMedia('(min-width: 861px) and (min-height: 710px)');
  let selected = null;
  let previewed = null;
  const photo = preview.querySelector('img');
  photo.addEventListener('load', () => {
    photo.toggleAttribute('data-wide', photo.naturalWidth > photo.naturalHeight * 2.5);
  });
  photo.addEventListener('error', () => { photo.hidden = true; });

  function showPreview(entry) {
    if (previewed === entry) return;
    preview.hidden = !entry || !desktop.matches;
    if (preview.hidden) {
      previewed = null;
      return;
    }
    const link = entry.querySelector('h3 a');
    preview.href = link.href;
    preview.querySelector('h3').textContent = link.textContent;
    preview.querySelector('p').textContent = entry.dataset.summary;
    photo.hidden = !entry.dataset.cover;
    photo.removeAttribute('data-wide');
    if (entry.dataset.srcset) photo.srcset = entry.dataset.srcset;
    else photo.removeAttribute('srcset');
    if (entry.dataset.cover) photo.src = entry.dataset.cover;
    else photo.removeAttribute('src');
    if (!motion.matches) {
      preview.animate?.([{ opacity: .5, transform: 'translateY(3px)' }, { opacity: 1, transform: 'none' }], { duration: 210 });
    }
    previewed = entry;
  }

  function markYear() {
    const shown = sections.filter(section => !section.hidden);
    const threshold = parseFloat(getComputedStyle(sections[0]).scrollMarginTop) + 2;
    let active = shown[0];
    for (const section of shown) {
      if (section.getBoundingClientRect().top > threshold) break;
      active = section;
    }
    for (const link of links) {
      if (link.dataset.yearLink === active?.dataset.yearSection) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
  }
  const filter = bindSearch(entries, '篇', (entry, query) => {
    return (!selected || entry.dataset.monthKey === selected.dataset.month) && terms.get(entry).includes(query);
  }, matches => {
    for (const section of sections) {
      const count = section.querySelectorAll('[data-archive-entry]:not([hidden])').length;
      section.hidden = count === 0;
      section.querySelector('header span').textContent = count + ' 篇文章';
    }
    markYear();
    showPreview(matches[0]);
  });

  function describe(button) {
    hint.textContent = button?.getAttribute('aria-label') || '';
  }
  function selectMonth(button) {
    selected = button;
    reset.hidden = !selected;
    months.forEach(month => month.setAttribute('aria-pressed', String(month === selected)));
    describe(selected);
    filter();
  }
  for (const month of months) {
    month.addEventListener('pointerenter', () => describe(month));
    month.addEventListener('pointerleave', () => describe(selected));
    month.addEventListener('focus', () => describe(month));
    month.addEventListener('blur', () => describe(selected));
    month.addEventListener('click', () => {
      selectMonth(month === selected ? null : month);
      const offset = parseFloat(getComputedStyle(layout).scrollMarginTop);
      if (layout.getBoundingClientRect().top < offset) layout.scrollIntoView({ block: 'start' });
    });
  }
  reset.addEventListener('click', () => {
    const previous = selected;
    selectMonth(null);
    previous?.focus({ preventScroll: true });
  });
  for (const link of links) {
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      if (search.value || selected) {
        search.value = '';
        selectMonth(null);
      }
      const section = document.getElementById(link.hash.slice(1));
      showPreview(section?.querySelector('[data-archive-entry]'));
    });
  }
  for (const entry of entries) {
    entry.addEventListener('pointerenter', () => showPreview(entry));
    entry.addEventListener('focusin', () => showPreview(entry));
  }
  desktop.addEventListener('change', () => {
    previewed = null;
    showPreview(entries.find(entry => !entry.hidden));
  });
  let queued = false;
  window.addEventListener('scroll', () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      markYear();
    });
  }, { passive: true });
}

function initTaxonomy() {
  const grid = root.querySelector('[data-taxonomy-grid]');
  const items = [...root.querySelectorAll('[data-taxonomy-item]')];
  const buttons = [...root.querySelectorAll('[data-sort]')];
  const terms = new Map(items.map(item => [item, [fold(item.dataset.name), fold(item.dataset.key)]]));
  bindSearch(items, '个', (item, query) => terms.get(item).some(name => name.includes(query)));
  const compare = {
    count: (a, b) => Number(b.dataset.count) - Number(a.dataset.count) || a.dataset.name.localeCompare(b.dataset.name, 'zh-CN'),
    latest: (a, b) => b.dataset.latest.localeCompare(a.dataset.latest) || Number(b.dataset.count) - Number(a.dataset.count),
    name: (a, b) => a.dataset.name.localeCompare(b.dataset.name, 'zh-CN'),
  };
  for (const button of buttons) {
    button.addEventListener('click', () => {
      const mode = button.dataset.sort;
      if (button.getAttribute('aria-pressed') === 'true') return;
      const before = new Map();
      if (!motion.matches) {
        for (const item of items) {
          if (!item.hidden) before.set(item, item.getBoundingClientRect());
        }
      }
      items.sort(compare[mode]).forEach(item => grid.insertBefore(item, empty));
      buttons.forEach(other => other.setAttribute('aria-pressed', String(other === button)));
      for (const [item, was] of before) {
        const now = item.getBoundingClientRect();
        const x = was.left - now.left;
        const y = was.top - now.top;
        if (x || y) {
          item.animate?.([{ transform: 'translate(' + x + 'px,' + y + 'px)' }, { transform: 'none' }],
            { duration: 340, easing: 'cubic-bezier(.2,.75,.25,1)' });
        }
      }
    });
  }
}
if (root?.dataset.collections === 'archive') initArchive();
if (root?.dataset.collections === 'taxonomy') initTaxonomy();
