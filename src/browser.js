export function asset(path) {
  return new URL(path, new URL("./", location.href)).href;
}

export function bookAsset(book, path) {
  const url = new URL(asset(`books/${book.id}/${path}`));
  if (book.assetVersion) url.searchParams.set("v", book.assetVersion);
  return url.href;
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
