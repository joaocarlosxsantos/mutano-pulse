export type PulseTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "pulse-theme";
export const THEME_EVENT = "pulse-theme-change";

export function subscribeTheme(callback: () => void): () => void {
  window.addEventListener(THEME_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(THEME_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

export function getThemeSnapshot(): PulseTheme {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  if (
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }
  return "light";
}

export function getServerThemeSnapshot(): PulseTheme {
  return "light";
}

export function applyTheme(next: PulseTheme): void {
  document.documentElement.classList.remove("dark", "light");
  document.documentElement.classList.add(next);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new Event(THEME_EVENT));
}
