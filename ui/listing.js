(() => {
  'use strict';

  const MANAGED_PARAMS = ['page', 'size', 'category', 'year', 'original'];
  const VIEW_STORAGE_KEY = 'inkwell-view';
  const SIZE_STORAGE_KEY = 'inkwell-page-size';

  function readStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // 浏览器禁用本地存储时，当前页面内的状态仍然有效。
    }
  }

  function parsePage(value) {
    const page = Number(value);
    return Number.isSafeInteger(page) && page > 0 ? page : 1;
  }

  function effectivePageSize(size, total) {
    return size === 'all' ? Math.max(total, 1) : Number(size);
  }

  function totalPages(total, size) {
    return Math.max(1, Math.ceil(total / effectivePageSize(size, total)));
  }

  function pageRange(page, size, total) {
    if (!total) {
      return { start: 0, end: 0 };
    }

    const amount = effectivePageSize(size, total);
    const start = (page - 1) * amount;
    return { start, end: Math.min(total, start + amount) };
  }

  function paginationItems(page, count) {
    if (count <= 7) {
      return Array.from({ length: count }, (_, index) => index + 1);
    }

    if (page <= 4) {
      return [1, 2, 3, 4, 5, 'ellipsis', count];
    }

    if (page >= count - 3) {
      return [1, 'ellipsis', count - 4, count - 3, count - 2, count - 1, count];
    }

    return [1, 'ellipsis', page - 1, page, page + 1, 'ellipsis', count];
  }

  function buildListingUrl(href, pathname, state, anchor = 'latest') {
    const url = new URL(href);
    url.pathname = pathname;
    MANAGED_PARAMS.forEach((key) => url.searchParams.delete(key));

    if (state.page > 1) {
      url.searchParams.set('page', String(state.page));
    }
    url.searchParams.set('size', state.size);
    if (state.category) {
      url.searchParams.set('category', state.category);
    }
    if (state.year) {
      url.searchParams.set('year', state.year);
    }
    if (state.original) {
      url.searchParams.set('original', '1');
    }

    url.hash = anchor;
    return url;
  }

  function matchesFilters(row, filters) {
    return (!filters.category || row.categories.includes(filters.category))
      && (!filters.year || row.year === filters.year)
      && (!filters.original || row.original);
  }

  function initListing() {
    const listing = document.querySelector('.listing');
    if (!listing || listing.dataset.ready === 'true') {
      return;
    }

    const byId = (id) => listing.querySelector(`#${id}`);
    const rowsElement = byId('rows');
    const category = byId('category');
    const year = byId('year');
    const original = byId('original-only');
    const shown = byId('shown');
    const reset = byId('reset');
    const clear = byId('clear');
    const empty = byId('empty');
    const pages = byId('pages');
    const gridButton = byId('grid-view');
    const listButton = byId('list-view');

    if (!rowsElement || !category || !year || !original || !shown || !reset || !clear || !empty || !pages) {
      return;
    }

    const rows = [...rowsElement.children].map((element) => {
      let categories = [];
      try {
        const parsed = JSON.parse(element.dataset.cats || '[]');
        categories = Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
      } catch {
        categories = [];
      }

      return {
        element,
        categories,
        year: element.dataset.year || '',
        original: element.dataset.original === '1',
      };
    });

    const front = listing.dataset.front === '1';
    const canonicalPath = front ? '/' : window.location.pathname;
    const defaultSize = listing.dataset.pageSize;
    const legacySize = listing.dataset.legacySize || defaultSize;
    const sizes = [...new Set(['5', '10', '15', '20', defaultSize, legacySize])];
    sizes.sort((a, b) => Number(a) - Number(b));
    sizes.push('all');

    let page = 1;
    let pageSize = defaultSize;
    let switchTimer = 0;

    function isPageSize(value) {
      return sizes.includes(value);
    }

    function hasOption(select, value) {
      return [...select.options].some((option) => option.value === value);
    }

    function filters() {
      return {
        category: category.value,
        year: year.value,
        original: original.getAttribute('aria-pressed') === 'true',
      };
    }

    function stateSnapshot() {
      return { page, size: pageSize, ...filters() };
    }

    function historyPayload() {
      const current = history.state && typeof history.state === 'object' ? history.state : {};
      return { ...current, inkwellListing: stateSnapshot() };
    }

    function stateUrl(targetPage = page, anchor = listing.id) {
      return buildListingUrl(window.location.href, canonicalPath, {
        ...stateSnapshot(),
        page: targetPage,
      }, anchor);
    }

    function replaceHistory(url = window.location.href) {
      history.replaceState(historyPayload(), '', url);
    }

    function pushHistory() {
      history.pushState(historyPayload(), '', stateUrl());
    }

    function pageLink(label, targetPage, className, disabled = false) {
      if (disabled) {
        const item = document.createElement('span');
        item.className = `pager-link ${className} is-disabled`;
        item.textContent = label;
        item.setAttribute('aria-disabled', 'true');
        return item;
      }

      const link = document.createElement('a');
      link.className = `pager-link ${className}`;
      link.textContent = label;
      link.href = stateUrl(targetPage);
      link.dataset.page = String(targetPage);
      link.setAttribute('aria-label', `${label}，第 ${targetPage} 页`);
      return link;
    }

    function renderPagination(total, count, range) {
      const summary = document.createElement('div');
      summary.className = 'pager-summary';

      const rangeText = document.createElement('span');
      rangeText.className = 'pager-range';
      rangeText.setAttribute('aria-live', 'polite');
      rangeText.textContent = total
        ? `第 ${range.start + 1}–${range.end} 篇，共 ${total} 篇`
        : '暂无文章';
      summary.append(rangeText);

      const sizeLabel = document.createElement('label');
      sizeLabel.className = 'pager-size';
      const sizeText = document.createElement('span');
      sizeText.textContent = '每页';
      const sizeSelect = document.createElement('select');
      sizeSelect.setAttribute('aria-label', '每页显示篇数');
      for (const value of sizes) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = value === 'all' ? '全部' : value;
        option.selected = value === pageSize;
        sizeSelect.append(option);
      }
      sizeLabel.append(sizeText, sizeSelect);
      summary.append(sizeLabel);

      const links = document.createElement('div');
      links.className = 'pager-links';
      links.append(pageLink('上一页', page - 1, 'pager-nav pager-prev', page === 1));

      for (const item of paginationItems(page, count)) {
        if (item === 'ellipsis') {
          const ellipsis = document.createElement('span');
          ellipsis.className = 'pager-ellipsis';
          ellipsis.textContent = '…';
          ellipsis.setAttribute('aria-hidden', 'true');
          links.append(ellipsis);
          continue;
        }

        const link = pageLink(String(item), item, 'pager-number');
        link.setAttribute('aria-label', `第 ${item} 页`);
        if (item === page) {
          link.setAttribute('aria-current', 'page');
        }
        links.append(link);
      }

      links.append(pageLink('下一页', page + 1, 'pager-nav pager-next', page === count));
      pages.classList.add('pagination');
      pages.replaceChildren(summary, links);
      pages.hidden = false;

      sizeSelect.addEventListener('change', () => {
        if (!isPageSize(sizeSelect.value) || sizeSelect.value === pageSize) {
          return;
        }
        pageSize = sizeSelect.value;
        writeStorage(SIZE_STORAGE_KEY, pageSize);
        page = 1;
        transition();
      });
    }

    function render() {
      const activeFilters = filters();
      const matches = rows.filter((row) => matchesFilters(row, activeFilters));
      const count = totalPages(matches.length, pageSize);
      page = Math.min(Math.max(page, 1), count);
      const range = pageRange(page, pageSize, matches.length);
      const visible = new Set(matches.slice(range.start, range.end));

      rows.forEach((row) => {
        row.element.hidden = !visible.has(row);
      });

      shown.textContent = `${matches.length} 篇`;
      const filtered = Boolean(activeFilters.category || activeFilters.year || activeFilters.original);
      reset.hidden = !filtered;
      empty.hidden = matches.length !== 0;
      renderPagination(matches.length, count, range);
    }

    function scrollToListing() {
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      window.requestAnimationFrame(() => {
        listing.scrollIntoView({
          block: 'start',
          behavior: reducedMotion ? 'auto' : 'smooth',
        });
      });
    }

    function transition() {
      render();
      pushHistory();
      scrollToListing();
    }

    function resetFilters() {
      category.value = '';
      year.value = '';
      original.setAttribute('aria-pressed', 'false');
      page = 1;
      transition();
    }

    function applyView(view, animate = false) {
      const nextView = view === 'grid' ? 'grid' : 'list';
      const changed = rowsElement.classList.contains('grid') !== (nextView === 'grid');

      if (animate && changed) {
        rowsElement.classList.add('switching');
        window.clearTimeout(switchTimer);
        switchTimer = window.setTimeout(() => rowsElement.classList.remove('switching'), 180);
      }

      rowsElement.classList.toggle('grid', nextView === 'grid');
      gridButton?.setAttribute('aria-pressed', String(nextView === 'grid'));
      listButton?.setAttribute('aria-pressed', String(nextView === 'list'));
      if (animate) writeStorage(VIEW_STORAGE_KEY, nextView);
    }

    function readLocationState(fallbackState = null) {
      const url = new URL(window.location.href);
      const params = url.searchParams;
      const legacyPath = front ? url.pathname.match(/^\/page\/([1-9]\d*)\/?$/u) : null;
      const storedSize = readStorage(SIZE_STORAGE_KEY);
      const rawSize = params.get('size');
      let size = defaultSize;
      let canonical = Boolean(legacyPath);

      // A bookmarked path keeps its original page boundary even with tracking parameters.
      if (isPageSize(rawSize)) {
        size = rawSize;
      } else if (legacyPath) {
        size = legacySize;
      } else if (isPageSize(fallbackState?.size)) {
        size = fallbackState.size;
      } else if (isPageSize(storedSize)) {
        size = storedSize;
      }

      if (params.has('size') && !isPageSize(rawSize)) {
        canonical = true;
      }

      const rawPage = params.get('page') ?? legacyPath?.[1] ?? null;
      const nextPage = rawPage === null ? 1 : parsePage(rawPage);
      if (params.has('page') && String(nextPage) !== params.get('page')) {
        canonical = true;
      }

      const rawCategory = params.get('category') ?? '';
      const nextCategory = hasOption(category, rawCategory) ? rawCategory : '';
      if (params.has('category') && (!nextCategory || nextCategory !== rawCategory)) {
        canonical = true;
      }

      const rawYear = params.get('year') ?? '';
      const nextYear = hasOption(year, rawYear) ? rawYear : '';
      if (params.has('year') && (!nextYear || nextYear !== rawYear)) {
        canonical = true;
      }

      const nextOriginal = params.get('original') === '1';
      if (params.has('original') && !nextOriginal) {
        canonical = true;
      }

      const hasManagedParams = MANAGED_PARAMS.some((key) => params.has(key));
      if (hasManagedParams && !params.has('size')) {
        canonical = true;
      }

      return {
        page: nextPage,
        size,
        category: nextCategory,
        year: nextYear,
        original: nextOriginal,
        canonical,
        legacy: Boolean(legacyPath),
      };
    }

    function applyLocationState(fallbackState = null) {
      const next = readLocationState(fallbackState);
      category.value = next.category;
      year.value = next.year;
      original.setAttribute('aria-pressed', String(next.original));
      pageSize = next.size;
      page = next.page;

      const requestedPage = page;
      render();
      const pageWasClamped = page !== requestedPage;
      if (next.canonical || pageWasClamped) {
        // Preserve an empty fragment after the reader has explicitly returned to the top.
        replaceHistory(stateUrl(page, next.legacy ? listing.id : window.location.hash));
      } else {
        replaceHistory();
      }

      if (next.legacy) {
        scrollToListing();
      }
    }

    const savedView = readStorage(VIEW_STORAGE_KEY);
    const defaultView = rowsElement.classList.contains('grid') ? 'grid' : 'list';
    applyView(savedView === 'grid' || savedView === 'list' ? savedView : defaultView);
    gridButton?.addEventListener('click', () => applyView('grid', true));
    listButton?.addEventListener('click', () => applyView('list', true));

    category.addEventListener('change', () => {
      page = 1;
      transition();
    });
    year.addEventListener('change', () => {
      page = 1;
      transition();
    });
    original.addEventListener('click', () => {
      const pressed = original.getAttribute('aria-pressed') === 'true';
      original.setAttribute('aria-pressed', String(!pressed));
      page = 1;
      transition();
    });
    reset.addEventListener('click', resetFilters);
    clear.addEventListener('click', resetFilters);

    pages.addEventListener('click', (event) => {
      const link = event.target.closest?.('a[data-page]');
      if (!link || !pages.contains(link)) {
        return;
      }
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }

      const targetPage = parsePage(link.dataset.page);
      event.preventDefault();
      if (targetPage === page) {
        return;
      }
      page = targetPage;
      transition();
    });

    window.addEventListener('popstate', (event) => {
      applyLocationState(event.state?.inkwellListing || null);
    });

    applyLocationState(history.state?.inkwellListing || null);
    listing.dataset.ready = 'true';
  }

  if (typeof document !== 'undefined') {
    initListing();
  }
})();
