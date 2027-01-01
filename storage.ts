// Keep public trial notes out of persistent browser storage.
export function browserStorage() {
  return document.documentElement.dataset.demo === "true"
    ? window.sessionStorage
    : window.localStorage;
}
