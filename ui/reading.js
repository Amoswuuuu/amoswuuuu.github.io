(() => {
  "use strict";

  const STORAGE_KEYS = {
    progress: "inkwell:reading-progress:v2",
    fontSize: "inkwell:reading-size:v2",
  };
  const DEFAULT_FONT_SIZE = 19;
  const MIN_FONT_SIZE = 16;
  const MAX_FONT_SIZE = 24;
  const SAVE_DELAY = 450;

  const toast = document.querySelector("body > #toast") || document.querySelector(".article-footer #share-status");
  let toastTimer = 0;

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
  }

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
      return true;
    } catch {
      return false;
    }
  }

  function removeStorage(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // 隐私模式下存储可能不可用，界面仍可正常工作。
    }
  }

  function showToast(message) {
    if (!toast) {
      return;
    }

    window.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add("visible");
    toastTimer = window.setTimeout(() => {
      toast.classList.remove("visible");
      toast.textContent = "";
    }, 2200);
  }

  function fallbackCopy(text) {
    const field = document.createElement("textarea");
    const activeElement = document.activeElement;

    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.inset = "-9999px auto auto -9999px";
    document.body.append(field);
    field.select();
    field.setSelectionRange(0, field.value.length);

    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }

    field.remove();
    if (activeElement instanceof HTMLElement) {
      activeElement.focus({ preventScroll: true });
    }
    return copied;
  }

  async function copyText(text) {
    try {
      if (window.isSecureContext && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      return fallbackCopy(text);
    }

    return fallbackCopy(text);
  }

  function openDialog(dialog) {
    if (!dialog || dialog.open) {
      return;
    }

    if (typeof dialog.showModal === "function") {
      dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
  }

  function closeDialog(dialog) {
    if (!dialog?.open) {
      return;
    }

    if (typeof dialog.close === "function") {
      dialog.close();
    } else {
      dialog.removeAttribute("open");
    }
  }

  function readProgressRecord() {
    const raw = readStorage(STORAGE_KEYS.progress);
    if (!raw) {
      return null;
    }

    try {
      const record = JSON.parse(raw);
      const validSlug = typeof record.slug === "string" && record.slug.trim().length > 0;
      const validTitle = typeof record.title === "string" && record.title.trim().length > 0;
      const progress = Number(record.progress);

      if (!validSlug || !validTitle || !Number.isFinite(progress)) {
        return null;
      }

      return {
        slug: record.slug,
        title: record.title.trim(),
        progress: clamp(progress, 0, 100),
        anchor: typeof record.anchor === "string" ? record.anchor : "",
        block: Number.isInteger(record.block) ? record.block : -1,
        fraction: Number.isFinite(record.fraction) ? clamp(record.fraction, 0, 1) : 0,
        updatedAt: Number(record.updatedAt) || 0,
      };
    } catch {
      return null;
    }
  }

  function initHomeResume() {
    const resume = document.querySelector(".stream > .resume");
    if (!resume) {
      return;
    }

    const record = readProgressRecord();
    const row = record && [...document.querySelectorAll(".row[data-slug]")]
      .find((item) => item.dataset.slug === record.slug);
    const postLink = row?.querySelector("h3 a[href]");
    if (!postLink || record.progress < 1 || record.progress >= 99) {
      resume.replaceChildren();
      resume.hidden = true;
      return;
    }

    const link = document.createElement("a");
    const label = document.createElement("small");
    const title = document.createElement("strong");
    const clear = document.createElement("button");
    // Use the real listing link, including its escaping and path prefix.
    const url = new URL(postLink.href);
    url.searchParams.set("resume", "1");
    url.hash = record.anchor ? encodeURIComponent(record.anchor.toWellFormed?.() ?? record.anchor) : "";
    link.href = url.href;
    link.setAttribute("aria-label", `继续阅读《${record.title}》，上次读到 ${Math.round(record.progress)}％`);
    label.textContent = `继续阅读，已读 ${Math.round(record.progress)}％`;
    title.textContent = record.title;
    link.append(label, title);

    clear.type = "button";
    clear.textContent = "清除记录";
    clear.setAttribute("aria-label", `清除《${record.title}》的阅读记录`);
    clear.addEventListener("click", () => {
      removeStorage(STORAGE_KEYS.progress);
      resume.replaceChildren();
      resume.hidden = true;
      showToast("阅读记录已清除");
    });

    resume.replaceChildren(link, clear);
    resume.hidden = false;
  }

  function syncOutline(article, headings) {
    const links = [];
    const empty = headings.length === 0;
    for (const element of article.querySelectorAll(".outline-head, button#open-toc, dialog#mobile-toc")) {
      element.hidden = empty;
    }
    for (const toc of article.querySelectorAll(".rail .toc, .reader-sheet .toc")) {
      toc.hidden = empty;
      const existing = [...toc.querySelectorAll("a")];
      // Raw HTML and MDX can add headings outside Astro's Markdown heading list.
      const matches = existing.length === headings.length && existing.every((link, index) =>
        link.getAttribute("href") === "#" + encodeURIComponent(headings[index].id)
      );
      if (!matches) {
        const items = headings.map((heading) => {
          const link = document.createElement("a");
          link.href = "#" + encodeURIComponent(heading.id);
          link.dataset.level = heading.localName;
          link.textContent = heading.textContent.trim() || heading.id;
          return link;
        });
        toc.replaceChildren(...items);
      }
      links.push(...toc.querySelectorAll("a"));
    }
    return links;
  }

  function initReading(article) {
    const slug = article.dataset.slug;
    const articleTitle = article.dataset.title?.trim() || document.title;
    const prose = article.querySelector(".story > .prose");
    if (!slug || !prose) return;

    const canonical = document.querySelector('link[rel="canonical"]')?.href
      || new URL(window.location.pathname, window.location.origin).href;
    const progressBar = document.querySelector(".top #progress");
    const percentOutput = article.querySelector(".rail #percent");
    const currentOutput = article.querySelector(".reader-bar #current");
    const footer = article.querySelector(".article-footer");
    const readerBar = article.querySelector(".reader-bar");
    const headings = [...prose.querySelectorAll("h2[id], h3[id], h4[id]")]
      .filter(heading => heading.id && !heading.closest('[hidden], [aria-hidden="true"], .sr-only'));
    const headingById = new Map(headings.map((heading) => [heading.id, heading]));
    const tocLinks = syncOutline(article, headings);
    const mobileToc = article.querySelector("dialog#mobile-toc");
    const mobileSettings = article.querySelector("dialog#mobile-settings");
    const openTocButton = article.querySelector("button#open-toc");
    const settingsButton = article.querySelector("button#settings");
    const exitButton = article.querySelector("button#exit");
    const focusButton = article.querySelector("button#focus");
    const mobileFocusButton = article.querySelector("button#mobile-focus");
    const focusTool = article.querySelector("button#focus-tool");
    const fontPanel = article.querySelector(".font-control #font-panel");
    const fontToggle = article.querySelector("button#font-toggle");
    const fontGroup = article.querySelector(".font-control");
    const savedRecord = readProgressRecord();
    const resumeRequested = () => new URLSearchParams(window.location.search).get("resume") === "1";
    const header = document.querySelector("header.top");
    const headerBottom = () => header?.getBoundingClientRect().bottom ?? 0;
    if (progressBar) {
      progressBar.setAttribute("role", "progressbar");
      progressBar.setAttribute("aria-label", "文章阅读进度");
      progressBar.setAttribute("aria-valuemin", "0");
      progressBar.setAttribute("aria-valuemax", "100");
    }
    let focusReturn = null;
    let activeHeading = null;
    let currentProgress = 0;
    let scrollFrame = 0;
    let saveTimer = 0;
    let lastActiveId = null;
    let readingWidth = window.innerWidth;
    let lastPosition = null;

    function fragmentFor(link) {
      const href = link.getAttribute("href") || "";
      if (!href.startsWith("#")) {
        return "";
      }
      try {
        return decodeURIComponent(href.slice(1));
      } catch {
        return href.slice(1);
      }
    }

    function keepTocLinkVisible(link) {
      const toc = link.closest(".toc");
      if (!toc || toc.clientHeight === 0 || toc.scrollHeight <= toc.clientHeight) {
        return;
      }

      const tocRect = toc.getBoundingClientRect();
      const linkRect = link.getBoundingClientRect();
      const margin = 12;

      if (linkRect.top < tocRect.top + margin) {
        toc.scrollTop -= tocRect.top + margin - linkRect.top;
      } else if (linkRect.bottom > tocRect.bottom - margin) {
        toc.scrollTop += linkRect.bottom - tocRect.bottom + margin;
      }
    }

    function setActiveHeading(heading) {
      const activeId = heading?.id || "";
      if (activeId === lastActiveId) return;
      activeHeading = heading;

      for (const link of tocLinks) {
        const isCurrent = activeId !== "" && fragmentFor(link) === activeId;
        if (isCurrent) {
          link.setAttribute("aria-current", "true");
        } else {
          link.removeAttribute("aria-current");
        }
      }

      if (currentOutput) {
        currentOutput.textContent = heading?.textContent?.trim() || articleTitle;
      }
      const copyLabel = activeId ? "复制当前章节链接" : "复制文章链接";
      for (const button of article.querySelectorAll('[data-copy-scope="section"]')) {
        button.setAttribute("aria-label", copyLabel);
        button.title = copyLabel;
      }

      if (activeId) {
        for (const link of tocLinks) {
          if (fragmentFor(link) === activeId) {
            keepTocLinkVisible(link);
          }
        }
      }
      lastActiveId = activeId;
    }

    function articleMetrics() {
      // The recommendations and asynchronously sized discussion are outside the reading range.
      const articleTop = article.getBoundingClientRect().top + window.scrollY;
      const articleEnd = footer.getBoundingClientRect().bottom + window.scrollY;
      const viewport = window.innerHeight - readerBar.offsetHeight;
      const scrollRange = Math.max(1, articleEnd - articleTop - viewport);
      const consumed = clamp(window.scrollY - articleTop, 0, scrollRange);
      return {
        articleTop,
        scrollRange,
        progress: consumed / scrollRange,
      };
    }

    // Keep the same paragraph and fractional offset when the viewport or text size changes.
    function readingPosition() {
      const line = headerBottom() + 19;
      const blocks = prose.children;
      for (let block = 0; block < blocks.length; block++) {
        const bounds = blocks[block].getBoundingClientRect();
        if (bounds.bottom < line || !bounds.height) continue;
        if (bounds.top > line + 48) return null;
        return { block, fraction: clamp((line - bounds.top) / bounds.height, 0, 1) };
      }
      return null;
    }

    function restorePosition(position) {
      const node = prose.children[position?.block];
      if (!node) return false;
      const line = headerBottom() + 19;
      const bounds = node.getBoundingClientRect();
      window.scrollBy(0, bounds.top + bounds.height * position.fraction - line);
      return true;
    }

    function findActiveHeading(progress) {
      if (headings.length === 0) {
        return null;
      }
      const marker = Math.max(headerBottom() + 26, clamp(window.innerHeight * 0.2, 96, 180));
      const atBottom = progress >= 0.995
        && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1;
      let active = null;
      for (const heading of headings) {
        const bounds = heading.getBoundingClientRect();
        if (!bounds.height) continue;
        if (!atBottom && bounds.top > marker) {
          break;
        }
        active = heading;
      }
      return active;
    }

    function updateReadingState() {
      if (readingWidth !== window.innerWidth) {
        readingWidth = window.innerWidth;
        if (lastPosition) restorePosition(lastPosition);
      }
      const metrics = articleMetrics();
      currentProgress = metrics.progress * 100;
      lastPosition = readingPosition();

      if (progressBar) {
        progressBar.style.width = `${currentProgress.toFixed(2)}%`;
        progressBar.setAttribute("aria-valuenow", String(Math.round(currentProgress)));
      }
      if (percentOutput) {
        percentOutput.textContent = `${Math.round(currentProgress)}%`;
      }

      setActiveHeading(findActiveHeading(metrics.progress));
    }

    function queueReadingUpdate() {
      if (scrollFrame !== 0) {
        return;
      }
      scrollFrame = window.requestAnimationFrame(() => {
        scrollFrame = 0;
        updateReadingState();
      });
    }

    function progressRecord() {
      return {
        slug,
        title: articleTitle,
        progress: Number(currentProgress.toFixed(1)),
        anchor: activeHeading?.id || "",
        ...lastPosition,
        updatedAt: Date.now(),
      };
    }

    function saveProgress() {
      window.clearTimeout(saveTimer);
      saveTimer = 0;
      if (currentProgress < 1) return;
      writeStorage(STORAGE_KEYS.progress, JSON.stringify(progressRecord()));
    }

    function scheduleProgressSave() {
      window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(saveProgress, SAVE_DELAY);
    }

    function restoreSavedProgress() {
      if (!resumeRequested() || savedRecord?.slug !== slug) {
        return;
      }

      if (!restorePosition(savedRecord)) {
        const metrics = articleMetrics();
        const target = metrics.articleTop + metrics.scrollRange * (savedRecord.progress / 100);
        window.scrollTo({ top: target, behavior: "auto" });
      }
      updateReadingState();
    }

    function canonicalUrl(anchor = "") {
      const url = new URL(canonical);
      url.hash = anchor ? encodeURIComponent(anchor) : "";
      return url.href;
    }

    function toggleFontPanel(show) {
      fontPanel.hidden = !show;
      fontToggle.setAttribute("aria-expanded", String(show));
      if (!show) return;
      const above = fontToggle.getBoundingClientRect().top - headerBottom();
      fontPanel.classList.toggle("below", above < fontPanel.offsetHeight + 15);
    }

    function setFocusMode(enabled, trigger) {
      toggleFontPanel(false);
      const position = document.body.classList.contains("focus") !== enabled ? readingPosition() : null;
      document.body.classList.toggle("focus", enabled);
      if (exitButton) {
        exitButton.hidden = !enabled;
      }
      focusButton?.setAttribute("aria-pressed", String(enabled));
      mobileFocusButton?.setAttribute("aria-pressed", String(enabled));
      focusTool.setAttribute("aria-pressed", String(enabled));
      if (enabled) {
        focusReturn = trigger;
        exitButton.focus({ preventScroll: true });
      } else {
        focusReturn?.focus({ preventScroll: true });
        focusReturn = null;
      }
      if (position) restorePosition(position);
      queueReadingUpdate();
    }

    function initFontSize() {
      const storedSize = readStorage(STORAGE_KEYS.fontSize);
      const parsedSize = storedSize === null ? DEFAULT_FONT_SIZE : Number(storedSize);
      let size = Number.isFinite(parsedSize)
        ? clamp(Math.round(parsedSize), MIN_FONT_SIZE, MAX_FONT_SIZE)
        : DEFAULT_FONT_SIZE;
      const desktopOutput = article.querySelector("output#font-size");
      const mobileOutput = article.querySelector("output#mobile-size");
      const controls = [
        [article.querySelector("button#smaller"), -1],
        [article.querySelector("button#larger"), 1],
        [article.querySelector("button#size-minus"), -1],
        [article.querySelector("button#size-plus"), 1],
      ];

      function applySize(nextSize, persist = true) {
        const position = persist ? readingPosition() : null;
        size = clamp(Math.round(nextSize), MIN_FONT_SIZE, MAX_FONT_SIZE);
        document.documentElement.style.setProperty("--reading-size", `${size}px`);
        if (desktopOutput) {
          desktopOutput.textContent = String(size);
        }
        if (mobileOutput) {
          mobileOutput.textContent = String(size);
        }
        for (const [button, direction] of controls) {
          if (button) {
            button.disabled = direction < 0 ? size <= MIN_FONT_SIZE : size >= MAX_FONT_SIZE;
          }
        }
        if (persist) {
          writeStorage(STORAGE_KEYS.fontSize, String(size));
          if (position) restorePosition(position);
        }
        queueReadingUpdate();
      }

      for (const [button, direction] of controls) {
        button?.addEventListener("click", () => applySize(size + direction));
      }
      for (const id of ["button#reset-font", "button#size-reset"]) {
        article.querySelector(id).addEventListener("click", () => applySize(DEFAULT_FONT_SIZE));
      }
      fontToggle.addEventListener("click", () => toggleFontPanel(fontPanel.hidden));
      document.addEventListener("pointerdown", event => {
        if (!fontPanel.hidden && !fontGroup.contains(event.target)) toggleFontPanel(false);
      });
      document.addEventListener("focusin", event => {
        if (!fontPanel.hidden && !fontGroup.contains(event.target)) toggleFontPanel(false);
      });
      fontGroup.addEventListener("keydown", event => {
        if (event.key === "Escape" && !fontPanel.hidden) {
          toggleFontPanel(false);
          fontToggle.focus({ preventScroll: true });
        }
      });
      matchMedia("(max-width: 840px)").addEventListener("change", () => {
        toggleFontPanel(false);
        closeDialog(mobileToc);
        closeDialog(mobileSettings);
      });
      applySize(size, false);
    }

    openTocButton?.addEventListener("click", () => {
      openDialog(mobileToc);
      const selected = mobileToc.querySelector('[aria-current="true"]');
      if (selected) keepTocLinkVisible(selected);
    });
    settingsButton?.addEventListener("click", () => openDialog(mobileSettings));
    article.querySelector("button#hide-toc")?.addEventListener("click", () => closeDialog(mobileToc));
    article.querySelector("button#hide-settings")?.addEventListener("click", () => closeDialog(mobileSettings));

    mobileToc?.addEventListener("click", (event) => {
      if (event.target === mobileToc || event.target.closest("a[href^='#']")) {
        closeDialog(mobileToc);
      }
    });
    mobileSettings?.addEventListener("click", (event) => {
      if (event.target === mobileSettings) {
        closeDialog(mobileSettings);
      }
    });

    for (const link of tocLinks) {
      link.addEventListener("click", () => {
        const heading = headingById.get(fragmentFor(link));
        if (heading) {
          setActiveHeading(heading);
          scheduleProgressSave();
        }
      });
    }

    focusButton?.addEventListener("click", () => {
      setFocusMode(true, focusButton);
    });
    focusTool.addEventListener("click", () => setFocusMode(true, focusTool));
    article.querySelector(".abstract")?.addEventListener("toggle", queueReadingUpdate);
    mobileFocusButton?.addEventListener("click", () => {
      closeDialog(mobileSettings);
      setFocusMode(true, settingsButton);
    });
    exitButton?.addEventListener("click", () => setFocusMode(false));

    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !document.body.classList.contains("focus")) {
        return;
      }
      if (!document.querySelector("dialog[open]")) {
        setFocusMode(false);
      }
    });

    const nativeShare = article.querySelector("button#share-native");
    if (nativeShare && typeof navigator.share === "function") {
      nativeShare.hidden = false;
      nativeShare.addEventListener("click", async () => {
        try {
          await navigator.share({ title: articleTitle, url: canonicalUrl() });
        } catch (error) {
          if (error.name !== "AbortError") showToast("可用复制链接分享本文");
        }
      });
    }
    let feedbackTimer;
    article.addEventListener("click", async (event) => {
      const copyButton = event.target.closest("button[data-copy-scope]");
      if (!copyButton) {
        return;
      }

      event.preventDefault();
      const wholeArticle = copyButton.dataset.copyScope === "article";
      const anchor = wholeArticle ? "" : findActiveHeading(articleMetrics().progress)?.id || "";
      const copied = await copyText(canonicalUrl(anchor));
      if (copied) {
        const label = copyButton.querySelector(".share-text");
        if (label) {
          label.textContent = "已复制";
          clearTimeout(feedbackTimer);
          feedbackTimer = setTimeout(() => { label.textContent = "复制链接"; }, 1900);
        }
        showToast(anchor ? "章节链接已复制" : "文章链接已复制");
      } else {
        showToast("复制失败，请手动复制地址");
      }
    });

    window.addEventListener("scroll", () => {
      queueReadingUpdate();
      scheduleProgressSave();
    }, { passive: true });
    window.addEventListener("resize", queueReadingUpdate, { passive: true });
    window.addEventListener("pagehide", saveProgress);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        saveProgress();
      }
    });

    initFontSize();
    if ("ResizeObserver" in window) {
      new ResizeObserver(queueReadingUpdate).observe(article);
    }
    article.addEventListener("load", queueReadingUpdate, true);
    setFocusMode(false);
    updateReadingState();

    if (resumeRequested() && savedRecord?.slug === slug) {
      Promise.resolve(document.fonts?.ready).then(() => window.requestAnimationFrame(restoreSavedProgress));
    }
    window.requestAnimationFrame(queueReadingUpdate);
  }

  initHomeResume();
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) initHomeResume();
  });
  const article = document.querySelector("article#reading");
  if (article) {
    initReading(article);
  }
})();
