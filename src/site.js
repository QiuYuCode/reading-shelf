import "./styles.css";
import { asset, bookAsset, getSaved, notify, save, sizeLabel } from "./browser.js";
import { bindDownload, updateStats } from "./stats.js";

const themeButton = document.querySelector("#theme-toggle");
function setTheme(theme) {
  const dark = theme === "dark";
  document.documentElement.dataset.theme = theme;
  themeButton.textContent = dark ? "☀" : "☾";
  themeButton.title = dark ? "切换浅色模式" : "切换深色模式";
  themeButton.setAttribute("aria-label", themeButton.title);
}
setTheme(getSaved("reader-theme") || "light");
themeButton.addEventListener("click", () => {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  setTheme(theme);
  save("reader-theme", theme);
  document.dispatchEvent(new Event("reader-theme-change"));
});

function showShelf(main, catalog) {
  main.replaceChildren(document.querySelector("#shelf-template").content.cloneNode(true));
  const grid = main.querySelector(".shelf-grid");
  const empty = main.querySelector(".empty-state");
  const filter = main.querySelector("input");
  const cards = catalog.map((book) => {
    const card = document.querySelector("#book-template").content.firstElementChild.cloneNode(true);
    const target = `?book=${encodeURIComponent(book.id)}`;
    for (const link of card.querySelectorAll(".cover-link, .book-title, .read-link")) link.href = target;
    card.querySelector(".book-title").textContent = book.title;
    card.querySelector(".book-description").textContent = [book.subtitle, book.author].filter(Boolean).join(" · ");
    card.querySelector(".format-tag").textContent = book.format.toUpperCase();
    card.querySelector(".book-length").textContent = sizeLabel(book);
    const cover = card.querySelector(".book-cover");
    const fallback = card.querySelector(".cover-fallback");
    fallback.textContent = book.title;
    const showFallback = () => {
      cover.hidden = true;
      fallback.hidden = false;
    };
    if (book.cover) {
      cover.addEventListener("error", showFallback, { once: true });
      cover.src = bookAsset(book, "cover.webp");
    } else {
      showFallback();
    }
    bindDownload(card.querySelector(".download-link"), book, card);
    updateStats(book, card);
    return { card, searchable: `${book.title} ${book.subtitle} ${book.author}`.toLowerCase().normalize("NFKC") };
  });
  grid.append(...cards.map(({ card }) => card));

  const applyFilter = () => {
    const term = filter.value.trim().toLowerCase().normalize("NFKC");
    let shown = 0;
    for (const { card, searchable } of cards) {
      card.hidden = !searchable.includes(term);
      if (!card.hidden) shown += 1;
    }
    empty.textContent = catalog.length ? "没有找到匹配的书籍。" : "书架上还没有书。";
    empty.hidden = shown !== 0;
    main.querySelector(".shelf-count").textContent = term ? `${shown} 本匹配` : `${catalog.length} 本电子书`;
  };
  filter.addEventListener("input", applyFilter);
  applyFilter();
}

async function start() {
  const main = document.querySelector("#main");
  try {
    const response = await fetch(asset("books/catalog.json"));
    if (!response.ok) throw new Error(`Catalog HTTP ${response.status}`);
    const catalog = await response.json();
    const id = new URLSearchParams(location.search).get("book");
    const book = catalog.find((entry) => entry.id === id);
    if (book) {
      const { showReader } = await import("./reader.js");
      await showReader(main, book);
    } else {
      showShelf(main, catalog);
      if (id) notify("书架中没有这本书");
    }
  } catch (error) {
    console.error(error);
    const status = document.createElement("p");
    status.className = "initial-status";
    status.textContent = "书架加载失败，请刷新页面重试。";
    main.replaceChildren(status);
  }
}

start();
