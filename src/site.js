import "./styles.css";
import { featuredBookId } from "./book-config.js";
import { asset, bookAsset, getSaved, notify, save } from "./browser.js";
import { bindDownload, beginRead, updateStats } from "./stats.js";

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

function showCover(main, book) {
  main.replaceChildren(document.querySelector("#cover-template").content.cloneNode(true));
  document.title = `${book.title} · 在线阅读`;
  document.querySelector(".brand").textContent = book.title;
  main.querySelector("h1").textContent = book.title;
  main.querySelector(".book-description").textContent = [book.subtitle, book.author].filter(Boolean).join(" · ");
  const target = new URLSearchParams({ book: book.id });
  const contents = book.toc?.find(({ title }) => title === "目录原页");
  if (contents) target.set("page", contents.page);
  for (const link of main.querySelectorAll(".cover-link, .read-link")) {
    link.href = `?${target}`;
    link.addEventListener("click", (event) => {
      if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) beginRead(book);
    });
  }
  main.querySelector(".cover-link").setAttribute("aria-label", `打开《${book.title}》目录`);
  const cover = main.querySelector(".book-cover");
  const fallback = main.querySelector(".cover-fallback");
  fallback.textContent = book.title;
  cover.alt = `《${book.title}》封面`;
  const showFallback = () => {
    cover.hidden = true;
    fallback.hidden = false;
  };
  if (book.cover) {
    const standardCover = bookAsset(book, "cover.webp");
    cover.addEventListener("error", () => {
      if (cover.src === standardCover) showFallback();
      else cover.src = standardCover;
    });
    cover.fetchPriority = "high";
    cover.src = book.pagePreviews && matchMedia("(max-width: 800px)").matches
      ? bookAsset(book, "cover-small.webp")
      : standardCover;
  } else {
    showFallback();
  }
  bindDownload(main.querySelector(".download-link"), book, main);
  updateStats(book, main);
}

async function start() {
  const main = document.querySelector("#main");
  try {
    const response = await fetch(asset("books/catalog.json"), { cache: "no-cache" });
    if (!response.ok) throw new Error(`Catalog HTTP ${response.status}`);
    const catalog = await response.json();
    const id = new URLSearchParams(location.search).get("book");
    const book = catalog.find((entry) => entry.id === id);
    if (book) {
      const { showReader } = await import("./reader.js");
      await showReader(main, book);
    } else {
      const featuredBook = catalog.find((entry) => entry.id === featuredBookId) || catalog[0];
      if (!featuredBook) throw new Error("No book available");
      showCover(main, featuredBook);
      if (id) notify("找不到这本书");
    }
  } catch (error) {
    console.error(error);
    const status = document.createElement("p");
    status.className = "initial-status";
    status.textContent = "封面加载失败，请刷新页面重试。";
    main.replaceChildren(status);
  }
}

start();
