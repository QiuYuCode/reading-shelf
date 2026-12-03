export function asset(path) {
  return new URL(path, new URL("./", location.href)).href;
}

export function bookAsset(book, path) {
  return asset(`books/${book.id}/${path}`);
}

export function sizeLabel(book) {
  return book.format === "pdf" ? `${book.pages} 页` : `${(book.bytes / 1_000_000).toFixed(1)} MB`;
}

export function getSaved(key, session = false) {
  try {
    return (session ? sessionStorage : localStorage).getItem(key);
  } catch {
    return null;
  }
}

export function save(key, value, session = false) {
  try {
    (session ? sessionStorage : localStorage).setItem(key, value);
  } catch {
    return;
  }
}

let toastTimer;
export function notify(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3200);
}
