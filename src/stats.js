import { asset, getSaved, save } from "./browser.js";
import { readCounters } from "./book-config.js";

const statsPath = "/api/book-stats";
const displayNumber = new Intl.NumberFormat("zh-CN");
const cachedStats = new Map();

function display(book, root, incoming) {
  const previous = cachedStats.get(book.id);
  const counts = {
    reads: Math.max(previous?.reads ?? 0, incoming.reads),
    downloads: Math.max(previous?.downloads ?? 0, incoming.downloads),
  };
  cachedStats.set(book.id, counts);
  for (const value of root.querySelectorAll("[data-metric]")) {
    value.textContent = displayNumber.format(counts[value.dataset.metric]);
  }
}

export async function updateStats(book, root) {
  try {
    const response = await fetch(`${statsPath}?book=${encodeURIComponent(book.id)}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) display(book, root, await response.json());
  } catch {
    return;
  }
}

function eventId() {
  return [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sendEvent(book, type, id) {
  const response = await fetch(statsPath, {
    method: "POST",
    body: JSON.stringify({ book: book.id, type, id }),
    keepalive: true,
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error(`Statistics HTTP ${response.status}`);
  return response.json();
}

function readKey(book) {
  const counter = readCounters.get(book.id);
  return counter ? `reader-read:${book.id}:${counter.event}` : `reader-read:${book.id}`;
}

export function beginRead(book) {
  save(readKey(book), "", true);
}

export async function recordRead(book, root) {
  const key = readKey(book);
  const value = getSaved(key, true);
  if (value === "recorded") return;
  const id = value || eventId();
  save(key, id, true);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      display(book, root, await sendEvent(book, "read", id));
      save(key, "recorded", true);
      return;
    } catch {
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 850));
    }
  }
}

export function bindDownload(link, book, root) {
  link.href = asset(book.downloadUrl);
  const filename = `${book.title}.${book.format}`;
  if (new URL(link.href).origin === location.origin) link.download = filename;
  link.setAttribute("aria-label", `下载《${book.title}》${book.format.toUpperCase()} 原件`);
  link.textContent = `下载 ${book.format.toUpperCase()}`;
  link.title = `原件 ${(book.bytes / 1_000_000).toFixed(1)} MB`;
  link.addEventListener("click", () => {
    sendEvent(book, "download", eventId()).then((result) => display(book, root, result)).catch(() => {});
  });
}
