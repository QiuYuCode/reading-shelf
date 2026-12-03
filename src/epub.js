import "foliate-js/view.js";
import { bookAsset, getSaved, save } from "./browser.js";

export async function epubReader({ book, stage, onFirstPage, entryButton, closeOnMobile, setLocation, handleKeys }) {
  stage.classList.add("epub-stage");
  const view = document.createElement("foliate-view");
  stage.append(view);
  const status = document.querySelector("#stage-status");
  const previous = document.querySelector("#previous-page");
  const next = document.querySelector("#next-page");
  const chapter = document.querySelector("#chapter-location");
  const zoomLabel = document.querySelector("#zoom-reset");
  const progressLabel = document.querySelector("#reading-progress");
  const contents = document.querySelector("#nav-toc");
  document.querySelector(".page-form").hidden = true;
  document.querySelector("[data-nav='pages']").hidden = true;
  zoomLabel.textContent = "默认";
  let fontSize = 100;
  let counted = false;
  const tocButtons = new Map();
  let runningSearch;

  function setStyles() {
    const dark = document.documentElement.dataset.theme === "dark";
    view.renderer.setStyles?.(`
      :root { color-scheme: ${dark ? "dark" : "light"}; }
      body { background: ${dark ? "#202c29" : "#fdfcf8"} !important;
        color: ${dark ? "#dce5de" : "#20302a"} !important;
        font-size: ${fontSize}% !important; line-height: 1.75; }
      a { color: ${dark ? "#a4d7bf" : "#176750"}; }
    `);
  }

  view.addEventListener("load", ({ detail }) => detail.doc.addEventListener("keydown", handleKeys));
  view.addEventListener("relocate", ({ detail }) => {
    const fraction = Math.min(1, Math.max(0, detail.fraction || 0));
    if (detail.cfi) {
      save(`reader-position:${book.id}`, detail.cfi);
      setLocation("location", detail.cfi);
    }
    chapter.textContent = detail.tocItem?.label || "正文";
    chapter.hidden = false;
    progressLabel.textContent = `${Math.round(fraction * 100)}%`;
    previous.disabled = Boolean(view.renderer.atStart);
    next.disabled = Boolean(view.renderer.atEnd);
    for (const [target, button] of tocButtons) button.toggleAttribute("data-current", target === detail.tocItem?.href);
    if (!counted) {
      counted = true;
      status.hidden = true;
      onFirstPage();
    }
  });
  await view.open(bookAsset(book, "original.epub"));
  view.renderer.setAttribute("max-column-count", "1");
  setStyles();
  document.addEventListener("reader-theme-change", setStyles);

  function addEntries(entries, depth = 0) {
    for (const item of entries || []) {
      if (item.href) {
        const button = entryButton(item.label, "", () => {
          closeOnMobile();
          view.goTo(item.href);
        });
        if (depth) button.classList.add("nested");
        tocButtons.set(item.href, button);
        contents.append(button);
      }
      addEntries(item.subitems, depth + 1);
    }
  }
  addEntries(view.book.toc);
  if (!contents.childElementCount) {
    const note = document.createElement("p");
    note.className = "panel-note";
    note.textContent = "书中没有内置目录，可直接翻页阅读。";
    contents.append(note);
  }
  document.querySelector("#search-note").textContent = "搜索 EPUB 的正文，点击结果跳转。";

  return {
    async init() {
      const target = new URLSearchParams(location.search).get("location") || getSaved(`reader-position:${book.id}`);
      try {
        await view.init({ lastLocation: target || undefined, showTextStart: true });
      } catch (error) {
        if (!target) throw error;
        await view.init({ showTextStart: true });
      }
    },
    turn: (direction) => direction < 0 ? view.prev() : view.next(),
    goTo: (destination) => view.goTo(destination),
    zoom(scale) {
      fontSize = scale ? Math.max(75, Math.min(200, fontSize + scale * 15)) : 100;
      zoomLabel.textContent = fontSize === 100 ? "默认" : `${fontSize}%`;
      setStyles();
    },
    async search(query) {
      await runningSearch?.return();
      const cursor = view.search({ query });
      runningSearch = cursor;
      const hits = [];
      let count = 0;
      for await (const group of cursor) {
        for (const match of group.subitems || []) {
          count += 1;
          if (hits.length === 100) continue;
          hits.push({
            label: group.label || "正文",
            before: match.excerpt.pre || "",
            match: match.excerpt.match || query,
            after: match.excerpt.post || "",
            destination: match.cfi,
          });
        }
      }
      return { hits, count, unit: "处" };
    },
  };
}
