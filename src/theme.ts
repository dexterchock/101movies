export type ThemeMode = "light" | "dark" | "system";

const THEME_STORAGE_KEY = "ui_theme";
const supportsTheme = typeof CSS !== "undefined" && CSS.supports("--theme", "0");
let currentMode: ThemeMode = "dark";
let systemTheme: MediaQueryList | null = null;

function applyTheme(): void {
  if (!supportsTheme) return;
  const theme =
    currentMode === "light" || (currentMode === "system" && systemTheme?.matches)
      ? "light"
      : "dark";
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute(
    "content",
    theme === "light" ? "#f7f7f7" : "#000000"
  );
  document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", theme);
}

export function initTheme(): void {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") {
      currentMode = stored;
    }
  } catch {}
  if (supportsTheme && typeof window.matchMedia === "function") {
    systemTheme = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => {
      if (currentMode === "system") applyTheme();
    };
    if (typeof systemTheme.addEventListener === "function") {
      systemTheme.addEventListener("change", onChange);
    } else {
      systemTheme.addListener(onChange);
    }
  }
  applyTheme();
}

export function getThemeMode(): ThemeMode {
  return currentMode;
}

export function setThemeMode(mode: ThemeMode): void {
  currentMode = mode;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {}
  applyTheme();
}
