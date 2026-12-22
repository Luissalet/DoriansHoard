// Dark by default. The choice stays on this device and the shared pieces read it from <html data-theme>.
const KEY = "hoard-theme";
export type Theme = "light" | "dark";

export const currentTheme = (): Theme =>
  document.documentElement.dataset.theme === "light" ? "light" : "dark";

export function applyTheme(theme: Theme) {
  if (theme === "light") document.documentElement.dataset.theme = "light";
  else delete document.documentElement.dataset.theme;
  document.querySelector("meta[name=theme-color]")?.setAttribute("content", theme === "light" ? "#ececea" : "#212120");
}

export function saveTheme(theme: Theme) {
  applyTheme(theme);
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // The choice lasts while the page is open.
  }
}

export function startTheme() {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    // Private window.
  }
  if (saved === "light" || saved === "dark") applyTheme(saved);
  // The lit edge of a button follows the pointer.
  window.addEventListener("pointermove", (event) => {
    const button = (event.target as Element | null)?.closest?.<HTMLElement>(".h-btn");
    if (button) button.style.setProperty("--x", `${event.clientX - button.getBoundingClientRect().x}px`);
  }, { passive: true });
}
