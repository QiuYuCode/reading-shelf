import { bookAsset, getSaved, notify, save, sizeLabel } from "./browser.js";
import { bindDownload, recordRead, updateStats } from "./stats.js";

const narrow = matchMedia("(max-width: 800px)");
const dom = (id) => document.getElementById(id);

function setLocation(name, value) {
  const url = new URL(location.href);
  url.searchParams.set(name, value);
  history.replaceState(null, "", url);
}

function entryButton(title, annotation, action) {
  const button = document.createElement("button");
  button.className = "entry-button";
  button.type = "button";
  const label = document.createElement("span");
  label.textContent = title;
  button.append(label);
  if (annotation) {
    const page = document.createElement("small");
    page.textContent = annotation;
    button.append(page);
  }
  button.addEventListener("click", action);
  return button;
}

function searchKey(value) {
  return value.normalize("NFKC").toLocaleLowerCase("zh-CN");
}

function pdfReader(book, stage, closeNavigation, onFirstPage) {
  const total = book.pages;
  const pageNumber = dom("page-number");
  const previous = dom("previous-page");
  const next = dom("next-page");
  const status = dom("stage-status");
  const paper = document.createElement("div");
  paper.className = "paper-wrap";
  paper.hidden = true;
  stage.append(paper);
  pageNumber.max = total;
  dom("page-total").textContent = `/ ${total}`;
  const initial = new URLSearchParams(location.search).get("page") || getSaved(`reader-position:${book.id}`);
  const toc = book.toc || [];
  const tocButtons = [];
  let current = 0;
  let requestIndex = 0;
  let zoom = 1;
  let image;
  let textIndex;
  let pagesLoaded = false;
  let counted = false;

  function resize() {
    if (!image) return;
    const ratio = image.naturalWidth / image.naturalHeight;
    const margin = narrow.matches ? 20 : 42;
    const width = Math.min(stage.clientWidth - margin, (stage.clientHeight - margin) * ratio);
    image.style.width = `${Math.max(width * zoom, 100)}px`;
  }

  async function goTo(target) {
    const page = Math.min(total, Math.max(1, Number.parseInt(target, 10) || 1));
    const request = ++requestIndex;
    current = page;
    pageNumber.value = page;
    previous.disabled = page === 1;
    next.disabled = page === total;
    status.hidden = !paper.hidden;
    status.textContent = "正在加载书页…";
    const rendered = new Image();
    rendered.className = "pdf-page";
    rendered.alt = `《${book.title}》第 ${page} 页`;
    rendered.src = bookAsset(book, `pages/${String(page).padStart(4, "0")}.webp`);
    try {
      await rendered.decode();
    } catch {
      if (request === requestIndex) {
        paper.hidden = true;
        status.hidden = false;
        status.textContent = `第 ${page} 页加载失败，请重新跳转到该页。`;
      }
      return;
    }
    if (request !== requestIndex) return;
    image = rendered;
    paper.replaceChildren(image);
    paper.hidden = false;
    status.hidden = true;
    resize();
    stage.scrollTo(0, 0);
    dom("reading-progress").textContent = `${Math.round(100 * (page - 1) / Math.max(total - 1, 1))}%`;
    save(`reader-position:${book.id}`, page);
    setLocation("page", page);
    const activeIndex = toc.findLastIndex((entry) => entry.page <= page);
    tocButtons.forEach((button, index) => {
      button.toggleAttribute("data-current", index === activeIndex);
      if (index === activeIndex) button.setAttribute("aria-current", "location");
      else button.removeAttribute("aria-current");
    });
    if (!counted) {
      counted = true;
      onFirstPage();
    }
  }

  for (const entry of toc) {
    const button = entryButton(entry.title, `第 ${entry.page} 页`, () => {
      closeNavigation();
      goTo(entry.page);
    });
    if (entry.depth) button.classList.add("nested");
    tocButtons.push(button);
  }
  dom("nav-toc").append(...tocButtons);
  pageNumber.form.addEventListener("submit", (event) => {
    event.preventDefault();
    goTo(pageNumber.value);
    pageNumber.blur();
  });
  new ResizeObserver(resize).observe(stage);
  dom("search-note").textContent = book.ocr ? "含 OCR 识别文字，结果可跳转到对应书页。" : "搜索全书文字，点击结果跳转。";

  return {
    init: () => goTo(initial || 1),
    turn: (direction) => current && goTo(current + direction),
    zoom(scale) {
      zoom = scale ? Math.max(0.65, Math.min(3, Math.round(100 * (zoom + scale * 0.2)) / 100)) : 1;
      dom("zoom-reset").textContent = zoom === 1 ? "适应" : `${Math.round(zoom * 100)}%`;
      resize();
    },
    showPages() {
      if (pagesLoaded) return;
      pagesLoaded = true;
      const grid = document.createElement("div");
      grid.className = "thumb-grid";
      for (let page = 1; page <= total; page += 1) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "thumb-button";
        button.setAttribute("aria-label", `跳到第 ${page} 页`);
        const miniature = document.createElement("img");
        miniature.alt = "";
        miniature.width = 100;
        miniature.height = 140;
        miniature.loading = "lazy";
        miniature.src = bookAsset(book, `thumbs/${String(page).padStart(4, "0")}.webp`);
        const label = document.createElement("span");
        label.textContent = page;
        button.append(miniature, label);
        button.addEventListener("click", () => {
          closeNavigation();
          goTo(page);
        });
        grid.append(button);
      }
      dom("nav-pages").append(grid);
    },
    async search(query) {
      if (!textIndex) {
        const response = await fetch(bookAsset(book, "search.json"));
        if (!response.ok) throw new Error(`Search HTTP ${response.status}`);
        textIndex = await response.json();
      }
      const key = searchKey(query);
      const hits = [];
      let count = 0;
      textIndex.forEach((text, index) => {
        const searchable = searchKey(text);
        const position = searchable.indexOf(key);
        if (position === -1) return;
        count += 1;
        if (hits.length === 100) return;
        hits.push({
          label: `第 ${index + 1} 页`,
          before: `${position > 27 ? "…" : ""}${searchable.slice(Math.max(0, position - 27), position)}`,
          match: searchable.slice(position, position + key.length),
          after: `${searchable.slice(position + key.length, position + key.length + 36)}${position + key.length + 36 < searchable.length ? "…" : ""}`,
          destination: index + 1,
        });
      });
      return { hits, count, unit: "页" };
    },
    goTo,
  };
}

export async function showReader(main, book) {
  main.replaceChildren(document.querySelector("#reader-template").content.cloneNode(true));
  document.title = `${book.title} · 阅览室`;
  document.body.classList.add("viewing-book");
  const reader = main.querySelector(".reader");
  const headerTitle = dom("header-book");
  headerTitle.textContent = book.subtitle || book.title;
  headerTitle.hidden = false;
  reader.querySelector("h1").textContent = book.title;
  for (const label of reader.querySelectorAll(".format-tag")) label.textContent = book.format.toUpperCase();
  reader.querySelector(".book-length").textContent = sizeLabel(book);
  bindDownload(reader.querySelector(".download-link"), book, reader);
  updateStats(book, reader);

  const navigation = dom("reader-navigation");
  const toggle = dom("toggle-navigation");
  const stage = dom("reader-stage");
  const searchForm = reader.querySelector(".search-form");
  const searchInput = searchForm.querySelector("input");
  const searchResults = dom("search-results");
  const searchStatus = dom("search-status");
  const tabs = [...reader.querySelectorAll("[data-nav]")];
  let controller;
  let searchRun = 0;

  function setNavigation(visible) {
    navigation.hidden = !visible;
    reader.classList.toggle("navigation-open", visible);
    toggle.setAttribute("aria-expanded", String(visible));
  }

  function showTab(selected, focus = false) {
    for (const tab of tabs) {
      const active = tab.dataset.nav === selected;
      tab.setAttribute("aria-pressed", String(active));
      dom(`nav-${tab.dataset.nav}`).hidden = !active;
    }
    if (selected === "pages") controller?.showPages();
    if (selected === "search" && focus) searchInput.focus();
  }

  function closeOnMobile() {
    if (narrow.matches) setNavigation(false);
  }

  function handleKeys(event) {
    if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === "Escape" && !navigation.hidden && narrow.matches) {
      closeOnMobile();
      toggle.focus();
      return;
    }
    if (event.target.closest?.("input, textarea, [contenteditable='true']")) return;
    const actions = {
      ArrowLeft: () => controller?.turn(-1),
      ArrowRight: () => controller?.turn(1),
      "+": () => controller?.zoom(1),
      "=": () => controller?.zoom(1),
      "-": () => controller?.zoom(-1),
      "/": () => {
        setNavigation(true);
        showTab("search", true);
      },
    };
    if (Object.hasOwn(actions, event.key)) {
      event.preventDefault();
      actions[event.key]();
    }
  }

  setNavigation(!narrow.matches);
  narrow.addEventListener("change", () => setNavigation(!narrow.matches));
  toggle.addEventListener("click", () => setNavigation(navigation.hidden));
  for (const tab of tabs) tab.addEventListener("click", () => showTab(tab.dataset.nav, true));
  dom("previous-page").addEventListener("click", () => controller?.turn(-1));
  dom("next-page").addEventListener("click", () => controller?.turn(1));
  dom("zoom-out").addEventListener("click", () => controller?.zoom(-1));
  dom("zoom-in").addEventListener("click", () => controller?.zoom(1));
  dom("zoom-reset").addEventListener("click", () => controller?.zoom(0));
  dom("share-page").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      notify("本页链接已复制");
    } catch {
      window.prompt("复制本页链接", location.href);
    }
  });
  document.addEventListener("keydown", handleKeys);

  searchForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const query = searchInput.value.trim();
    if (!query || !controller) return;
    const run = ++searchRun;
    searchResults.replaceChildren();
    searchStatus.textContent = "正在搜索…";
    try {
      const { hits, count, unit } = await controller.search(query);
      if (run !== searchRun) return;
      searchStatus.textContent = count
        ? `找到 ${count} ${unit}匹配${count > hits.length ? `，显示前 ${hits.length} 项` : ""}`
        : "没有找到匹配内容。";
      for (const hit of hits) {
        const button = entryButton(hit.label, "", () => {
          closeOnMobile();
          controller.goTo(hit.destination);
        });
        button.classList.add("search-hit");
        const excerpt = document.createElement("span");
        const highlight = document.createElement("mark");
        highlight.textContent = hit.match;
        excerpt.append(hit.before, highlight, hit.after);
        button.append(excerpt);
        searchResults.append(button);
      }
    } catch (error) {
      if (run === searchRun) searchStatus.textContent = "搜索暂不可用，请重试。";
      console.error(error);
    }
  });

  const onFirstPage = () => recordRead(book, reader);
  try {
    if (book.format === "pdf") {
      controller = pdfReader(book, stage, closeOnMobile, onFirstPage);
    } else {
      const { epubReader } = await import("./epub.js");
      controller = await epubReader({ book, stage, onFirstPage, entryButton, closeOnMobile, setLocation, handleKeys });
    }
    await controller.init();
  } catch (error) {
    dom("stage-status").textContent = "这本书暂时无法打开，请刷新重试，或下载原件阅读。";
    console.error(error);
  }
}
