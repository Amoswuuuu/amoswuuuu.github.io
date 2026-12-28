(() => {
  'use strict';

  const dialog = document.querySelector('#find');
  const openButton = document.querySelector('#search-btn');
  const closeButton = document.querySelector('#close-find');
  const queryInput = document.querySelector('#query');
  const suggestions = document.querySelector('#suggest');
  const report = document.querySelector('#report');
  const results = document.querySelector('#results');

  if (!dialog || !openButton || !closeButton || !queryInput || !suggestions || !report || !results) {
    return;
  }

  const state = {
    activeIndex: -1,
    hits: [],
    indexPromise: null,
    lastFocus: null,
    searchVersion: 0,
    timer: 0,
  };

  queryInput.setAttribute('aria-controls', 'results');
  queryInput.setAttribute('aria-autocomplete', 'list');

  function stringValue(value) {
    return typeof value === 'string' ? value : '';
  }

  function stringList(value) {
    return Array.isArray(value) ? value.map(stringValue).filter(Boolean) : [];
  }

  function folded(value) {
    return stringValue(value).toLocaleLowerCase();
  }

  function parseTerms(value) {
    const terms = [];
    const seen = new Set();
    const matcher = /"([^"]+)"|“([^”]+)”|‘([^’]+)’|'([^']+)'|(\S+)/gu;
    let match;

    while ((match = matcher.exec(stringValue(value))) !== null) {
      const term = stringValue(match[1] || match[2] || match[3] || match[4] || match[5]).trim();
      const key = folded(term);
      if (term && !seen.has(key)) {
        seen.add(key);
        terms.push({ value: term, folded: key });
      }
    }

    return terms;
  }

  function normalisePost(rawPost, includeSections) {
    const rawSections = includeSections && Array.isArray(rawPost?.sections) ? rawPost.sections : [];
    const sections = rawSections.map((section) => ({
      id: stringValue(section?.id),
      title: stringValue(section?.title),
      text: stringValue(section?.text),
    }));

    return {
      slug: stringValue(rawPost?.slug),
      title: stringValue(rawPost?.title),
      description: stringValue(rawPost?.description),
      categories: stringList(rawPost?.categories),
      tags: stringList(rawPost?.tags),
      date: stringValue(rawPost?.date),
      sections,
    };
  }

  function normalisePayload(payload, mode) {
    const rows = mode === 'full' ? payload : payload?.posts;
    if (!Array.isArray(rows)) {
      throw new TypeError('搜索索引格式不正确。');
    }

    const posts = rows
      .map((post) => normalisePost(post, mode === 'full'))
      .filter((post) => post.slug);

    if (rows.length && !posts.length) {
      throw new TypeError('搜索索引没有可用文章。');
    }

    return { mode, posts };
  }

  async function requestJson(path) {
    const response = await fetch(path, {
      cache: 'default',
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      throw new Error(`读取 ${path} 失败：${response.status}`);
    }

    return response.json();
  }

  async function loadIndex() {
    if (!state.indexPromise) {
      state.indexPromise = (async () => {
        try {
          const chapters = await requestJson('/chapters.json');
          return normalisePayload(chapters, 'full');
        } catch (chapterError) {
          const posts = await requestJson('/api/posts.json');
          return { ...normalisePayload(posts, 'titles'), chapterError };
        }
      })().catch(error => {
        state.indexPromise = null;
        throw error;
      });
    }

    return state.indexPromise;
  }

  function hitCount(text, terms) {
    const haystack = folded(text);
    return terms.reduce((count, term) => count + Number(haystack.includes(term.folded)), 0);
  }

  function includesEvery(text, terms) {
    const haystack = folded(text);
    return terms.every((term) => haystack.includes(term.folded));
  }

  function unique(values) {
    return [...new Set(values.filter(Boolean))];
  }

  function fullMatch(post, terms, order) {
    const allText = [
      post.title,
      post.description,
      ...post.categories,
      ...post.tags,
      ...post.sections.flatMap((section) => [section.title, section.text]),
    ].join('\n');

    if (!includesEvery(allText, terms)) {
      return null;
    }

    const titleHits = hitCount(post.title, terms);
    const descriptionHits = hitCount(post.description, terms);
    const taxonomyHits = hitCount([...post.categories, ...post.tags].join('\n'), terms);
    const sectionMatches = post.sections
      .map((section, sectionOrder) => {
        const titleCount = hitCount(section.title, terms);
        const bodyCount = hitCount(section.text, terms);
        const matchedTerms = terms.filter((term) => {
          return folded(section.title).includes(term.folded) || folded(section.text).includes(term.folded);
        }).length;

        return { section, sectionOrder, titleCount, bodyCount, matchedTerms };
      })
      .filter((match) => match.matchedTerms > 0)
      .sort((left, right) => {
        return right.matchedTerms - left.matchedTerms
          || right.titleCount - left.titleCount
          || right.bodyCount - left.bodyCount
          || left.sectionOrder - right.sectionOrder;
      });

    const bestSection = sectionMatches[0] || null;
    const titleIsCompleteMatch = titleHits === terms.length;
    const targetSection = !titleIsCompleteMatch && bestSection?.section.id ? bestSection.section : null;
    const chapterTitles = unique(sectionMatches
      .filter((match) => match.section.id && match.section.title)
      .map((match) => match.section.title));
    const matchingTaxonomy = unique([...post.categories, ...post.tags].filter((item) => hitCount(item, terms)));

    let context = '';
    if (bestSection?.bodyCount) {
      context = bestSection.section.text;
    } else if (descriptionHits) {
      context = post.description;
    } else if (bestSection) {
      context = bestSection.section.text;
    }
    context ||= post.description || post.sections.find((section) => section.text)?.text || '';

    const sectionTitleHits = sectionMatches.reduce((total, match) => total + match.titleCount, 0);
    const sectionBodyHits = sectionMatches.reduce((total, match) => total + match.bodyCount, 0);
    const score = titleHits * 1000
      + sectionTitleHits * 200
      + sectionBodyHits * 50
      + descriptionHits * 20
      + taxonomyHits * 10;

    return {
      post,
      order,
      score,
      targetSection,
      chapterTitles,
      matchingTaxonomy,
      matchedSections: sectionMatches.filter((match) => match.section.id && match.section.title).length,
      context,
    };
  }

  function titleMatch(post, terms, order) {
    if (!includesEvery(post.title, terms)) {
      return null;
    }

    return {
      post,
      order,
      score: hitCount(post.title, terms),
      targetSection: null,
      chapterTitles: [],
      matchingTaxonomy: [],
      matchedSections: 0,
      context: post.description,
    };
  }

  function search(index, terms) {
    const matcher = index.mode === 'full' ? fullMatch : titleMatch;
    return index.posts
      .map((post, order) => matcher(post, terms, order))
      .filter(Boolean)
      .sort((left, right) => right.score - left.score || left.order - right.order);
  }

  function compactText(value) {
    return stringValue(value).replace(/[\s\u00a0]+/gu, ' ').trim();
  }

  function snippet(value, terms, limit = 190) {
    const text = compactText(value);
    if (text.length <= limit) {
      return text;
    }

    const haystack = folded(text);
    const firstMatch = terms.reduce((position, term) => {
      const found = haystack.indexOf(term.folded);
      if (found < 0) {
        return position;
      }
      return position < 0 ? found : Math.min(position, found);
    }, -1);
    const centre = firstMatch < 0 ? 0 : firstMatch;
    let start = Math.max(0, centre - 58);
    let end = Math.min(text.length, start + limit);

    if (end - start < limit) {
      start = Math.max(0, end - limit);
    }

    return `${start ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
  }

  function appendHighlighted(element, value, terms) {
    const text = stringValue(value);
    const haystack = folded(text);
    let cursor = 0;

    while (cursor < text.length) {
      let next = null;

      for (const term of terms) {
        const position = haystack.indexOf(term.folded, cursor);
        if (position < 0) {
          continue;
        }

        if (!next || position < next.position || (position === next.position && term.value.length > next.length)) {
          next = { position, length: term.value.length };
        }
      }

      if (!next) {
        element.append(document.createTextNode(text.slice(cursor)));
        break;
      }

      if (next.position > cursor) {
        element.append(document.createTextNode(text.slice(cursor, next.position)));
      }

      const mark = document.createElement('mark');
      mark.textContent = text.slice(next.position, next.position + next.length);
      element.append(mark);
      cursor = next.position + next.length;
    }

    if (!text) {
      element.textContent = '';
    }
  }

  function formatDate(value) {
    if (value.includes('T') && Number.isFinite(Date.parse(value))) {
      value = new Intl.DateTimeFormat('sv-SE', { timeZone: dialog.dataset.timezone }).format(new Date(value));
    }
    const match = stringValue(value).match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/u);
    if (!match) {
      return '';
    }

    return `${match[1]}.${match[2].padStart(2, '0')}.${match[3].padStart(2, '0')}`;
  }

  function resultHref(match) {
    const path = match.post.slug.split('/').map(encodeURIComponent).join('/');
    const base = '/posts/' + path + '/';
    return match.targetSection?.id ? `${base}#${encodeURIComponent(match.targetSection.id)}` : base;
  }

  function resultMeta(match) {
    const date = formatDate(match.post.date);
    const categories = match.post.categories.join('、');
    const matchedTags = match.matchingTaxonomy
      .filter((item) => !match.post.categories.includes(item))
      .map((item) => `#${item}`)
      .join('、');
    return [date, categories, matchedTags].filter(Boolean).join('　·　');
  }

  function setActiveHit(index, shouldScroll = false) {
    state.hits.forEach((hit) => hit.removeAttribute('aria-current'));

    if (!state.hits.length) {
      state.activeIndex = -1;
      return;
    }

    const wrappedIndex = (index + state.hits.length) % state.hits.length;
    state.activeIndex = wrappedIndex;
    state.hits[wrappedIndex].setAttribute('aria-current', 'true');

    if (shouldScroll) {
      state.hits[wrappedIndex].scrollIntoView({ block: 'nearest' });
    }
  }

  function renderMatches(matches, terms) {
    const fragment = document.createDocumentFragment();

    for (const match of matches) {
      const link = document.createElement('a');
      link.className = 'hit';
      link.href = resultHref(match);

      const meta = document.createElement('small');
      appendHighlighted(meta, resultMeta(match), terms);
      if (meta.textContent) {
        link.append(meta);
      }

      const title = document.createElement('strong');
      appendHighlighted(title, match.post.title || '未命名文章', terms);
      link.append(title);

      if (match.chapterTitles.length) {
        const chapter = document.createElement('span');
        chapter.className = 'chapter';
        const shown = match.chapterTitles.slice(0, 3);
        const remaining = match.chapterTitles.length - shown.length;
        const label = `${shown.join('　·　')}${remaining ? `　等 ${match.chapterTitles.length} 个章节` : ''}`;
        appendHighlighted(chapter, label, terms);
        link.append(chapter);
      }

      const context = document.createElement('p');
      appendHighlighted(context, snippet(match.context, terms) || '点击阅读全文。', terms);
      link.append(context);

      link.addEventListener('mouseenter', () => setActiveHit(state.hits.indexOf(link)));
      link.addEventListener('focus', () => setActiveHit(state.hits.indexOf(link)));
      fragment.append(link);
    }

    results.replaceChildren(fragment);
    state.hits = [...results.querySelectorAll('a.hit')];
    setActiveHit(state.hits.length ? 0 : -1);
  }

  function clearResults() {
    results.replaceChildren();
    state.hits = [];
    state.activeIndex = -1;
  }

  function setBusy(isBusy) {
    if (isBusy) {
      dialog.setAttribute('aria-busy', 'true');
    } else {
      dialog.removeAttribute('aria-busy');
    }
  }

  async function runSearch(rawQuery) {
    const version = ++state.searchVersion;
    const terms = parseTerms(rawQuery);
    const visibleQuery = stringValue(rawQuery).trim();
    suggestions.hidden = terms.length > 0;
    clearResults();

    if (!terms.length) {
      report.textContent = '';
      setBusy(false);
      return;
    }

    report.textContent = '正在加载全文索引……';
    setBusy(true);

    try {
      const index = await loadIndex();
      if (version !== state.searchVersion) {
        return;
      }

      const matches = search(index, terms);
      renderMatches(matches, terms);
      const matchedSections = matches.reduce((total, match) => total + match.matchedSections, 0);

      if (index.mode === 'titles') {
        report.textContent = matches.length
          ? `全文索引暂不可用，当前仅搜索文章标题。找到 ${matches.length} 篇文章。`
          : `全文索引暂不可用，当前仅搜索文章标题；没有找到“${visibleQuery}”。`;
      } else if (!matches.length) {
        report.textContent = `没有找到“${visibleQuery}”。换个关键词试试。`;
      } else {
        const sectionText = matchedSections ? `，涉及 ${matchedSections} 个匹配章节` : '';
        report.textContent = `找到 ${matches.length} 篇文章${sectionText}。`;
      }
    } catch {
      if (version !== state.searchVersion) {
        return;
      }

      clearResults();
      report.textContent = '搜索索引暂时不可用，请稍后重试。';
    } finally {
      if (version === state.searchVersion) {
        setBusy(false);
      }
    }
  }

  function scheduleSearch() {
    window.clearTimeout(state.timer);

    if (!queryInput.value.trim()) {
      runSearch('');
      return;
    }

    state.timer = window.setTimeout(() => runSearch(queryInput.value), 100);
  }

  function openSearch() {
    if (!dialog.open) {
      state.lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : openButton;
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    }

    window.requestAnimationFrame(() => {
      queryInput.focus();
      queryInput.select();
    });

    if (queryInput.value.trim()) {
      runSearch(queryInput.value);
    } else {
      suggestions.hidden = false;
    }
  }

  function closeSearch() {
    if (!dialog.open) {
      return;
    }

    if (typeof dialog.close === 'function') {
      dialog.close();
    } else {
      dialog.removeAttribute('open');
      state.lastFocus?.focus();
    }
  }

  openButton.addEventListener('click', openSearch);
  closeButton.addEventListener('click', closeSearch);
  results.addEventListener('click', event => {
    const link = event.target.closest('a.hit');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (link.pathname === location.pathname) {
      event.preventDefault();
      closeSearch();
      const id = decodeURIComponent(link.hash.slice(1));
      if (link.hash && location.hash !== link.hash) {
        location.hash = link.hash;
      } else if (id) {
        document.getElementById(id)?.scrollIntoView({ block: 'start' });
      } else {
        history.replaceState(null, '', link.pathname);
        window.scrollTo({ top: 0 });
      }
    }
  });

  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeSearch();
  });

  dialog.addEventListener('close', () => {
    const url = new URL(location.href);
    if (url.searchParams.has('q')) {
      url.searchParams.delete('q');
      history.replaceState(history.state, '', url);
    }
    state.lastFocus?.focus();
  });

  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) {
      return;
    }

    const bounds = dialog.getBoundingClientRect();
    const outside = event.clientX < bounds.left
      || event.clientX > bounds.right
      || event.clientY < bounds.top
      || event.clientY > bounds.bottom;
    if (outside) {
      closeSearch();
    }
  });

  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLocaleLowerCase() === 'k') {
      event.preventDefault();
      openSearch();
    }
  });

  let composing = false;
  queryInput.addEventListener('compositionstart', () => {
    composing = true;
  });
  queryInput.addEventListener('compositionend', () => {
    composing = false;
    scheduleSearch();
  });
  queryInput.addEventListener('input', () => {
    if (!composing) {
      scheduleSearch();
    }
  });
  queryInput.addEventListener('search', scheduleSearch);

  queryInput.addEventListener('keydown', (event) => {
    if (event.isComposing) {
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      closeSearch();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveHit(state.activeIndex + 1, true);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveHit(state.activeIndex - 1, true);
    } else if (event.key === 'Enter' && state.activeIndex >= 0) {
      event.preventDefault();
      state.hits[state.activeIndex].click();
    }
  });

  suggestions.querySelectorAll('button').forEach((button) => {
    button.addEventListener('click', () => {
      queryInput.value = button.textContent.trim();
      queryInput.focus();
      runSearch(queryInput.value);
    });
  });

  const initialQuery = new URLSearchParams(window.location.search).get('q');
  if (initialQuery?.trim()) {
    queryInput.value = initialQuery;
    window.requestAnimationFrame(openSearch);
  }
})();
