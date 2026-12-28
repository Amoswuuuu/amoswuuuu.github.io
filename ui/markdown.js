// Plain article text, formulas and highlighting are available before this module runs.
for (const prose of document.querySelectorAll('.prose')) {
  for (const heading of prose.querySelectorAll('h2[id], h3[id], h4[id]')) {
    if (!heading.id || heading.querySelector('.heading-anchor')) continue;
    const anchor = document.createElement('a');
    anchor.className = 'heading-anchor';
    anchor.href = '#' + encodeURIComponent(heading.id);
    anchor.setAttribute('aria-label', '链接到“' + heading.textContent.trim() + '”');
    heading.append(anchor);
  }

  for (const table of prose.querySelectorAll('table')) {
    if (table.closest('.table-container')) continue;
    const scroll = document.createElement('div');
    scroll.className = 'table-container';
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', table.caption?.textContent || '数据表格');
    table.before(scroll);
    scroll.append(table);
  }

  for (const bar of prose.querySelectorAll('.code-block > .code-toolbar')) {
    bar.hidden = false;
  }

  prose.addEventListener('click', async event => {
    const button = event.target.closest('.copy-code, .wrap-code');
    if (!button) return;
    const box = button.closest('.code-block');
    const code = box?.querySelector('pre code');
    if (!code) return;
    if (button.classList.contains('wrap-code')) {
      button.setAttribute('aria-pressed', String(box.classList.toggle('wrapped')));
      return;
    }
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.textContent = '已复制';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      button.textContent = '已选中';
    }
    setTimeout(() => { button.textContent = '复制代码'; }, 1600);
  });
}

// The cover opens independently. Only illustrations participate in gallery navigation.
function initLightbox() {
  const lightbox = document.querySelector("#lightbox");
  const lightboxImage = lightbox?.querySelector("img");
  const closeButton = document.querySelector("#close-image");
  const cover = document.querySelector("a.story-cover");
  const images = [...document.querySelectorAll(".prose img:not(a img, button img, [aria-hidden=true])")];

  if (!lightboxImage || lightbox.querySelector(".lightbox-nav") || (!cover && images.length === 0)) {
    return;
  }

  const previousButton = document.createElement("button");
  const nextButton = document.createElement("button");
  const counter = document.createElement("output");
  const caption = document.createElement("p");
  let currentIndex = 0;
  let returnTarget = null;

  previousButton.type = "button";
  previousButton.className = "lightbox-nav lightbox-previous";
  previousButton.setAttribute("aria-label", "上一张图片");
  previousButton.textContent = "←";
  nextButton.type = "button";
  nextButton.className = "lightbox-nav lightbox-next";
  nextButton.setAttribute("aria-label", "下一张图片");
  nextButton.textContent = "→";
  counter.id = "image-count";
  counter.className = "lightbox-count";
  counter.setAttribute("aria-live", "polite");
  caption.id = "image-caption";
  caption.className = "lightbox-caption";
  lightbox.append(previousButton, nextButton, counter, caption);

  function showImage(index, open = false) {
    currentIndex = (index + images.length) % images.length;
    const image = images[currentIndex];
    lightboxImage.src = image.dataset.full || image.currentSrc || image.src;
    lightboxImage.alt = image.alt || "文章图片";
    counter.value = `${currentIndex + 1}／${images.length}`;
    counter.textContent = counter.value;
    counter.hidden = false;
    caption.textContent = image.alt || "";
    caption.hidden = !image.alt;
    previousButton.hidden = images.length < 2;
    nextButton.hidden = images.length < 2;
    if (open) {
      returnTarget = image;
      lightbox.showModal();
    }
  }

  cover?.addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    returnTarget = cover;
    lightboxImage.src = cover.href;
    lightboxImage.alt = cover.querySelector("img")?.alt || "文章封面";
    for (const control of [previousButton, nextButton, counter, caption]) control.hidden = true;
    lightbox.showModal();
  });

  images.forEach((image, index) => {
    image.tabIndex = 0;
    image.setAttribute("role", "button");
    image.setAttribute("aria-label", image.alt ? `查看原图：${image.alt}` : "查看原图");
    image.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      showImage(index, true);
    });
    image.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") {
        return;
      }
      event.preventDefault();
      showImage(index, true);
    });
  });

  previousButton.addEventListener("click", () => showImage(currentIndex - 1));
  nextButton.addEventListener("click", () => showImage(currentIndex + 1));
  closeButton?.addEventListener("click", () => lightbox.close());
  lightbox.addEventListener("click", (event) => {
    if (event.target === lightbox) {
      lightbox.close();
    }
  });
  lightbox.addEventListener("keydown", (event) => {
    if (returnTarget === cover) return;
    if (event.key === "ArrowLeft" && images.length > 1) {
      event.preventDefault();
      showImage(currentIndex - 1);
    } else if (event.key === "ArrowRight" && images.length > 1) {
      event.preventDefault();
      showImage(currentIndex + 1);
    }
  });
  lightbox.addEventListener("close", () => {
    returnTarget?.focus({ preventScroll: true });
    returnTarget = null;
  });
}

initLightbox();
